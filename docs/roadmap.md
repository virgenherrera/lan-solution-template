# Roadmap

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

What the pre-reset design had or specified that the current tree does not have, plus checks that were never run. No dates, no estimates. "Spike" is the throwaway gate that de-risked the item; a spike result is not product code. The old tree is the git tag `archive/pre-bun-reset`.

| Item | Status | Spike |
|---|---|---|
| `trust-ca` command (the gateway only prints the macOS trust command and the desktop tray item runs `security add-trusted-cert` itself, not verified; Windows and Linux steps do not exist) | dropped by [ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md), decision 2; the tray item and `--check-ca` are still in the tree | `docs/evidence/g4-pg-crypto.md` (spike code removed in M1) |
| Desktop GUI automation: tray, close to tray, navigation filter in a real window, splash, Trust CA keychain action and its `-p ssl` effect, autostart | deferred to its own feature by decision (human, 2026-11-30); not verified: blocker: no UI driver in the repo (the upstream WebDriver feature is not built) | none |
| Installers (macOS `.pkg`, trust package), code signing | not built; delivery work outside this proof of concept, see [product-scope.md](product-scope.md) | none |
| CI and release pipeline | not built by design: the template documents the gates in [ci-guide.md](ci-guide.md) and each implementer writes the pipeline | none |
| Platforms other than macOS arm64 (Windows, Linux, real x64) | not built | none |
| PWA on real phones: Add to Home Screen, behavior after an IP change | not viable in this iteration by [ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md): blocked by browser trust in the server certificate, not by missing infrastructure. The PWA code is still in the tree; its removal is not built | `docs/evidence/p4-sw-remotes.md`, `docs/evidence/p6-lan-devices.md` |
| Native clients (Tauri with the Angular app in the bundle) that pin the server key received at pairing; requests through the Rust side | not built; not verified (probes I1 to I4 in [ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md)) | none |
| Gateway that consumes credentials and never creates them, with one provisioning command that creates them only when absent | not built ([ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md), decision 5) | none |
| Sidecar as a core runtime for several first-party children, with a stub extension host as the second child | not built ([ADR-006](architecture/adr/ADR-006-native-clients-no-browser-delivery.md), decision 6) | `docs/evidence/p5-child-process.md` |
| Device pairing (server address, key fingerprint, one-time token) | not built | none |
| Cold-start benchmark of the compiled binary | not measured. Method to follow: time from `spawn` to `/api/health` answering 200, at least 30 starts per variant on one machine, report median, p95 and spread, with peak RSS and binary size as separate metrics | none |
| Lockstep versioning of `package.json`, `Cargo.toml` and `tauri.conf.json` by branch prefix | not built | none |
| `pnpm audit` gate in a pipeline | not built: `pnpm run securityCheck` exists (exit 0 on 2026-11-30) but no pipeline calls it | none |
| Rust crate checks beyond advisories: `cargo deny` licenses, bans and sources | not built; not verified. Advisories and exact pins are checked by `securityCheck` (`scripts/security.sh`) | none |
| Rust minimum release age (no Cargo equivalent of pnpm's `minimumReleaseAge`) | not verified: no minimum release age for Rust crates; `Cargo.lock` is the pin | none |
| `nameConstraints` on the private CA (the CA is never replaced while the SAN set follows `tls.extraNames`) | not built, a known limit ([overview.md](architecture/overview.md), TLS section) | none |
| Desktop typecheck in the pre-push hook | not built by design: pre-push runs `nx run-many -t test:types --exclude=desktop`; `pnpm run test:types` covers desktop | none |
| First-run admin bootstrap, authentication and roles | not built, never built in the old tree ([product-scope.md](product-scope.md)) | none |
| `tools-cli` commands: `db-parity`, `verify-platform`, `stage-sidecar`, `pack-migrations`, smoke checks | not built | none |
| Aggregate degraded and error states of the supervised services | not built | none |
| `sqlite-vector` extension | rejected by ADR-001 decision 2 (exact TypeScript scan instead) | `docs/evidence/g1-sqlite-vector.md` (spike code removed in M1) |
