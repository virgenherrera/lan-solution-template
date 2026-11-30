# Roadmap

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

Features that [FINDINGS.md](../FINDINGS.md) describes and the current tree does not have. No dates, no estimates. "Spike" is the throwaway gate that de-risked the item; a spike result is not product code.

| Item | FINDINGS section | Status | Spike |
|---|---|---|---|
| `trust-ca` command (the gateway only prints the macOS trust command and the desktop tray item runs `security add-trusted-cert` itself, not verified; Windows and Linux steps do not exist) | 2.7 | not built | `tools/spikes/g4-pg-crypto` |
| Desktop GUI checks: tray items, close to tray, navigation filter, splash, Trust CA keychain action, autostart toggle | 2.8 | not verified: needs GUI automation (no UI driver in the repo; the upstream WebDriver feature is not built) | none |
| Installers (macOS `.pkg`, trust package) | 2.8 | not built | none |
| Platforms other than macOS arm64 | 7 | not built | none |
| First-run admin bootstrap (ADR-010 in the old design) | 7 | not built | none |
| `tools-cli` commands: `db-parity`, `verify-platform`, `stage-sidecar`, `pack-migrations`, smoke checks | 4 | not built | none |
| Aggregate degraded and error states of the supervised services | 2.2 | not built | none |
| `sqlite-vector` extension | 2.5 | rejected by ADR-001 decision 2 (exact TypeScript scan instead) | `tools/spikes/g1-sqlite-vector` |
