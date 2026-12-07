# Roadmap

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

What the pre-reset design had or specified that the current tree does not have, plus checks that were never run. No dates, no estimates. "Spike" is the throwaway gate that de-risked the item; a spike result is not product code. The old tree is the git tag `archive/pre-bun-reset`.

| Item | Status | Spike |
|---|---|---|
| OS-trust command (the gateway printed a macOS trust command and the desktop tray item ran the OS trust tool itself, never verified) | dropped by [ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md), decision 4; the tray item and its CLI check were removed in T19 | `docs/evidence/g4-pg-crypto.md` (spike code removed in M1) |
| Desktop GUI automation: tray, close to tray, navigation filter in a real window, splash, autostart | deferred to its own feature by decision (human, 2026-11-30); not verified: blocker: no UI driver in the repo (the upstream WebDriver feature is not built) | none |
| Installers (macOS `.pkg`, trust package), code signing | not built; delivery work outside this proof of concept, see [product-scope.md](product-scope.md) | none |
| CI and release pipeline | not built by design: this repository documents the gates in [ci-guide.md](ci-guide.md) and each implementer writes the pipeline | none |
| Platforms other than macOS arm64 (Windows, Linux, real x64) | not built | none |
| PWA on real phones: Add to Home Screen, behavior after an IP change | parked by [ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md), decision 3: blocked by browser trust in the server certificate, not by missing infrastructure. The PWA code stays in the tree | `docs/evidence/p4-sw-remotes.md`, `docs/evidence/p6-lan-devices.md` |
| Plain http on the LAN as the default transport, one origin for the app, the API and `/plugins/`; desktop window and browsers load from it | gateway side built in T18 (http boot test); desktop window on http and a physical Android phone (Galaxy A35, Chrome 134) reaching the gateway-style origin over the LAN verified by probe K1 (`docs/evidence/k1-http-lan.md`); the desktop window against the real gateway, iPhone and other desktops not verified | none |
| Optional https from a configured key and certificate file (the gateway never creates them; configured and missing exits 70 before listening); removal of the generated CA, its renewal and the http redirect server | built in T18; tests: with tls files the gateway serves https on net.port; a configured tls file missing exits 70 ([overview.md](architecture/overview.md), Transport) | none |
| Encryption on the LAN before authentication or real data exist | not decided ([ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md), decision 7). A client that pins one server key is feasible in plain Rust | `docs/evidence/i1-pinned-https.md` |
| Device pairing by QR with a per-device revocable token (ADR-007 decision 3) | not built in the gateway; spike Q1 passes 17 of 17 rows plus real camera scans on a physical Android phone and an iPhone, in-memory, over http | `docs/evidence/q1-qr-pairing.md`, `docs/evidence/p3-surface-manifest.md` |
| LAN discovery of servers by DNS-SD (desktop client lists servers) | spike D1: Bun advertiser and Rust browser interoperate on one Mac; no second host, no phone | `docs/evidence/d1-discovery.md` |
| MCP tools exposed by the NestJS gateway | spikes M1 (`@rekog/mcp-nest`, community) and M2 (`@nestjs/mcp`, official, Nest 12): client lists and calls a tool behind a token under Bun, and the compiled binaries answer; both need extra externals | `docs/evidence/m1-mcp-nest.md` |
| Sidecar as a core runtime for several first-party children, with a stub extension host as the second child | built, stub only: registry of two children, per-child restart budget, ping/pong ([ADR-006](architecture/adr/ADR-006-http-same-origin-on-the-lan.md), decision 6; `docs/architecture/overview.md`, Supervisor) | `docs/evidence/p5-child-process.md` |
| Monolithic sidecar as supervisor, optional load balancer and launcher of all services in server mode, with on-demand restart | direction accepted 2026-12-07 ([ADR-008](architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md)); supervisor and two children built; server mode switch, TCP-proxy balancing and `ctl restart` not built | `docs/evidence/r2-load-balance-keepalive.md`, `docs/evidence/r2-ctl-restart.md` |
| UI without zone.js, driven by signals | built: `provideZonelessChangeDetection()`, no polyfills, no zone.js dependency; render and interaction performance not verified | none |
| Cold-start benchmark of the compiled binary | not measured. Method to follow: time from `spawn` to `/api/health` answering 200, at least 30 starts per variant on one machine, report median, p95 and spread, with peak RSS and binary size as separate metrics | none |
| Lockstep versioning of `package.json`, `Cargo.toml` and `tauri.conf.json` by branch prefix | not built | none |
| `pnpm audit` gate in a pipeline | not built: `pnpm run securityCheck` exists (exit 0 on 2026-11-30) but no pipeline calls it | none |
| Rust crate checks beyond advisories: `cargo deny` licenses, bans and sources | not built; not verified. Advisories and exact pins are checked by `securityCheck` (`scripts/security.sh`) | none |
| Rust minimum release age (no Cargo equivalent of pnpm's `minimumReleaseAge`) | not verified: no minimum release age for Rust crates; `Cargo.lock` is the pin | none |
| Desktop typecheck in the pre-push hook | not built by design: pre-push runs `nx run-many -t test:types --exclude=desktop`; `pnpm run test:types` covers desktop | none |
| First-run admin bootstrap, authentication and roles | not built, never built in the old tree ([product-scope.md](product-scope.md)) | none |
| `tools-cli` commands: `db-parity`, `verify-platform`, `stage-sidecar`, `pack-migrations`, smoke checks | not built | none |
| Aggregate degraded and error states of the supervised services | not built | none |
| PostgreSQL engine and `pgvector` search | removed from the tree on 2026-12-03 ([ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md) decision 2, [ADR-005](architecture/adr/ADR-005-migrations-as-code.md)): the reference targets small LAN devices where a single-file embedded database is the engine (owner's decision; overhead of a database server: not measured); running a database server is out of scope. Past results stay as evidence, readable at commit `436bd44` | `docs/evidence/g4-pg-crypto.md`, `git show 436bd44:tests/api-gateway/src-pg/gateway-pg.e2e.test.ts` |
| `sqlite-vector` extension | rejected by ADR-001 decision 2 (exact TypeScript scan instead) | `docs/evidence/g1-sqlite-vector.md` (spike code removed in M1) |
