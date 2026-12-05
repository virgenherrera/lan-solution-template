# Desktop shell

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can a Tauri window on a desktop host a gateway as a sidecar and load the app from it over the LAN?

**Answer.** YES on macOS arm64 for the host lifecycle and for a window loading a LAN-IP page over http. Tauri is the desktop shell only; phones are browsers ([ADR-006](../architecture/adr/ADR-006-http-same-origin-on-the-lan.md) decision 5). Host contract: [ADR-002](../architecture/adr/ADR-002-desktop-csp-and-sidecar.md).

## Minimal code

The host reads the scheme from the config and the window navigates to `scheme://host:port/`:

[`apps/desktop/src-tauri/src/sidecar.rs` L76-L83](../../apps/desktop/src-tauri/src/sidecar.rs#L76-L83)

```rust
pub fn read_config(dir: &Path) -> Result<(NetConfig, &'static str, Duration), String> {
    let path = dir.join("config").join("config.json");
    let text = std::fs::read_to_string(&path).map_err(|e| format!("config: cannot read {}: {e}", path.display()))?;
    let parsed: ConfigFile = serde_json::from_str(&text).map_err(|e| format!("config: {e}"))?;
    let grace = Duration::from_millis(parsed.supervisor.stop_grace_ms) + STOP_MARGIN;
    let scheme = if parsed.tls.is_some() { "https" } else { "http" };
    Ok((parsed.net, scheme, grace))
}
```

[`apps/desktop/src-tauri/src/lib.rs` L141-L148](../../apps/desktop/src-tauri/src/lib.rs#L141-L148)

```rust
fn show_gateway(app: &AppHandle, scheme: &str, gateway_host: &str, port: u16) {
    let Some(window) = app.get_webview_window("main") else { return };
    match format!("{scheme}://{gateway_host}:{port}/").parse::<Url>() {
        Ok(url) => {
            let _ = window.navigate(url);
        }
        Err(e) => eprintln!("host: bad gateway url: {e}"),
    }
```

The K1 probe window on an external URL:

[`tools/spikes/k1-http-lan/app/src-tauri/src/main.rs` L10-L14](../../tools/spikes/k1-http-lan/app/src-tauri/src/main.rs#L10-L14)

```rust
    .setup(move |app| {
      let parsed = url.parse().expect("K1_URL is not a URL");
      WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
        .title("k1-probe")
        .build()?;
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Window on `http://127.0.0.1` and on `http://192.168.1.9` (default and `NSAllowsLocalNetworking` plist) | K1.1, K1.3, K1.4, K1.5 PASS; K1.2 report arrived | Darwin 27.2.0 arm64, Tauri 2.12.7 | [k1-http-lan.md](../evidence/k1-http-lan.md); `bash tools/spikes/k1-http-lan/run.sh` |
| Host starts the sidecar, `/api/health` 200 over http, SIGTERM exits 0 and the sidecar is gone | test passes | macOS arm64, real window server | `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache`, [desktop.e2e.test.ts L134-L147](../../tests/desktop/src/desktop.e2e.test.ts#L134-L147) |
| Busy port | host exits 70 with `port busy`, no sidecar | same | [desktop.e2e.test.ts L164-L196](../../tests/desktop/src/desktop.e2e.test.ts#L164-L196) |
| Debug build size of the Cargo target | 1.5 GB | macOS arm64, cargo 1.94.1 | [ADR-002](../architecture/adr/ADR-002-desktop-csp-and-sidecar.md), "Consequences" |

## Limits

- The window page has no IPC: the capability set is empty (ADR-002 decision 1).
- The earlier https path needed the owner to trust the generated CA by hand before the webview loaded anything (P2); that path was removed ([ADR-006](../architecture/adr/ADR-006-http-same-origin-on-the-lan.md) decision 4).
- Whether the default `Info.plist` passes because WKWebView page loads are outside ATS here was not determined; only the outcome was measured.

## Not verified

The desktop window against the real gateway over the LAN IP; GUI behavior (tray, close to tray, navigation filter on a real navigation, splash, autostart); Windows (WebView2) and Linux (WebKitGTK); Tauri on mobile (out of scope); signed or notarized bundles ([ADR-002](../architecture/adr/ADR-002-desktop-csp-and-sidecar.md), [roadmap](../roadmap.md)).
