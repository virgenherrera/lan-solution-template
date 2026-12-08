# K2 native federation evidence

Question: does a real `@angular-architects/native-federation` host load a real remote at run time when both are served from one plain http origin on the LAN IP (not localhost, not https)?

Scope: spike in `tools/spikes/k2-native-federation/`. Not product code. Criteria: `odd/tasks/native-clients.md` (Probe criteria, K2; specs S2, S7). Everything not listed below is "not verified".

## Verdict

PASS on macOS arm64, one machine (browser and server on the same Mac, connecting to its LAN IP `192.168.1.9` on `en0`, not loopback; the server saw the client as `192.168.1.9`). A host and a remote built with the Angular CLI builder and the library's own schematic loaded the remote through `initFederation` + `loadRemoteModule` over `http://192.168.1.9:<port>` in Playwright Chromium and Playwright WebKit. The missing-remote negative control shows `K2 REMOTE FAILED` and the host stays clickable. Required rows K2.1-K2.3 PASS; K2.5 PASS. The Tauri window is not run; a physical Android phone passed (see the last section).

## Command

```
bash tools/spikes/k2-native-federation/run.sh
```

Exit `0`, last result line `K2 RESULT PASS (required rows K2.1-K2.3)`. Runs `make.sh` when the builds are missing (Angular workspace in a fixed scratch dir `$TMPDIR/k2-native-federation-scratch`, outside the repo), starts the Bun server on `0.0.0.0`, drives Playwright, deletes the scratch dir on exit unless `K2_KEEP=1`. The run was done twice (first with `K2_KEEP=1`, then plain): same rows; the plain run reused the kept builds (same build id) and the scratch dir was gone afterwards. `make.sh` ran from scratch once with the final scripts (the `K2_KEEP=1` run). Port is random in 20000-34999.

## Versions

- Angular 22.3.0 (same as the repo catalog), `@angular/cli` 22.3.0, TypeScript 6.0.3, rxjs 7.8.2
- `@angular-architects/native-federation` 22.3.0 (peer `@angular/build ~22.3.0`); it pulls `@softarc/native-federation` 4.11.0, `@softarc/native-federation-orchestrator` 4.10.2, `es-module-shims` 2.8.4
- Playwright 1.65.1; Chromium headless shell 159.0.8154.6; WebKit 27.2 (playwright webkit v2388)
- Generated with `ng new`, `ng generate application` (host, `k2-remote`) and `ng generate @angular-architects/native-federation:init` (`--type dynamic-host` for the host, `--type remote` for the remote). Hand-written: remote `marker.ts`, host `app.ts`/`app.html`, host `federation.manifest.json`; one `sed` on the generated `federation.config.mjs` (expose points to `marker.ts`); range-to-exact pinning in `package.json`.

## Matrix (as observed)

```
K2.1 | marker on http://192.168.1.9:<port>, remoteLoaded true | "K2 REMOTE MARKER k2-20261202121337", report remoteLoaded true, origin http://192.168.1.9:<port>, from 192.168.1.9 | PASS
K2.2 | remote requests all 200, no failed request, no console error or warning | 2 requests: /plugins/k2-remote/remoteEntry.json=200, /plugins/k2-remote/Component-7NUK2QZX.js=200; no problems | PASS
K2.3 | remote dir missing: K2 REMOTE FAILED, host content shown and clickable, remoteLoaded false | text "K2 HOST CONTENT ... K2 REMOTE FAILED NFError: Failed to load module k2-remote/./Component"; button click -> "clicks: 1"; remote request 404; report remoteLoaded false | PASS
K2.4 | recorded | isSecureContext=false, hasServiceWorker=false ('serviceWorker' in navigator) on the LAN IP origin, both browsers | RECORDED
K2.5 | K2.1 in WebKit 27.2 | marker rendered, report remoteLoaded true, no console problems | PASS
```

## What the library injects (K2.4)

- The Angular builder adds `es-module-shims` 2.8.4 as a polyfill (`"polyfills": ["es-module-shims"]` in `angular.json`, bundled in `polyfills-*.js`). `index.html` gets `<script type="esms-options">{"shimMode":true}</script>` and the app entry is `<script type="module-shim" src="main-*.js">`.
- At run time `initFederation` adds one inline `<script type="importmap-shim">` (imports for the shared `@angular/*`, `rxjs`, `tslib`, built from the host and remote `remoteEntry.json`). Debug log: "Added import map to browser". `importShim` is a function on `globalThis`. No native `<script type="importmap">` is added.
- The remote request list is only `remoteEntry.json` and `Component-*.js`: the shared Angular packages come from the host.
- Finding while building: the manifest key must equal the remote's federation `name`. A key `k2-remote` over a remote named `remote` fetched the entry (200) but failed with "Remote 'k2-remote' is not initialized" and a console warning. The app is named `k2-remote` so both match.

## Disk

`df -h /` before the first build: 35Gi available (13Gi used). After the final run (scratch deleted): 34Gi available, 13Gi used. Scratch peaked at 1.2 GB: `ws` 277 MB (with `node_modules`), `browsers` 927 MB (Chromium + WebKit + ffmpeg), `pw` 19 MB.

## Not verified

- Tauri window (K1.x window plus K2 inside it): not run (`serve.sh` is written for it).

## K2 on an Android emulator (2026-12-02)

Android 15 emulator (`sdk_gphone64_arm64`, Chrome 124.0.6367.219), reaching the Mac as `10.0.2.2`. `K2_PORT=<port> bash tools/spikes/k2-native-federation/serve.sh` (builds kept with `K2_KEEP=1`), then `adb shell am start -a android.intent.action.VIEW -d "http://10.0.2.2:<port>/?run=k2-emulator" com.android.chrome`. The page rendered the host content and the remote marker (`K2 REMOTE MARKER k2-20261202225120`); the server received `{"run":"k2-emulator","remoteLoaded":true,"markerText":"K2 REMOTE MARKER k2-20261202225120","isSecureContext":false,"hasServiceWorker":false,"origin":"http://10.0.2.2:<port>"}` with a mobile Chrome user agent. The real Native Federation loaded the remote over plain http in mobile Chrome. The server saw `127.0.0.1` (emulator NAT): not a second physical device. The negative control (remote missing) was not repeated on the emulator, and the Tauri window and a physical phone are still not verified.
- Phone browser on the LAN: not run.
- Windows, Linux, iOS, Android webviews.
- https, a service worker actually registering, other ports or hosts than the one used.
- Playwright WebKit is not the Tauri macOS webview; it is the closest available engine.

## K2 on a physical phone (2026-12-03)

Samsung Galaxy A35 (`SM-A356E`, Android 16, Chrome 134) at `192.168.1.14`, Mac at `192.168.1.9`. `K2_KEEP=1 K2_PORT=24290 bash tools/spikes/k2-native-federation/serve.sh`, then `adb shell am start -a android.intent.action.VIEW -d "http://192.168.1.9:24290/?run=k2-a35" com.android.chrome`. The server received, from `192.168.1.14`: `{"run":"k2-a35","remoteLoaded":true,"markerText":"K2 REMOTE MARKER k2-20261203085725","isSecureContext":false,"hasServiceWorker":false,"origin":"http://192.168.1.9:24290"}`. The real Native Federation loaded the remote over plain http in Chrome on a physical device. Not verified: the negative control on the phone, the Tauri window, iPhone.
