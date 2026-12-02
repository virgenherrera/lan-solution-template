# P2: Tauri webview and an https module from the gateway origin

[Home](../../README.md) | [Docs](../README.md)

Probe P2 of `odd/tasks/extension-probes.md` (S6), folder `tools/spikes/p2-tauri-webview/`. Every fact below comes from a command run on 2026-12-01 (UTC 2026-12-02 for the timestamps). Anything not measured is written "not verified".

## Verdict

PASS on macOS arm64. After the owner trusted the generated CA through the tray item, the WKWebView of the desktop shell loaded the https origin, imported the extension remote served from /plugins/, registered a service worker on that origin and reported the marker, with no CSP violation and no IPC permission added. Details are in the second run below.

## Versions and inputs

| Item | Value | Source |
|---|---|---|
| macOS kernel | Darwin 27.2.0 arm64 | `uname -srm` |
| Bun | 1.4.5 | `bun --version` |
| Node | v26.13.0 | `node -v` |
| rustc, cargo | 1.94.1 (e408947bf 2026-03-25), 1.94.1 (29ea6fb6a 2026-03-24) | `rustc -V`, `cargo -V` |
| tauri | 2.12.7 (exact pin) | `apps/desktop/src-tauri/Cargo.toml` |
| tauri-build | 2.7.6 (exact pin) | `apps/desktop/src-tauri/Cargo.toml` |
| Gateway binary | `dist/api-gateway`, 98,439,810 bytes (built before this run; not rebuilt) | `ls -l dist/api-gateway` |
| Real gateway `caSha256` | `f52f95b2f793e929f683a62df05d06f5d9366fa1fbe3520d9e2f7db690aff383` | `api-gateway --generate-certs` (env -i) |
| Leaf SAN | `DNS:192.168.1.9, DNS:localhost, IP Address:127.0.0.1, IP Address:0:0:0:0:0:0:0:1` | `node` `X509Certificate` on `leaf.crt` |
| Leaf sha256 | `AE:7D:15:65:53:C4:48:B3:91:C3:85:81:C8:F0:18:74:56:E5:5C:B7:0B:45:96:59:DF:E6:DA:23:F0:D3:47:B8` | `X509Certificate.fingerprint256` |

Product files used as the input (not changed by this probe):

| File | sha256 |
|---|---|
| `apps/desktop/src-tauri/tauri.conf.json` | `d0eaafdc1fdf908d053bcbf17b774865d52edcdb8e6bfa9080f2c57489d82f1f` |
| `apps/desktop/src-tauri/capabilities/default.json` | `b14545d4f4682ed8a567117ae3abac843eb7640f7e1b7d4369f688d34d59c06a` |
| `apps/desktop/src-tauri/src/lib.rs` | `dd781d2b74d25ca55987f334e9c8d150ed97a73cd7e3345c27a6305b43ae1ab7` |
| `apps/desktop/src-tauri/src/sidecar.rs` | `1ce095274036bc2285e4ae1dfa6dce47f0f6267aa65909c3c61ae3479d0b1b5f` |

The product CSP (`app.security.csp` in `tauri.conf.json`) has sha256 `ee06e1e105f756c7fcfc25be315d3423c8af8181260a3f4637400efd92ca5415` as written to `csp.txt` (with the trailing newline). The stand-in sends it unchanged.

Probe files (the run used these exact contents):

| File | sha256 |
|---|---|
| `tools/spikes/p2-tauri-webview/stand-in.ts` | `6bbae516f23d25e3077c36300e40a85a3ccdf4e128ed087a5e340c12f9c9ab08` |
| `tools/spikes/p2-tauri-webview/verdict.ts` | `2fad982fe0236f28e11f65eea799dca42dee370a4ffbce2fbd66f1d59c7d8f14` |
| `tools/spikes/p2-tauri-webview/run.sh` | `9485d3be2a7a4c4c742cd7e2f8345355353044b3236dca1214a7f1fa3697a0a2` |
| `tools/spikes/p2-tauri-webview/site/page.js` | `cb094058db395d2b0c191782c734af287aa0c9e06ebeb8fad0d9bd84ff9f0da0` |
| `tools/spikes/p2-tauri-webview/site/plugins/acme-remote/5e1f0c9a/remoteEntry.js` | `bf16ed2e73105c3c37269b0bc798c74d4b6ca1fafb12c53dbebfd72b4b9045d4` |

Staged binaries of the last run: stand-in (compiled `api-gateway`) `67847b61684ef139d2b7eed2ae03baac8d0594eb249f5db9c6a4ec49b5ff6547` (89 MB); host (`lan-desktop`, debug) `9956b1cd0faedb43322602a5b0a4fe3c85b38b80b1e23b9bfe4f937212e92225` (23 MB).

## Commands and exit codes

