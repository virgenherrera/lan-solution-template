# K1 http on the LAN evidence

Question: does a Tauri 2.12.7 window on macOS load a page from plain `http://<LAN IP>:<port>` and run it (same-origin fetch, dynamic import), and under which `Info.plist` App Transport Security (ATS) setting?

Scope: spike in `tools/spikes/k1-http-lan/`. Not product code. Everything not listed below is "not verified".

## Verdict

PASS on macOS arm64, one machine (window and server on the same Mac, window loading its LAN IP `192.168.1.9` on `en0`). K1.1, K1.3, K1.4 and K1.5 behave as required. The LAN-IP page loaded and ran with the default bundle `Info.plist` too (K1.2: report arrived), so no ATS key was needed on this machine; `NSAllowsLocalNetworking` also passes. `NSAllowsArbitraryLoads` was not needed and not tried. K1.6 (owner's phone) was not run.

Over the LAN IP the page is not a secure context: `isSecureContext`, `crypto.subtle`, `crypto.randomUUID` and `navigator.serviceWorker` are all false/absent. Over `127.0.0.1` they are all true.

## Command

```
bash tools/spikes/k1-http-lan/run.sh
```

Builds the two bundles (default and `NSAllowsLocalNetworking`) with `pnpm dlx @tauri-apps/cli@2.12.6 build --debug --bundles app`, starts `server.ts` on `0.0.0.0` at a random port in 20000-39999, runs each row by starting `k1-probe.app/Contents/MacOS/k1-probe` directly (window closes itself after 10 s), and exits 0 with `K1 RESULT PASS`.

## Rows (as observed)

```
K1.1 | report arrives (default plist, 127.0.0.1)              | arrived                                       | PASS
K1.2 | recorded (default plist, LAN IP)                       | arrived                                       | RECORDED
K1.3 | report arrives (NSAllowsLocalNetworking, LAN IP)       | arrived                                       | PASS
K1.4 | fetchOk and importOk true on LAN IP                    | fetchOk=true importOk=true                    | PASS
K1.5 | no report with server stopped                          | no report (server was stopped)                | PASS
K1.6 | Android emulator, then a physical Galaxy A35 on the Wi-Fi | report arrived from 192.168.1.14, fetchOk and importOk true | PASS
```

Reports (server log, remote address is the Mac's own LAN IP for the LAN rows):

| Run | origin | fetchOk | importOk | isSecureContext | hasSubtle | hasRandomUUID | hasServiceWorker |
| --- | --- | --- | --- | --- | --- | --- | --- |
| k1.1 (default plist) | `http://127.0.0.1:34193` | true | true | true | true | true | true |
| k1.2 (default plist) | `http://192.168.1.9:34193` | true | true | false | false | false | false |
| k1.3 (`NSAllowsLocalNetworking`) | `http://192.168.1.9:34193` | true | true | false | false | false | false |

User agent in every report: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)`.

K1.5 is a negative control of the report path only: with the server stopped the window cannot report; the run checked the report file had no `k1.5` line.

## Info.plist keys

- Default variant: no `Info.plist` in `app/src-tauri`; the generated bundle `Info.plist` has no `NSAppTransportSecurity` key (`grep -c` gave 0).
- Local variant: `app/src-tauri/Info.plist`, merged by the Tauri CLI at bundle time (documented Tauri v2 route, macOS application bundle page), written by `build-app.sh`:

```
<key>NSAppTransportSecurity</key>
<dict>
	<key>NSAllowsLocalNetworking</key>
	<true/>
</dict>
```

The built bundle contained exactly this block (read back with `grep -A4`).

## Versions and build

- `tauri =2.12.7`, `tauri-build =2.7.6` (same as `apps/desktop/src-tauri/Cargo.toml`), no plugins, capability `permissions: []`, CSP `null`. `Cargo.lock` seeded from `apps/desktop/src-tauri/Cargo.lock`.
- Tauri CLI `@tauri-apps/cli@2.12.6` through `pnpm dlx` (no 2.12.7 CLI exists on npm; 2.12.6 is the newest 2.12.x).
- `rustc 1.94.1`, `cargo 1.94.1`, Bun, macOS Darwin 27.2.0 arm64. Bundle is ad-hoc signed (`codesign -dv`).
- Cargo target dir `${TMPDIR}/lan-k1-target`: 1.2 GB after the build. `df -h /` before 36Gi available, after 35Gi.

## Not verified

- Windows, Linux (WebView2, WebKitGTK).
- A second computer connecting to the app or to the server.
- iPhone: not run.

## K1.6 on an Android emulator (2026-12-02)

Android 15 emulator (`sdk_gphone64_arm64`, AVD `Maestro_ANDROID_pixel_6_android-35`, Chrome 124.0.6367.219), reaching the Mac as `10.0.2.2`. `bash tools/spikes/k1-http-lan/serve-for-phone.sh <port>` on the Mac, then `adb shell am start -a android.intent.action.VIEW -d "http://10.0.2.2:<port>/?run=k1.6-emulator" com.android.chrome`. Chrome opened the plain http address with no certificate step and ran the page. The server received the report `{"run":"k1.6-emulator","fetchOk":true,"importOk":true,"isSecureContext":false,"hasSubtle":false,"hasRandomUUID":false,"hasServiceWorker":false,"origin":"http://10.0.2.2:<port>"}` with a mobile Chrome user agent. Same-origin fetch and dynamic import work over http; the secure-context APIs are absent, as on the Mac LAN origin. The server saw the connection from `127.0.0.1` (the emulator NAT), so this is not a second physical device; a real phone on the Wi-Fi is not verified.
- Whether macOS shows a Local Network permission prompt on a first run: none was observed (reports arrived); a fresh machine was not tested.
- Release profile, signed or notarized bundles, other macOS versions.
- Whether the default plist passes because WKWebView page loads are not subject to ATS here or for another reason: only the outcome was measured.

## K1.6 on a physical phone (2026-12-03)

Samsung Galaxy A35 (`SM-A356E`, Android 16, Chrome 134), USB debugging, Wi-Fi `mega-casa`, phone at `192.168.1.14`, Mac at `192.168.1.9`. `bash tools/spikes/k1-http-lan/serve-for-phone.sh 23456` on the Mac, then `adb shell am start -a android.intent.action.VIEW -d "http://192.168.1.9:23456/?run=k1.6-a35" com.android.chrome`. Chrome opened the plain http LAN address with no certificate step. The server logged the report `{"run":"k1.6-a35","fetchOk":true,"importOk":true,"isSecureContext":false,"hasSubtle":false,"hasRandomUUID":false,"hasServiceWorker":false,"origin":"http://192.168.1.9:23456","remote":"192.168.1.14"}` from a non-Mac address. Same-origin fetch and dynamic import work over http on a real device; the secure-context APIs are absent. Not verified: macOS Local Network prompt on a fresh machine, behavior after an IP change.
