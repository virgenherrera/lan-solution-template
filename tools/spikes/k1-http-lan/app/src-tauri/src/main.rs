// K1 probe: one window on an external URL, process exits by itself.
// env K1_URL (required), K1_SECONDS (default 12).
use std::{env, process, thread, time::Duration};
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
  let url = env::var("K1_URL").expect("K1_URL is required");
  let secs: u64 = env::var("K1_SECONDS").ok().and_then(|s| s.parse().ok()).unwrap_or(12);
  tauri::Builder::default()
    .setup(move |app| {
      let parsed = url.parse().expect("K1_URL is not a URL");
      WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
        .title("k1-probe")
        .build()?;
      thread::spawn(move || {
        thread::sleep(Duration::from_secs(secs));
        process::exit(0);
      });
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("k1-probe failed");
}
