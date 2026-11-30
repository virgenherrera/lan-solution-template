# ADR-002: Desktop CSP, sidecar slot and host contract

- Status: accepted (macOS arm64 only; nothing else was run)
- Date: 2026-11-30
- Relates to: ADR-001 (Bun `build --compile` gateway binary, used as the sidecar)

## Decision

1. Shell: Tauri 2.12.7 in Rust, project `apps/desktop`. The page gets no IPC: `src-tauri/capabilities/default.json` grants `main` an empty permission set, and no command is exposed to JavaScript.
2. CSP is explicit, never `null`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://127.0.0.1:3443; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. It applies only to the Tauri-served splash. Gateway pages carry the gateway's own headers. `3443` is the example `httpsPort`: another port needs an edit of `tauri.conf.json` and a rebuild.
3. Sidecar naming: at build time the gateway binary is copied to `src-tauri/binaries/api-gateway-<host triple>` (Tauri `externalBin` rule, `scripts/desktop.sh sidecar`). At run time the host spawns `api-gateway` from its own directory with no arguments, which is the supervisor role of ADR-001 and the sidecar protocol in `docs/architecture/overview.md`.
4. Navigation filter: the `tauri:` scheme (splash) and `https://127.0.0.1:<httpsPort>` are the only loadable origins. The host never creates a second window.
5. Symlinks: the host refuses to start when any component of `current_exe` is a symlink, and refuses a sidecar path that is a symlink (FINDINGS 2.8).
6. Trust CA (tray): `ca_check.rs` refuses a symlink, a file over 64 KiB, a file containing a private key block, and a certificate without `basicConstraints CA=true`. The validated bytes are staged in a 0600 file and trusted with `security add-trusted-cert -r trustRoot`. `ca.key` is never opened.
7. Busy port: both ports are pre-bound before any spawn. A busy port makes the host print `host: port busy: <port>` and exit 70 with no window and no sidecar. The D2 text asked for an error state in the UI; an exit code was chosen so the E2E can observe the refusal. The UI error state is not built.
8. Autostart: `tauri-plugin-autostart` (LaunchAgent) is registered and never enabled by the host.
9. Restarts: the host never restarts the sidecar. When its stdout closes it logs and stops watching; the supervisor owns restarts.

## Evidence

- Reproduced: `pnpm nx run desktop-e2e:e2e --skip-nx-cache`, 7 pass, 0 fail (macOS arm64, real window server present). Covers: sidecar start and HTTPS `/api/health` 200 with the generated CA; SIGTERM exit 0 with the sidecar gone; busy HTTPS port exit 70 with no sidecar; `--check-ca` refusals (symlink, oversized, private key block, non-CA) and acceptance with the same SHA-256 that `--generate-certs` prints.
- Code only, not run by a test: the symlink refusal for `current_exe`, the Quit and SIGINT/SIGHUP paths, the sidecar-closed path, the grace-expiry kill of descendants.
- Not verified: needs GUI automation. Tray items, close-to-tray, navigation filter on a real navigation, new-window denial, splash rendering, the keychain prompt of Trust CA, the autostart toggle, the CSP effect on the splash.

## Consequences

- Desktop builds need a Rust toolchain (`cargo` 1.94.1 measured). The Cargo target lives in `$TMPDIR/lan-desktop-target`; a debug build measured 1.5 GB there.
- The CSP port is a constant, not derived from config.
- Ports are released before the spawn, so another process can take one in that gap; the gateway then fails and the supervisor reports a child failure.
- Only macOS arm64 was built or run. Installers (`.pkg`) are not built.
