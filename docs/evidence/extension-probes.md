# Extension probes: results and decisions

Summary of probes P1 to P7 run on 2026-12-01 and 2026-12-02 on macOS arm64 (Apple M1 Pro), with Docker for linux/arm64 and linux/amd64 (emulated). Each row links to the evidence file that holds the commands, exit codes and hashes. Anything not measured is written "not verified". P6 ran on the Android emulator and partly on a real iPhone.

## Results

| Probe | Question | Result | Evidence |
|---|---|---|---|
| P1 | Does the compiled gateway serve a runtime directory over https that a browser imports, still after a restart? | PASS (Chromium pinned to the leaf key, not CA trust) | [p1-federation-https.md](p1-federation-https.md) |
| P2 | Does the desktop webview import the remote and register a service worker on the https origin? | PASS after the owner trusted the CA through the tray item; without trust the window stays on the splash with no error | [p2-tauri-webview.md](p2-tauri-webview.md) |
| P3 | Can the server resolve a per-surface manifest from a signed pairing token? | PASS 53 of 53 checks; authorization is a model only | [p3-surface-manifest.md](p3-surface-manifest.md) |
| P4 | Does Angular's service worker cache runtime remotes and pick up a new versioned URL? | PASS in Chromium with a `/plugins/**` data group | [p4-sw-remotes.md](p4-sw-remotes.md) |
| P5 | Can one compiled executable run extension backends as child processes? | PASS with an external `node`; as its own runtime only with the undocumented `BUN_BE_BUN=1` | [p5-child-process.md](p5-child-process.md) |
| P6 | Does a phone-class browser on the LAN open the gateway over https with a private CA, import a remote and register a service worker? | PASS on the Android 15 emulator (Chrome 124) with the CA installed in the user trust list through Settings; the system-store route failed. iPhone: reached the server, shows the untrusted-certificate warning, and the page stays blank after Visit Website; the profile install flow was not completed | [p6-lan-devices.md](p6-lan-devices.md) |
| P7 | Do the TypeScript scan and sqlite-vector return identical results and ship as one binary? | PASS on macOS arm64, linux arm64, linux amd64 (emulated) | [p7-vectors.md](p7-vectors.md) |
| P7 timing | How fast and how large, on small hardware profiles? | measured, see below | [p7-vectors-timing.md](p7-vectors-timing.md) |

## Vector search decision

Rule fixed before the run: the default moves from the TypeScript scan to sqlite-vector only if the scan p95 exceeds 200 ms at 50,000 x 384 on the reference profile (linux/arm64, 2 CPU, 1 GB), the extension returns identical top-k on the three targets, and size and cold start stay in budget.

Measured p95 at 50,000 x 384 on the reference profile: TypeScript scan reading from SQLite 185.2 ms, sqlite-vector 52.1 ms. The first condition is not met, so the default stays the TypeScript scan. The margin is 7 percent and the runs are flagged NOISY in the evidence file; the second profile (4 CPU, 4 GB) gave 197.8 ms.

Facts that bear on a later change:

- A defect found by the calibration: `norm()` used `for (const x of v)`. The indexed loop made the same scan about 1.7 to 2.0 times faster in the harness (commit `811e096`). The pre-fix scan measured 308 ms at 50,000 x 384 on the reference profile.
- sqlite-vector at 100,000 x 384 on the reference profile: 104.3 ms p95 and 48 MB peak RSS; the scan measured 372 ms.
- sqlite-vector loads without a custom SQLite on linux. On macOS it needs the shipped `libsqlite3` and cold start was 316 ms against 53 ms without the extension. The embedded libraries add about 2 MB to the macOS binary and about 131 KB to the linux-arm64 binary.
- int8 scan: mean recall@10 0.967 to 0.979 against float32; up to 1.49 times faster than the float32 scan (100,000 x 384, reference profile), so it is not adopted under the rule (needs at least 1.5 times).
- Not verified: Windows, real Raspberry Pi hardware, swap behaviour in the Docker profiles, the cause of the macOS cold-start gap.

## Limits that apply to every probe

- Browser TLS used a leaf-key pin in P1 and P4; only P2 exercised a trusted CA, on one macOS version.
- Linux and Windows desktop webviews, a trusted private CA on a real iPhone, and the real gateway CSP in the webview are not verified. A manually installed private CA cannot be made tap-free on iOS (research, not measured here).
- The P3 token model has no device proof, TLS, revocation or persistence.
