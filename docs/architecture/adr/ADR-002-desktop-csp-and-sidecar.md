# ADR-002: Desktop CSP, sidecar slot and host contract

- Status: accepted (macOS arm64 only; nothing else was run)
- Date: 2026-11-30
- Relates to: ADR-001 (Bun `build --compile` gateway binary, used as the sidecar)

## Decision

1. Shell: Tauri 2.12.7 in Rust, project `apps/desktop`. The page gets no IPC: `src-tauri/capabilities/default.json` grants `main` an empty permission set, and no command is exposed to JavaScript.
2. CSP is explicit, never `null`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://127.0.0.1:3443; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. It applies only to the Tauri-served splash. Gateway pages carry the gateway's own headers. The port `3443` in `connect-src` is the example `net.httpsPort` from `apps/api-gateway/config.example.json`. The CSP port must follow `net.httpsPort`: it is a constant in `tauri.conf.json`, not read from config. With another `httpsPort`, edit `tauri.conf.json` and rebuild the host. No code change was made for this note (review finding B16).
3. Sidecar naming: at build time the gateway binary is copied to `src-tauri/binaries/api-gateway-<host triple>` (Tauri `externalBin` rule, `scripts/desktop.sh sidecar`). At run time the host spawns `api-gateway` from its own directory with no arguments, which is the supervisor role of ADR-001 and the sidecar protocol in `docs/architecture/overview.md`.
4. Navigation filter: the `tauri:` scheme (splash) and `https://<gateway host>:<httpsPort>` are the only loadable origins. The gateway host and the port come from the config at run time: `net.bind` `0.0.0.0` becomes `127.0.0.1`, `::` becomes `[::1]`, any other IP literal is used as is (review finding B03; `sidecar.rs`). The CSP in decision 2 does not follow this derivation. The host never creates a second window.
5. Symlinks: the host refuses to start when any component of `current_exe` is a symlink, and refuses a sidecar path that is a symlink.
6. Trust CA (tray): `ca_check.rs` refuses a symlink, a file over 64 KiB, a file containing a private key block, a file that is not exactly one PEM certificate block (trailing data included), and a certificate without `basicConstraints CA=true`. It opens the file with `O_NOFOLLOW`, and the bytes handed to the trust step are re-encoded from the validated DER, never the raw file. The bytes are staged in a 0600 file and trusted by `/usr/bin/security add-trusted-cert -r trustRoot -p ssl` (absolute path, the trust scope is TLS server certificates) on a worker thread. `ca.key` is never opened. The effect of `-p ssl` in the keychain: not verified (needs GUI automation and a keychain prompt).
7. Busy port: both ports are pre-bound before any spawn. A busy port makes the host print `host: port busy: <port>` and exit 70 with no window and no sidecar. The D2 text asked for an error state in the UI; an exit code was chosen so the E2E can observe the refusal. The UI error state is not built.
8. Autostart: `tauri-plugin-autostart` (LaunchAgent) is registered and never enabled by the host.
9. Restarts: the host never restarts the sidecar. When its stdout closes it logs and stops watching; the supervisor owns restarts.
10. Stop: the host waits `supervisor.stopGraceMs` + 2 s, both read from the config it already parses (review findings B04 and B05). The final kill is sent only to pids that are still alive and still match the snapshot by pid and start time (`ps -axo pid=,ppid=,lstart=` from `/bin/ps`). Only the SIGTERM path is covered by a test; the grace-expiry kill is code only.

## Evidence

- Test file: `tests/desktop/src/desktop.e2e.test.ts`, 10 tests (7 for `--check-ca`, 3 for the host lifecycle). Run: `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (macOS arm64, real window server; the suite refuses to start while a `lan-desktop` process runs, review finding B10). Covers: sidecar start and HTTPS `/api/health` 200 with the generated CA; SIGTERM exit 0 with the sidecar gone; a 0.0.0.0 bind answered on 127.0.0.1; busy HTTPS port exit 70 with no sidecar; `--check-ca` refusals (symlink, oversized, private key block, non-CA, a valid CA followed by a second PEM block, a valid CA followed by garbage) and acceptance with the same SHA-256 that `--generate-certs` prints.
- Last run of this suite: see the result line in [e2e-strategy.md](../../testing/e2e-strategy.md).
- Code only, not run by a test: the symlink refusal for `current_exe`, the Quit and SIGINT/SIGHUP paths, the sidecar-closed path, the grace-expiry kill of descendants.
- Not verified: needs GUI automation. Tray items, close-to-tray, navigation filter on a real navigation, new-window denial, splash rendering, the keychain prompt of Trust CA, the autostart toggle, the CSP effect on the splash.

## Consequences

- Desktop builds need a Rust toolchain (`cargo` 1.94.1 measured). The Cargo target lives in `$TMPDIR/lan-desktop-target`; a debug build measured 1.5 GB there.
- The CSP port is a constant, not derived from config (see decision 2).
- Known limit: the CSP hard-codes `https://127.0.0.1:3443`; with another `httpsPort` the splash CSP is wrong until `tauri.conf.json` is edited and the host rebuilt.
- Ports are released before the spawn, so another process can take one in that gap; the gateway then fails and the supervisor reports a child failure.
- Only macOS arm64 was built or run. Installers (`.pkg`) are not built.
