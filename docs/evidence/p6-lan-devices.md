# P6: LAN device reaches the gateway over https with a private CA (step A, Android emulator)

[Home](../../README.md) | [Docs](../README.md)

Probe P6 of `odd/tasks/extension-probes.md` (S6, S7). Every fact below comes from a command run on 2026-12-01 (local time, Mac arm64, macOS 27.2.1) in this repository. Anything not measured is written "not verified". Step B (the owner's iPhone) was not run; its procedure is in [Human steps](#human-steps).

## Verdict

**PASS for step A.** On an Android 15 emulator (fresh boot), Chrome 124 loaded `https://10.0.2.2:3443/plugins/p6/index.html` over the private CA, imported the runtime remote (`IMPORT OK`), registered and activated a service worker (`SW OK`), and, with the gateway stopped, reloaded the page from the worker cache (`CACHED OK`). The CA was trusted through the user trust list, installed by a Maestro-driven Settings flow. No certificate-error bypass was used.

The route the brief ranked first failed: putting the CA into the system trust list (`/apex/com.android.conscrypt/cacerts`, via `adb root` and a tmpfs mount) did **not** make Chrome 124 trust it (`NET::ERR_CERT_AUTHORITY_INVALID`). See [Trust routes](#trust-routes).

Step B (iPhone) is **not run**. Its verdict stays open until the owner performs [Human steps](#human-steps).

## Question and scope

Question (from the spec): can a phone-class browser on the LAN open the gateway over https with a private CA, import a runtime remote, and register a service worker?

- Step A: Android emulator `Maestro_ANDROID_pixel_6_android-35`, driven by Maestro (owner authorized adb, the emulator and Maestro, L6).
- Step B: iPhone. Prepared only. Nothing ran on a physical device.
- The gateway binary is the parent's `dist/api-gateway`, reused as-is. No nx build and no `test:e2e` run.

## Versions and artifacts

| Item | Value | Source |
|---|---|---|
| Node | v26.13.0 | `node -v` |
| adb | 1.0.41 | `adb version` |
| Android emulator | 36.4.9.0 (build 14788078) | `emulator -version` |
| Maestro | 2.13.0 | `maestro --version` |
| AVD | `Maestro_ANDROID_pixel_6_android-35` (`~/.android/avd`) | `config.ini` |
| System image | `system-images/android-35/google_apis/arm64-v8a/`, tag `google_apis` (not `google_apis_playstore`) | `config.ini` |
| Android | 15, SDK 35 | `adb shell getprop ro.build.version.release` / `ro.build.version.sdk` |
| Build fingerprint | `google/sdk_gphone64_arm64/emu64a:15/AE3A.240806.043/12960925:userdebug/dev-keys` | `getprop ro.build.fingerprint` |
| `adb root` | works (`restarting adbd as root`, `id -u` = 0) | run log |
| Chrome | 124.0.6367.219 (`versionName`) | `adb shell dumpsys package com.android.chrome` |
| WebView | 124.0.6367.219 | `dumpsys package com.google.android.webview` |
| Gateway binary | `dist/api-gateway`, 98,439,810 bytes, sha256 `e1bf862c088f16dc81185eecba98d848fb34f7dba086608cc336d9e53c87a2ab`, mtime 2026-12-01 19:16 | `shasum -a 256` before and after the run; unchanged |
| Copied binary | `<scratch>/base/api-gateway` | `shasum -a 256`: same sha256 |
| CA file | `<scratch>/base/certs/ca.crt`, sha256 `e0911ff8ccf602476862b78852000f3576f34046ae4f0f508f9c7699adb5ee0a` | `shasum -a 256` |
| CA sha256 printed by `--generate-certs` | `825ddc47cd1160d8cd0786f91c46fe0d72f0ef8e8bad669ead9bd0ce0a3fd4af` | stdout field `caSha256` |
| Leaf | `<scratch>/base/certs/leaf.crt`, sha256 `772fb672a668718a52143edbc3db72f1566a5747adeb415c1f5fa2a5b3045ef2` | `shasum -a 256` |
| Leaf SAN | `DNS:192.168.1.9, DNS:hv-computer.local, DNS:localhost, IP:10.0.2.2, IP:127.0.0.1, IP:192.168.1.9, IP:::1` | node `X509Certificate.subjectAltName` |
| CA chain check | leaf `checkIssued` true, signature verifies with the CA key; CA `ca` true, valid to 2036 | node `X509Certificate` |

The printed `caSha256` and the `shasum` of the PEM file differ. The relation between them is not verified; this doc uses the file hash.

The CA subject is `CN=LAN Solution Private CA`. Its Android file name is `e1fe7d29.0`, from `cert-name.mjs` (MD5 of the DER subject, first four bytes little-endian). The same algorithm applied to a system certificate pulled from the emulator (`01419da9.0`, subject `Microsoft ECC Root Certificate Authority 2017`) returned `01419da9.0`.

## Harness

Files in `tools/spikes/p6-lan-devices/`:

| File | Role |
|---|---|
| `run.sh` | `up`, `down`, `info`. Copies the binary into `<scratch>/base`, writes `config/config.json` (`net.bind` 0.0.0.0, `httpPort` 3080, `httpsPort` 3443, `tls.extraNames` = LAN IP, `10.0.2.2`, `hv-computer.local`), runs the binary's `--generate-certs`, copies `app/` into `<base>/plugins/`, starts the gateway with stdin from a FIFO held open by `sleep`. `down` sends SIGTERM and checks the port. |
| `android.sh` | `boot` (waits for `sys.boot_completed` and the package service), `versions`, `push-ca` (adb push to `/sdcard/Download/ca.crt`), `trust-system` (route a, measured failing), `stop` (`adb emu kill`). |
| `cert-name.mjs` | Prints the Android `<hash>.0` file name of a PEM certificate. |
| `app/p6/index.html` | Test page, plain JS. Writes the fixed strings into the DOM and into `document.title`. Fetches use `cache: 'reload'`. |
| `app/p6-sw.js` | Plain service worker. Precaches the page and the two remote files on install; cache-first for `/plugins/**`; `/plugins/p6/probe-network` always goes to the network. |
| `app/acme-remote/7c41e0d2/` | Federation-shaped remote: `remoteEntry.json` (`exposes['./widget']`) and `widget.js` (`marker = 'p6-remote-marker-3f9a'`). |
| `maestro/install-ca.yaml` | Settings flow: Security & privacy > More security & privacy > Encryption & credentials > Install a certificate > CA certificate > INSTALL ANYWAY > `ca.crt`. |
| `maestro/first-run.yaml` | Subflow: dismisses Chrome first-run screens when they are visible. |
| `maestro/online.yaml` | Clears Chrome data, opens `${URL}`, asserts `IMPORT OK p6-remote-marker-3f9a`, `SW OK`, and no `PAGE ERROR`. |
| `maestro/offline.yaml` | Opens `${URL}` again without clearing data (gateway down); asserts `CACHED OK`, `IMPORT OK …`, `SW OK`, and no `PAGE ERROR`. |

Page strings (exact ASCII): `IMPORT OK <marker>`, `SW OK`, `CACHED OK`, `PAGE ERROR <text>`. The page prints `CACHED OK` only when the import succeeded, the page is controlled by the worker, and the `probe-network` fetch fails.

Ports: `3080` and `3443` were free (`lsof` check in `run.sh up`). The defaults were used; no other pair was needed.

LAN address: `ipconfig getifaddr en0` returned `192.168.1.9` (en0 is the active Wi-Fi interface here). The script falls back to the default-route interface if en0 has no address. The LocalHostName is `HV-Computer`; the script lowercases it.

## Scenario table (step A)

Final run: a fresh emulator boot (`-no-snapshot-load`, `-read-only`, `-no-snapshot-save`), then the sequence below, in the foreground. Logs are in `<scratch>/run/rerun-*.log`.

| # | Scenario | Command | Exit | Observed | Result |
|---|---|---|---|---|---|
| 1 | Emulator boots | `emulator -avd … -no-window -no-audio -no-snapshot-save -no-snapshot-load -read-only -no-boot-anim` (background), then `android.sh boot` | 0 | `boot completed after 8 polls`; `package service found after 1 polls` | PASS |
| 2 | Gateway up, binary listens on 0.0.0.0 | `run.sh up` | 0 | `http redirect probe 127.0.0.1:3080 -> 308`; `https probe https://192.168.1.9:3443/plugins/p6/index.html with ca.crt -> 200` | PASS |
| 3 | Page and remote served over https with the CA | `curl --cacert <base>/certs/ca.crt https://192.168.1.9:3443/<path>` (earlier run) | 0 | `plugins/p6/index.html` 200 text/html; `plugins/p6-sw.js` 200 text/javascript; `widget.js` 200 text/javascript; `remoteEntry.json` 200 application/json | PASS |
| 4 | CA file on the emulator | `android.sh push-ca` | 0 | `ca.crt` at `/sdcard/Download/ca.crt`; system trust list had no `e1fe7d29.0` after the fresh boot (`ls \| grep -c` = 0) | PASS |
| 5 | CA installed in the user trust list through Settings | `maestro test maestro/install-ca.yaml` | 0 | every tap COMPLETED through `Tap on "ca.crt"` | PASS |
| 6 | Chrome, online: remote imported over https; worker registered and active | `maestro test -e URL=https://10.0.2.2:3443/plugins/p6/index.html maestro/online.yaml` | 0 | `IMPORT OK p6-remote-marker-3f9a` and `SW OK` asserted; `PAGE ERROR.*` not visible | **PASS** |
| 7 | Gateway stopped | `run.sh down` | 0 | `gateway pid 25193 stopped`; `https port 3443 closed`; no `api-gateway` process | PASS |
| 8 | Chrome, offline: page and remote from the worker cache | `maestro test -e URL=… maestro/offline.yaml` | 0 | `CACHED OK`, `IMPORT OK p6-remote-marker-3f9a`, `SW OK` asserted; `PAGE ERROR.*` not visible | **PASS** |
| 9 | Emulator stopped | `android.sh stop` | 0 | `OK: killing emulator, bye bye`; no emulator process afterwards | PASS |

Earlier runs in the same session reached the same results (online `IMPORT OK` + `SW OK`, offline `CACHED OK`) with the page fetching using the HTTP no-cache mode; that fetch option was changed to `cache: 'reload'` after those runs (S1 wording), and the rows above are from the final code.

Maestro output excerpt for row 6 (`run/rerun-online.log`):

```text
Open ${URL}... COMPLETED
Assert that "IMPORT OK p6-remote-marker-3f9a" is visible... COMPLETED
Assert that "SW OK" is visible... COMPLETED
Assert that "PAGE ERROR.*" is not visible... COMPLETED
```

Maestro output excerpt for row 8 (`run/rerun-offline.log`):

```text
Assert that "CACHED OK" is visible... COMPLETED
Assert that "IMPORT OK p6-remote-marker-3f9a" is visible... COMPLETED
Assert that "SW OK" is visible... COMPLETED
Assert that "PAGE ERROR.*" is not visible... COMPLETED
```

Page text read with `uiautomator dump` after row 8: `IMPORT OK p6-remote-marker-3f9a | SW OK | CACHED OK`.

## Trust routes

Each row is a separate route. No bypass flag was used on any row.

| Route | Method | Result | Evidence |
|---|---|---|---|
| (a) system trust list, `adb root` | `android.sh trust-system`: copy the cacerts directory, mount a tmpfs over `/apex/com.android.conscrypt/cacerts`, copy in the CA as `e1fe7d29.0`, `chown root:root`, `chmod 644`, `chcon u:object_r:system_security_cacerts_file:s0` on the directory and its files, `stop` and `start` the framework. | **FAIL**: the file was in the mount inside Chrome's processes (`/proc/<pid>/mountinfo` showed the tmpfs with 146 entries), but Chrome showed `NET::ERR_CERT_AUTHORITY_INVALID` ("Privacy error"); the Maestro `IMPORT OK` assertion FAILED. | `run/maestro-online-sys.log`; `uiautomator dump` text |
| (a) without `chcon` on the mount point | Same, but the tmpfs root kept the `tmpfs` label. | **Framework crash**: `SystemCertificateSource.getDirectory` NPE; `avc: denied { read } … tcontext=u:object_r:tmpfs:s0`; `System zygote died with fatal exception`; package service gone. Recovered with `adb reboot`. | `logcat -b crash` output |
| (b) user trust list | `maestro test maestro/install-ca.yaml` (Settings > Encryption & credentials > Install a certificate > CA certificate > INSTALL ANYWAY > `ca.crt`). No root needed. | **PASS**: Chrome trusted the CA; `IMPORT OK` and `SW OK` appeared with no error page (rows 6 and 8). | `run/rerun-online.log`, `run/rerun-offline.log` |
| (b') user trust list written as root (diagnostic only) | `adb root`, copy the file to `/data/misc/user/0/cacerts-added/`, `am force-stop com.android.chrome`, Maestro online flow. | **PASS** (`IMPORT OK` shown). Used only to show the user trust list is the one Chrome 124 reads here. The file was removed afterwards with `rm`. | `run/maestro-diag-userstore.log` |
| Bypass | None: no `--ignore-certificate-errors`, no SPKI pin flag, no "Proceed anyway". | not applicable | command lines |

The reason route (a) fails is not verified. The APEX path is the documented location for API 34+; Chrome 124 on this image did not use it for this CA in this run.

## Failed attempts and fixes

- First Maestro run failed with `cmd: Can't find service: package`. Cause: the framework restart from route (a) had not finished. `service check package` had printed `found` for a dead service, and my wait loop matched the word `found` in `not found`. Fixed: wait for `: found` and re-run after the framework was stable.
- Route (a) with the tmpfs root lacking `chcon`: `system_server` died (see the table). Fixed by reboot and the `chcon` on the directory; the route still failed (see the table).
- Chrome first-run screens ("Welcome to Chrome", "Use without an account", "Accept & continue", "Got it") blocked the flow. Fixed with optional `runFlow … when visible` steps in `first-run.yaml`.
- A Maestro subflow needs a config header (`appId`, `---`). Added to `first-run.yaml`.
- The page once reported `PAGE ERROR sw worker not active`: `navigator.serviceWorker.ready` resolved while the worker was still `activating`. Fixed by waiting for the `statechange` to `activated`.
- Settings flows started from the file picker failed at the first `scrollUntilVisible`. The final `install-ca.yaml` uses `launchApp` with `stopApp: true`; its final run passed.

## Human steps

Step B (the iPhone) is not run. This is a procedure only. The iOS labels below come from the brief and are **not verified on a device**. Run the Mac commands from the repository root.

1. On the Mac, run `tools/spikes/p6-lan-devices/run.sh up`.
2. On the Mac, run `tools/spikes/p6-lan-devices/run.sh info` and write down the LAN URL and the CA certificate path it prints.
3. On the Mac, when macOS asks whether the application `api-gateway` may accept incoming network connections, click Allow once. Do not change any other firewall setting.
4. On the Mac, open Finder at the `certs` folder of the CA certificate path from step 2.
5. On the Mac, AirDrop `ca.crt` to the iPhone.
6. On the iPhone, tap Accept on the AirDrop prompt.
7. On the iPhone, open Settings and tap "Profile Downloaded" at the top of the list.
8. On the iPhone, tap Install, enter the passcode, and tap Install again.
9. On the iPhone, tap Done.
10. On the iPhone, open Settings > General > About > Certificate Trust Settings.
11. On the iPhone, turn on full trust for "LAN Solution Private CA" and confirm the warning.
12. On the iPhone, open Safari and go to the LAN URL from step 2.
13. On the page, check that the lines `IMPORT OK p6-remote-marker-3f9a` and `SW OK` are shown, and that the tab title starts with `IMPORT OK`.
14. On the iPhone, tap the Share button in Safari.
15. On the iPhone, tap Add to Home Screen.
16. On the iPhone, tap Add.
17. On the iPhone, open the new home-screen app from its icon.
18. On the page, check again that `IMPORT OK p6-remote-marker-3f9a` and `SW OK` are shown. Wait about 10 seconds.
19. On the Mac, run `tools/spikes/p6-lan-devices/run.sh down`.
20. On the iPhone, close the home-screen app from the app switcher.
21. On the iPhone, open the home-screen app from its icon again.
22. On the page, check that `CACHED OK`, `IMPORT OK p6-remote-marker-3f9a` and `SW OK` are shown.
23. On the Mac, run `tools/spikes/p6-lan-devices/run.sh up` to restart the gateway.
24. If Safari shows a certificate warning ("This Connection Is Not Private" or similar), open Settings > General > About > Certificate Trust Settings and check that full trust is on for the CA.
25. If the warning remains, open Settings > General > VPN & Device Management and check that the CA profile is installed.
26. If the warning remains, run `run.sh info` again and use the URL it prints, because the Mac's LAN IP can change.
27. To remove the CA afterwards, open Settings > General > VPN & Device Management, tap the "LAN Solution Private CA" profile, tap Remove Profile, and enter the passcode.
28. To remove the home-screen app, press and hold its icon, tap Remove App, then tap Delete App.
29. On the Mac, run `tools/spikes/p6-lan-devices/run.sh down` when finished.

Expected strings on the page: `IMPORT OK p6-remote-marker-3f9a`, `SW OK`, and after the offline reopen `CACHED OK`. Any `PAGE ERROR <text>` line is a failure; record its text.

Not verified for iOS: whether the AirDropped `.crt` is offered as a profile (step 7); whether the home-screen app has its own service worker registration and cache after the first online load (steps 17 to 22 assume so); whether Safari treats the `.local` name the same as the IP.

## Run info (for step B)

Output of `run.sh info` while the gateway was stopped (the URLs and the CA path are the same while it runs):

```text
state: gateway down
LAN URL (iPhone, Safari): https://192.168.1.9:3443/plugins/p6/index.html
LAN name URL (alternative): https://hv-computer.local:3443/plugins/p6/index.html
emulator URL (Android, 10.0.2.2 is the host alias): https://10.0.2.2:3443/plugins/p6/index.html
redirect URL (http, 308 to https): http://192.168.1.9:3080/
CA certificate (copy to the phone): <scratch>/base/certs/ca.crt
CA certificate sha256: e0911ff8ccf602476862b78852000f3576f34046ae4f0f508f9c7699adb5ee0a
gateway binary (the firewall prompt names this path): <scratch>/base/api-gateway
firewall: the first time the binary listens on 0.0.0.0, macOS may ask "Do you want the application api-gateway to accept incoming network connections?". Choose Allow once. This harness does not change firewall settings.
```

`<scratch>` is `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/gpRjZLLL/gaXsuirT/p6-lan-devices.tLYGIG` on this Mac.

## Environment

| Item | Value | Source |
|---|---|---|
| `df -h /` before | `/dev/disk3s1s1` 460Gi size, 13Gi used, 35Gi avail, 27%, 487k iused | first command of the run |
| `df -h /` after | `/dev/disk3s1s1` 460Gi size, 13Gi used, 35Gi avail, 28%, 487k iused | last command of the run |

## Cleanup and leftovers

- Gateway: stopped (`run.sh down`, exit 0). No `api-gateway` process remained.
- Emulator: stopped (`android.sh stop`). No emulator process remained.
- Scratch root (mktemp, outside the repository): `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/gpRjZLLL/gaXsuirT/p6-lan-devices.tLYGIG` (118 MB: `base/` with the 98 MB binary copy, certs, `app.sqlite`, `plugins/`; `run/` with logs and Maestro output; the FIFO). Not removed: the `rm -rf` of this path was blocked by the safety hook.
- Pointer: `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/gpRjZLLL/gaXsuirT/p6-lan-devices.current`.
- Check directory (one pulled system certificate used to test `cert-name.mjs`): removed (file and directory). `/tmp/.p6df_before_marker` (first `df` snapshot) removed.
- The emulator ran `-read-only` with `-no-snapshot-save`: nothing was written to the AVD. `/sdcard/Download/ca.crt` and `/data/local/tmp/` lived in the emulator session only.
- The `adb` server was started by this run (`daemon started successfully`); it was not stopped.

## Not verified

- iPhone or any physical device (step B).
- Browsers other than Chrome 124 on the emulator (Firefox, Samsung Internet, Safari, WebView inside apps).
- Why Chrome 124 ignores the system trust list in route (a).
- Other emulator images (`google_apis_playstore`), other API levels, and whether the user trust list was empty before the fresh boot (no root shell after the boot, so the list was not read).
- Behavior after the Mac's LAN IP changes (the leaf is generated with the IP at `run.sh up`; whether a changed IP reissues the leaf was not tested).
- Timing, load, and concurrency.

## Scope checks

- S1: word-boundary, case-insensitive grep for the forbidden terms of the spec over `tools/spikes/p6-lan-devices/` and this doc: no match after the final edit.
- S3: the binary's own `--generate-certs` produced the CA and leaf; no new certificate tool.
- S6: step A covered (PASS); step B prepared only.
- S7: step A shows the Android path trusts the private CA through the user trust list. The phone check is still open (step B).
- S8: no change to `tools/spikes/package.json`, `tools/spikes/tsconfig.json` or `pnpm-lock.yaml`; no commit; no `pnpm run test:e2e` and no nx build; no `security` command; the owner's keychain was not touched (the `trustCommandMacos` line from `--generate-certs` was not run). No code comments in the probe files.
