# P2: Tauri webview loads an ES module from the https gateway origin

Probe P2 of `odd/tasks/extension-probes.md` (S6). Question: does the desktop shell's webview (WKWebView, macOS arm64) load and run a module served from the https origin under a private CA, with the product CSP (`apps/desktop/src-tauri/tauri.conf.json`), the navigation filter (`navigation_allowed` in `apps/desktop/src-tauri/src/lib.rs`) and capability permissions `[]`. No product file is changed. Evidence: `docs/evidence/p2-tauri-webview.md`.

## Files

| Path | Role |
|---|---|
| `run.sh` | Builds the host, stages it, compiles the stand-in, launches the host, waits for a report, prints the verdict. |
| `stand-in.ts` | Bun program compiled to `api-gateway` (the name the host spawns). Serves `site/` over https with the leaf from `--generate-certs`, records accesses and reports, speaks the sidecar stdout/stdin protocol. |
| `verdict.ts` | Reads the recorder files and prints one JSON verdict. Exit 0 PASS, 2 BLOCKED-NEEDS-HUMAN, 1 FAIL. |
| `site/index.html`, `site/page.js` | The probe page: `import()` of the remote, service-worker registration in a try/catch, CSP violation listener, POST of the result to `/recorder`. |
| `site/plugins/acme-remote/5e1f0c9a/remoteEntry.js` | Federation-shaped module (`init`, `get`) that returns the marker. |
| `site/sw.js` | Minimal service worker. |

The product CSP is read from `tauri.conf.json` at run time (`csp.txt` in the stage) and sent unchanged by the stand-in. The gateway itself sends no CSP header (`grep` of `apps/api-gateway/src` finds none), so the stand-in header is the only CSP the https page carries. The product CSP as written applies to the Tauri-served splash (`tauri:` scheme), not to this page: not verified in the webview.

## Human checklist

The trust step is a human action: the webview does not trust the generated private CA on its own, and the probe does not use macOS `security` itself. The host's own tray item `Trust CA` does the trust.

Precondition: no `lan-desktop` process running, and ports 3000 and 3443 free.

1. Run `bash tools/spikes/p2-tauri-webview/run.sh`. It prints `work dir: <WORK>` (keep it; the rest refers to it). Expected: the script exits `2` (BLOCKED-NEEDS-HUMAN) and a window titled `LAN Solution` stays open. Its content is a certificate or connection error page, not the probe page. Note the exact error text shown (or take a screenshot).
2. Click the `lan-desktop` menu bar icon and choose `Trust CA`. Approve the macOS keychain prompt if it appears.
3. Read `<WORK>/host.stderr`. Expected last line: `trust: CA sha256 f52f95b2f793e929f683a62df05d06f5d9366fa1fbe3520d9e2f7db690aff383 trusted` (the `caSha256` in `<WORK>/generate-certs.json`). If it says `trust: security exited ...` the trust failed: note the line and stop here.
4. Click the menu bar icon and choose `Quit`. Confirm with `pgrep -x lan-desktop` (expected: no output, exit 1).
5. Rerun with the same work dir: `P2_WORK=<WORK> bash tools/spikes/p2-tauri-webview/run.sh`. It reuses the built host, certs and stand-in, clears the recorder, waits up to 90 s (`P2_WAIT_S` to change) and prints the verdict.
6. Expected for PASS: exit `0`, the window shows the probe page, and `<WORK>/verdict.json` has `"verdict": "PASS"`, `"marker": "p2-webview-marker-b41c9e27"`. Also read `<WORK>/stage/recorder/report.jsonl`: `serviceWorker.present`, `serviceWorker.register` (ok true, or the error text), `cspViolations` (expected empty), `importError` (expected null). These are the service-worker and CSP results to record in the evidence.
7. If the exit is `2` again after step 2: the webview still does not trust the CA. Report the window text and `host.stderr`. If the exit is `1`: report `verdict.json` (the `reason`, `accessPaths`, `standInErrors`).
8. Click `Quit` in the tray. Then either keep `<WORK>` for a later re-check or delete it with `rm -rf <WORK>` after the evidence is copied.

Exit codes of `run.sh`: 0 PASS, 1 FAIL, 2 BLOCKED-NEEDS-HUMAN, 3 a host already running, 4 a guarded product file changed during the run, 5 setup error.

## Cleanup after the run

Remove the throwaway CA named "LAN Solution Private CA" from your login keychain using Keychain Access (search the name, delete the certificate). Then delete the work directory you passed as `P2_WORK`.
