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
                if let Err(e) = window.hide() {
                    eprintln!("host: hide window failed: {e}");
                }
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
                if let Err(e) = app.run_on_main_thread(move || show_gateway(&handle, scheme, &host, port)) {
                    eprintln!("host: cannot show gateway: {e}");
                }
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
            if let Err(e) = window.navigate(url) {
                eprintln!("host: navigate failed: {e}");
            }
        }
        Err(e) => eprintln!("host: bad gateway url: {e}"),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if let Err(e) = window.show() {
            eprintln!("host: show window failed: {e}");
        }
        if let Err(e) = window.set_focus() {
            eprintln!("host: focus window failed: {e}");
        }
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
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
        "show" => show_main(app),
        "quit" => app.exit(0),
        _ => {}
    });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn install_signal_handlers() {
    for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
        // SAFETY: the handler only stores into an AtomicBool, which is async-signal-safe.
        unsafe {
            libc::signal(signal, on_terminate as *const () as libc::sighandler_t);
        }
    }
}
