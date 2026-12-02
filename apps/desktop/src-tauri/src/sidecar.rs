// Sidecar lifecycle (docs/architecture/overview.md, Desktop shell): spawn with no args, read stdout status lines,
// stop with a shutdown line, a grace of supervisor.stopGraceMs + 2 s from config, then kill survivors by process group
// and by snapshot (only processes still running with the same start time).

use serde::Deserialize;
use std::collections::HashMap;
use std::io::Write;
use std::net::{IpAddr, SocketAddr, TcpListener};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::time::{Duration, Instant};

pub const SIDECAR_NAME: &str = "api-gateway";
const DEFAULT_STOP_GRACE_MS: u64 = 10_000;
const STOP_MARGIN: Duration = Duration::from_secs(2);

#[derive(Deserialize, Clone, Debug)]
pub struct NetConfig {
    pub bind: String,
    pub port: u16,
}

#[derive(Deserialize)]
struct ConfigFile {
    net: NetConfig,
    // Present = the gateway serves https on net.port (its files are the gateway's business); absent = plain http.
    #[serde(default)]
    tls: Option<serde_json::Value>,
    #[serde(default)]
    supervisor: SupervisorConfig,
}

#[derive(Deserialize)]
#[serde(default)]
struct SupervisorConfig {
    #[serde(rename = "stopGraceMs")]
    stop_grace_ms: u64,
}

impl Default for SupervisorConfig {
    fn default() -> Self {
        Self {
            stop_grace_ms: DEFAULT_STOP_GRACE_MS,
        }
    }
}

pub struct Sidecar {
    child: Child,
    stdin: Option<ChildStdin>,
    pid: i32,
    grace: Duration,
}

// Directory of the host binary. Refuses when any component of current_exe is a symlink.
pub fn host_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("cannot resolve current_exe: {e}"))?;
    let mut walked = PathBuf::new();
    for component in exe.components() {
        walked.push(component);
        if let Ok(meta) = std::fs::symlink_metadata(&walked) {
            if meta.file_type().is_symlink() {
                return Err(format!("refused: current_exe crosses a symlink at {}", walked.display()));
            }
        }
    }
    exe.parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "current_exe has no parent directory".to_string())
}

// The sidecar reads <base>/config/config.json with base = its own directory (same as this host).
// Returns the net block, the scheme the gateway serves (https only when a tls block is configured) and the stop grace
// (supervisor.stopGraceMs + 2 s).
pub fn read_config(dir: &Path) -> Result<(NetConfig, &'static str, Duration), String> {
    let path = dir.join("config").join("config.json");
    let text = std::fs::read_to_string(&path).map_err(|e| format!("config: cannot read {}: {e}", path.display()))?;
    let parsed: ConfigFile = serde_json::from_str(&text).map_err(|e| format!("config: {e}"))?;
    let grace = Duration::from_millis(parsed.supervisor.stop_grace_ms) + STOP_MARGIN;
    let scheme = if parsed.tls.is_some() { "https" } else { "http" };
    Ok((parsed.net, scheme, grace))
}

// Busy port = refuse to spawn. The port is bound and released before the child starts.
pub fn pre_bind(net: &NetConfig) -> Result<(), String> {
    let ip: IpAddr = net.bind.parse().map_err(|_| format!("config: net.bind is not an IP: {}", net.bind))?;
    let port = net.port;
    TcpListener::bind(SocketAddr::new(ip, port)).map_err(|e| format!("port busy: {port} ({e})"))?;
    Ok(())
}

// Host the window loads and accepts navigation to, derived from net.bind: 0.0.0.0 -> 127.0.0.1, :: -> [::1],
// any other IP literal as is (IPv6 bracketed, as Url::host_str() reports it).
pub fn gateway_host(bind: &str) -> Result<String, String> {
    let ip: IpAddr = bind.parse().map_err(|_| format!("config: net.bind is not an IP: {bind}"))?;
    Ok(match ip {
        IpAddr::V4(v4) if v4.is_unspecified() => "127.0.0.1".to_string(),
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) if v6.is_unspecified() => "[::1]".to_string(),
        IpAddr::V6(v6) => format!("[{v6}]"),
    })
}