| Command | Exit | Observed |
|---|---|---|
| `bash tools/spikes/p2-tauri-webview/run.sh` (first run, builds the host) | 2 | `cargo build --locked` (via `desktop.sh build`): `Finished dev profile [unoptimized]` in 31.40 s, target dir 1.3 G under the work dir (deleted after the copy). Verdict `BLOCKED-NEEDS-HUMAN`, `accessCount` 0. Host stderr: `host: sidecar state starting`, `host: sidecar state running`. |
| `node` `X509Certificate` check on `stage/certs/leaf.crt` (inside `run.sh`) | 0 | SAN and fingerprint as in the table above. |
| `bun build --compile stand-in.ts --outfile <stage>/api-gateway` (inside `run.sh`) | 0 | `compile` step, 241 ms in the last run. |
| `bun tools/spikes/p2-tauri-webview/verdict.ts <recorder> <csp.txt>` (smoke, hand-written report, not the webview) | 0 | `verdict: PASS`, `accessCount` 7 (GET /, /page.js, the remote, /sw.js, /config/config.json (404 after `..` normalisation), /missing (404), POST /recorder). Used only to check the stand-in and the verdict logic; the recorder was emptied before the runs below. |
| Smoke client (Bun `fetch` with the generated CA) against the running stand-in | 0 | `/` 200 `text/html`, `/page.js` 200 `text/javascript`, remote 200, `/sw.js` 200, POST `/recorder` 200 `ok`. Every response carried the CSP header. |
| `kill -TERM <host pid>` (first run's host) | host exits | stderr `host: sidecar state stopped`, then `host: sidecar stdout closed; not restarting it`; `pgrep -f` on the stage sidecar: no process. |
| `bash tools/spikes/p2-tauri-webview/run.sh` with `P2_WORK` set (final source, reuse of the stage) | 2 | Same verdict `BLOCKED-NEEDS-HUMAN`, `accessCount` 0. The product file hashes before and after are identical (checked by the script, exit 4 otherwise). |

`df` on the repo path (`/System/Volumes/Data`, the volume that holds the repo): before the first run 38 Gi available (92% used); after the final run 38 Gi available. The work dir kept for the human run is 108 MB; the cargo target was deleted.

## What the stand-in does (facts of the code, verified by the smoke client)

- Listens with Bun `Bun.serve` on `net.bind:net.httpsPort` (`127.0.0.1:3443`) with `certs/leaf.crt` and `leaf.key` from `--generate-certs`.
- Prints `{"kind":"status","state":"starting"}` then `running` on stdout, and stops on `{"kind":"shutdown"}` or stdin EOF with `stopped` and exit 0 (observed on SIGTERM of the host, see above).
- Serves `site/` with the product CSP header, path traversal refused (`..` normalised by the URL parser; a missing file is 404).
- Records every request to `recorder/access.jsonl` and every POST to `/recorder` to `recorder/report.jsonl`.

## Owner observation before the trust step

The owner supplied a screenshot of the open window (title "LAN Solution"): it shows the splash with the text "Starting the gateway..." and no certificate or connection error page. The host log from the same run says the sidecar reached `running` and the webview navigated to the https origin, and no request reached the stand-in. Read together, a navigation rejected for an untrusted private CA leaves the splash on screen with no visible error. Not verified: that the TLS rejection is the cause (the trust step and the rerun decide that).

## Second run after the trust step (stable work dir)

- The first work dir was deleted while the host still ran from it, so the tray item could not read `certs/ca.crt` and did nothing. The run was invalid and was repeated with `P2_WORK=$TMPDIR/p2-work` (a fixed name no other cleanup touches).
- Trust step: the owner clicked `Trust CA` and approved the keychain prompt with their fingerprint. `host.stderr` recorded `trust: CA sha256 82dd9468…b4d1 trusted`. `security dump-trust-settings` listed one certificate, `LAN Solution Private CA`, with an SSL trust setting.
- `run.sh` rerun with the same work dir: exit 0, `verdict.json` `PASS`.
- Requests that reached the stand-in, in order: `GET /`, `GET /page.js`, `GET /plugins/acme-remote/5e1f0c9a/remoteEntry.js`, `GET /sw.js`, `POST /recorder` (5).
- Report posted by the page: location `https://127.0.0.1:3443/`, WebKit user agent, `cspViolations: []`, `importError: null`, `serviceWorker.present: true`, `serviceWorker.register.ok: true` with scope `https://127.0.0.1:3443/`, marker `p2-webview-marker-b41c9e27`.
- Product file sha256 identical before and after (`tauri.conf.json`, `capabilities/default.json`, `src/lib.rs`, `src/sidecar.rs`).
- Observed without a trusted CA (owner screenshot and first run): the window stays on the splash with no visible error and no request reaches the server.

## What is still not verified

- The CSP seen by the page is the stand-in's header (same string as the product CSP for the splash). The real gateway sends no CSP header: how its pages are governed in the webview is not verified.
- The service worker registered; its caching of runtime remotes inside the webview is not verified (P4 measured caching in Chromium only).
- Only the leaf-trusting path of `add-trusted-cert -r trustRoot -p ssl` in the login keychain was exercised on one macOS version; other macOS versions are not verified.
- Linux (WebKitGTK) and Windows (WebView2): not built or run.
- The CA added to the owner's login keychain is a throwaway; removing it is a manual step (see the README).
