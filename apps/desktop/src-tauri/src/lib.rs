mod ca_check;
mod sidecar;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

// Exit codes: 70 = refused to start (busy port, sidecar missing or refused); 78 = config problem.
const EXIT_UNAVAILABLE: i32 = 70;
const EXIT_CONFIG: i32 = 78;

static TERMINATE: AtomicBool = AtomicBool::new(false);

struct HostInfo {
    dir: PathBuf,
    port: u16,
    scheme: &'static str,
    gateway_host: String,
    stop_grace: Duration,
}

#[derive(Default)]
struct SidecarSlot(Mutex<Option<sidecar::Sidecar>>);

extern "C" fn on_terminate(_signal: libc::c_int) {
    TERMINATE.store(true, Ordering::SeqCst);
}

fn fail(code: i32, message: &str) -> ! {
    eprintln!("host: {message}");
    std::process::exit(code);
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--check-ca" {
        std::process::exit(ca_check::run_cli(&args[2]));
    }

    tauri::Builder::default()
        // Registered first: a second instance only focuses the first one.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        // LaunchAgent autostart is available but never enabled by the host.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            setup(app);
            Ok(())
        })
        // Close hides to the tray instead of quitting.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_sidecar(app);
            }
        });
}

fn setup(app: &mut App) {
    let dir = sidecar::host_dir().unwrap_or_else(|e| fail(EXIT_UNAVAILABLE, &e));
    let (net, scheme, stop_grace) = sidecar::read_config(&dir).unwrap_or_else(|e| fail(EXIT_CONFIG, &e));
    sidecar::pre_bind(&net).unwrap_or_else(|e| fail(EXIT_UNAVAILABLE, &e));
    let port = net.port;
    let gateway_host = sidecar::gateway_host(&net.bind).unwrap_or_else(|e| fail(EXIT_CONFIG, &e));
    let nav_host = gateway_host.clone();

    app.manage(HostInfo {
        dir,
        port,
        scheme,
        gateway_host,
        stop_grace,
    });
    app.manage(SidecarSlot::default());

    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("LAN Solution")
        .inner_size(800.0, 600.0)
        .on_navigation(move |url| navigation_allowed(url, scheme, &nav_host, port))
        .build()
        .unwrap_or_else(|e| fail(EXIT_UNAVAILABLE, &format!("window: {e}")));

    if let Err(e) = build_tray(app) {
        fail(EXIT_UNAVAILABLE, &format!("tray: {e}"));
    }

    install_signal_handlers();
    let handle = app.handle().clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(200));
        if TERMINATE.load(Ordering::SeqCst) {
            handle.exit(0);
            break;
        }
    });

    start_sidecar(app.handle().clone());
}

// Only the splash (tauri: scheme) and the gateway origin (host derived from net.bind) may load. New windows are never created.
fn navigation_allowed(url: &Url, scheme: &str, gateway_host: &str, port: u16) -> bool {
    match url.scheme() {
        "tauri" => true,
        s if s == scheme => url.host_str() == Some(gateway_host) && url.port_or_known_default() == Some(port),
        _ => false,
    }
}

fn start_sidecar(app: AppHandle) {
    let (dir, port, scheme, gateway_host, stop_grace) = {
        let info = app.state::<HostInfo>();
        (info.dir.clone(), info.port, info.scheme, info.gateway_host.clone(), info.stop_grace)
    };
    let (child, stdout) = match sidecar::spawn(&dir, stop_grace) {
        Ok(spawned) => spawned,
        Err(e) => fail(EXIT_UNAVAILABLE, &e),
    };
    *app.state::<SidecarSlot>().0.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);

    std::thread::spawn(move || {
        sidecar::read_status_lines(stdout, |state| {
            eprintln!("host: sidecar state {state}");
            if state == "running" {
                let handle = app.clone();
                let host = gateway_host.clone();
                let _ = app.run_on_main_thread(move || show_gateway(&handle, scheme, &host, port));
            }
        });
        // No auto-restart by the host: the supervisor owns restarts.
        eprintln!("host: sidecar stdout closed; not restarting it");
    });
}

fn show_gateway(app: &AppHandle, scheme: &str, gateway_host: &str, port: u16) {
    let Some(window) = app.get_webview_window("main") else { return };
    match format!("{scheme}://{gateway_host}:{port}/").parse::<Url>() {
        Ok(url) => {
            let _ = window.navigate(url);
        }
        Err(e) => eprintln!("host: bad gateway url: {e}"),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn stop_sidecar(app: &AppHandle) {
    let slot = app.state::<SidecarSlot>();
    let taken = slot.0.lock().unwrap_or_else(|p| p.into_inner()).take();
    if let Some(child) = taken {
        sidecar::stop(child);
    }
}

fn build_tray(app: &App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show", true, None::<&str>)?;
    let trust = MenuItem::with_id(app, "trust", "Trust CA", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &trust, &quit])?;
    let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
        "show" => show_main(app),
        // Off the event loop: security may wait for a keychain prompt.
        "trust" => {
            let handle = app.clone();
            std::thread::spawn(move || trust_ca(&handle));
        }
        "quit" => app.exit(0),
        _ => {}
    });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

// Validates <dir>/certs/ca.crt, stages the validated bytes in a 0600 file, trusts that copy, removes it.
fn trust_ca(app: &AppHandle) {
    let dir = app.state::<HostInfo>().dir.clone();
    let source = dir.join("certs").join("ca.crt");
    let checked = match ca_check::check(&source) {
        Ok(checked) => checked,
        Err(reason) => {
            eprintln!("trust: {reason}");
            return;
        }
    };
    let staged = std::env::temp_dir().join(format!("lan-ca-{}-{}.crt", std::process::id(), checked.sha256));
    let _ = std::fs::remove_file(&staged);
    if let Err(e) = write_private(&staged, &checked.bytes) {
        eprintln!("trust: cannot stage CA: {e}");
        return;
    }
    let keychain = std::env::var("HOME").map(|home| format!("{home}/Library/Keychains/login.keychain-db"));
    let result = match keychain {
        Ok(path) => std::process::Command::new("/usr/bin/security")
            .args(["add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k", &path])
            .arg(&staged)
            .status(),
        Err(e) => Err(std::io::Error::other(e)),
    };
    let _ = std::fs::remove_file(&staged);
    match result {
        Ok(status) if status.success() => eprintln!("trust: CA sha256 {} trusted", checked.sha256),
        Ok(status) => eprintln!("trust: security exited {status}; sha256 {}", checked.sha256),
        Err(e) => eprintln!("trust: cannot run security: {e}"),
    }
}

fn write_private(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?;
    file.write_all(bytes)
}

fn install_signal_handlers() {
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        // SAFETY: the handler only stores into an AtomicBool, which is async-signal-safe.
        unsafe {
            libc::signal(signal, on_terminate as *const () as libc::sighandler_t);
        }
    }
}
