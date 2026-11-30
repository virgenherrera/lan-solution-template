// Sidecar lifecycle (docs/architecture/overview.md, Desktop shell): spawn with no args, read stdout status lines,
// stop with a shutdown line, a 10 s grace, then kill survivors by process group and by snapshot.

use serde::Deserialize;
use std::collections::HashMap;
use std::io::Write;
use std::net::{IpAddr, SocketAddr, TcpListener};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::time::{Duration, Instant};

pub const SIDECAR_NAME: &str = "api-gateway";
pub const STOP_GRACE: Duration = Duration::from_secs(10);

#[derive(Deserialize, Clone, Debug)]
pub struct NetConfig {
    pub bind: String,
    #[serde(rename = "httpPort")]
    pub http_port: u16,
    #[serde(rename = "httpsPort")]
    pub https_port: u16,
}

#[derive(Deserialize)]
struct ConfigFile {
    net: NetConfig,
}

pub struct Sidecar {
    child: Child,
    stdin: Option<ChildStdin>,
    pid: i32,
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
pub fn read_net_config(dir: &Path) -> Result<NetConfig, String> {
    let path = dir.join("config").join("config.json");
    let text = std::fs::read_to_string(&path).map_err(|e| format!("config: cannot read {}: {e}", path.display()))?;
    let parsed: ConfigFile = serde_json::from_str(&text).map_err(|e| format!("config: {e}"))?;
    Ok(parsed.net)
}

// Busy port = refuse to spawn. Both ports are bound and released before the child starts.
pub fn pre_bind(net: &NetConfig) -> Result<(), String> {
    let ip: IpAddr = net.bind.parse().map_err(|_| format!("config: net.bind is not an IP: {}", net.bind))?;
    for port in [net.http_port, net.https_port] {
        TcpListener::bind(SocketAddr::new(ip, port)).map_err(|e| format!("port busy: {port} ({e})"))?;
    }
    Ok(())
}

pub fn spawn(dir: &Path) -> Result<(Sidecar, ChildStdout), String> {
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
    Ok((Sidecar { child, stdin, pid }, stdout))
}

// Stop: shutdown line (EOF also shuts it down), 10 s grace, then SIGKILL the group and the snapshot.
pub fn stop(mut sidecar: Sidecar) {
    let descendants = descendants_of(sidecar.pid);
    if let Some(mut stdin) = sidecar.stdin.take() {
        let _ = stdin.write_all(b"{\"kind\":\"shutdown\"}\n");
        let _ = stdin.flush();
    }
    let deadline = Instant::now() + STOP_GRACE;
    while Instant::now() < deadline {
        if matches!(sidecar.child.try_wait(), Ok(Some(_))) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    kill_group(sidecar.pid);
    for pid in descendants {
        kill_pid(pid);
    }
    let _ = sidecar.child.wait();
}

// Pids below the sidecar: the supervisor puts its gateway child in its own group, so the group kill alone misses it.
fn descendants_of(root: i32) -> Vec<i32> {
    let output = match Command::new("ps").args(["-axo", "pid=,ppid="]).output() {
        Ok(output) => output,
        Err(_) => return Vec::new(),
    };
    let mut children: HashMap<i32, Vec<i32>> = HashMap::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let mut parts = line.split_whitespace().map(|p| p.parse::<i32>().ok());
        if let (Some(Some(pid)), Some(Some(ppid))) = (parts.next(), parts.next()) {
            children.entry(ppid).or_default().push(pid);
        }
    }
    let mut found = Vec::new();
    let mut queue = vec![root];
    while let Some(parent) = queue.pop() {
        for child in children.get(&parent).cloned().unwrap_or_default() {
            found.push(child);
            queue.push(child);
        }
    }
    found
}

fn kill_group(pgid: i32) {
    // SAFETY: plain kill(2) on a pid/group id we spawned; ESRCH (already gone) is ignored.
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