pub fn spawn(dir: &Path, grace: Duration) -> Result<(Sidecar, ChildStdout), String> {
    let bin = dir.join(SIDECAR_NAME);
    let meta = std::fs::symlink_metadata(&bin).map_err(|e| format!("sidecar missing: {e}"))?;
    if meta.file_type().is_symlink() {
        return Err("refused: sidecar is a symlink".into());
    }
    let mut child = Command::new(&bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .process_group(0)
        .spawn()
        .map_err(|e| format!("spawn failed: {e}"))?;
    let stdin = child.stdin.take();
    let stdout = child.stdout.take().ok_or_else(|| "sidecar has no stdout".to_string())?;
    let pid = child.id() as i32;
    Ok((Sidecar { child, stdin, pid, grace }, stdout))
}

// Stop: shutdown line (EOF also shuts it down), grace from config, then SIGKILL the group and the snapshot.
pub fn stop(mut sidecar: Sidecar) {
    let snapshot = descendants_of(sidecar.pid);
    if let Some(mut stdin) = sidecar.stdin.take() {
        let _ = stdin.write_all(b"{\"kind\":\"shutdown\"}\n");
        let _ = stdin.flush();
    }
    let deadline = Instant::now() + sidecar.grace;
    let mut reaped = false;
    while Instant::now() < deadline {
        if matches!(sidecar.child.try_wait(), Ok(Some(_))) {
            reaped = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    // Once try_wait has reaped the child its pid may be reused: never signal its group then.
    if !reaped {
        kill_group(sidecar.pid);
    }
    for pid in still_running_members(&snapshot) {
        kill_pid(pid);
    }
    let _ = sidecar.child.wait();
}

// Descendants of the sidecar, each with its start time (pid alone can be reused).
fn descendants_of(root: i32) -> Vec<(i32, String)> {
    let Some(table) = process_table() else { return Vec::new() };
    let mut children: HashMap<i32, Vec<(i32, String)>> = HashMap::new();
    for (pid, ppid, started) in table {
        children.entry(ppid).or_default().push((pid, started));
    }
    let mut found = Vec::new();
    let mut queue = vec![root];
    while let Some(parent) = queue.pop() {
        for (pid, started) in children.get(&parent).cloned().unwrap_or_default() {
            found.push((pid, started));
            queue.push(pid);
        }
    }
    found
}

// Snapshot members that are still alive with the same start time, checked right before the final kill.
fn still_running_members(snapshot: &[(i32, String)]) -> Vec<i32> {
    let Some(table) = process_table() else { return Vec::new() };
    snapshot
        .iter()
        .filter(|(pid, started)| table.iter().any(|(p, _, s)| p == pid && s == started))
        .map(|(pid, _)| *pid)
        .collect()
}

// One row per process: (pid, ppid, start time as printed by ps).
fn process_table() -> Option<Vec<(i32, i32, String)>> {
    let output = Command::new("/bin/ps").args(["-axo", "pid=,ppid=,lstart="]).output().ok()?;
    let mut rows = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let mut parts = line.split_whitespace();
        let pid: Option<i32> = parts.next().and_then(|p| p.parse().ok());
        let ppid: Option<i32> = parts.next().and_then(|p| p.parse().ok());
        if let (Some(pid), Some(ppid)) = (pid, ppid) {
            rows.push((pid, ppid, parts.collect::<Vec<_>>().join(" ")));
        }
    }
    Some(rows)
}

fn kill_group(pgid: i32) {
    // SAFETY: plain kill(2) on a pid/group id we spawned and have not reaped; ESRCH (already gone) is ignored.
    unsafe {
        libc::kill(-pgid, libc::SIGKILL);
    }
}

fn kill_pid(pid: i32) {
    // SAFETY: plain kill(2); ESRCH is ignored.
    unsafe {
        libc::kill(pid, libc::SIGKILL);
    }
}

// Parses one stdout line; returns the status state when it is a status line.
pub fn state_of(line: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(line).ok()?;
    if value.get("kind")?.as_str()? != "status" {
        return None;
    }
    value.get("state")?.as_str().map(str::to_owned)
}

pub fn read_status_lines(stdout: ChildStdout, mut on_state: impl FnMut(String)) {
    use std::io::{BufRead, BufReader};
    for line in BufReader::new(stdout).lines() {
        let Ok(line) = line else { break };
        if let Some(state) = state_of(&line) {
            on_state(state);
        }
    }
}
