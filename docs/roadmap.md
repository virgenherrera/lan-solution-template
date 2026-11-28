# Roadmap

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

Features that [FINDINGS.md](../FINDINGS.md) describes and the current tree does not have. No dates, no estimates. "Spike" is the throwaway gate that de-risked the item; a spike result is not product code.

| Item | FINDINGS section | Status | Spike |
|---|---|---|---|
| HTTPS listener, plain HTTP 308 redirect to HTTPS | 2.6 | not built | `tools/spikes/g4-pg-crypto` (G4.2: Nest HTTPS under Bun) |
| TLS: private CA, leaf certificate, `--generate-certs`, `trust-ca` | 2.7 | not built | `tools/spikes/g4-pg-crypto` (G4.1: `node:crypto` CA and leaf) |
| Database adapters (SQLite default, PostgreSQL) behind one port | 2.5 | not built | `tools/spikes/g4-pg-crypto` (G4.3: `pg` against pgvector) |
| Migrations and live schema gate | 2.5 | not built | none |
| Vector search per ADR-001: exact TypeScript cosine on SQLite, `pgvector` on PostgreSQL | 2.5 | not built | `tools/spikes/g5-ts-cosine`; `tools/spikes/g1-sqlite-vector` (route rejected by ADR-001) |
| Supervisor and self-spawn (`--service <id>`, IPC, restart policy, process groups) | 2.1, 2.2 | not built | `tools/spikes/g3-spawn-ipc` |
| Sidecar protocol (status JSON on stdout, shutdown on stdin) | 2.3 | not built | `tools/spikes/g3-spawn-ipc` (G3.4) |
| Tauri desktop shell | 2.8 | not built | none |
| Installers (macOS `.pkg`, trust package) | 2.8 | not built | none |
| PWA: service worker, ngsw rules | 2.6 | not built | none |
| Config blocks `db` and `tls` (only `net` exists) | 2.4 | not built | none |
| Directories `data`, `logs`, `certs` under the base dir and their permissions | 2.4 | not built | none |
| Platforms other than macOS arm64 | 7 | not built | none |
