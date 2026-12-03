# CI guide for implementers

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

This repository ships no pipeline: there is no `.github/` directory on purpose. Each project that copies from it chooses its CI system and gates. This page lists what a pipeline can call, what each command needs, and what was never run in CI. Every command below was run by hand on macOS arm64; none was run in a CI service: not verified.

## Commands a pipeline can call

| Gate | Command | Needs | Notes |
|---|---|---|---|
| Install | `pnpm install --frozen-lockfile` | pnpm 12.23.0 (`packageManager` in `package.json`), Node | `strictDepBuilds` fails the install on an unlisted build script |
| Typecheck | `pnpm run test:types` (`nx run-many -t test:types`) | Bun; Rust toolchain for `desktop:test:types` (`cargo check`) | exit 0 on 2026-11-30 after the review fixes (7 projects) |
| Typecheck, no desktop | `pnpm nx run-many -t test:types --exclude=desktop` | Bun, no Rust, no gateway build | exit 0 on 2026-11-30 (6 projects); this is the pre-push command, see below |
| Static | `pnpm run test:static` (`nx run-many -t test:static`) | `bun`, `git`, and `pnpm dlx rimraf@6.1.4` (network on first use) for the migrations drift gate | oxlint on `api-gateway`, `config` and `tls`, plus the migrations drift gate; exit 0 on 2026-11-30 after the review fixes (3 projects); `pnpm nx run migrations:test:static` exit 0 on 2026-11-30 |
| Migration drift | `pnpm nx run migrations:generate:check` (also inside `pnpm run test:static`) | `bun`, `git`, `pnpm dlx rimraf@6.1.4` | regenerates into a scratch directory and fails on any difference from the committed generated files; to fix, run `pnpm nx run migrations:generate` and commit the result |
| Format | not a gate | none | `api-gateway:format` runs `prettier --write` and rewrites files; the current sources are not Prettier-formatted (running it changed 25 files), so no check gate exists: not built |
| E2E, SQLite and desktop | `pnpm run test:e2e` | Bun; builds the binary first; desktop also needs Rust and a window server | SQLite: 96 tests, exit 0 on 2026-11-30 after the handshake commit `2b96c7b` (`96 pass`, measured with `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`; before that, 91 after `e421e7f`); the compiled binary is platform specific. Desktop: 10 tests, exit 0 on 2026-11-30 after `e421e7f` (`pnpm nx run desktop-e2e:test:e2e --skip-nx-cache`, real window). The root `pnpm run test:e2e` was not re-run after `e421e7f`. A headless runner without a window server: not verified |
| E2E, PostgreSQL | `pnpm run test:e2e:pg` | Docker and the `pgvector/pgvector:pg17` image | 9 tests; fails loudly without Docker; `LAN_E2E_SKIP_PG=1` is the only skip. Run 2026-11-30 after the review fixes (commits adc9557, 249bde7, f453608): exit 0, 9 pass, 0 fail, 72 expect() calls (Docker 29.9.3, image pulled again after a Docker Desktop factory reset). Not re-run after `e421e7f` (the lifecycle change). After `2b96c7b`: 9 of 9 on 2026-11-30, as recorded in the task brief (not re-run in the documentation pass) |
| Cleanup | `pnpm run cleanup` | `pnpm dlx rimraf@6.1.4` | removes build output; exit 0 on 2026-11-30 |
| Security audit | `pnpm run securityCheck` | network access to the npm registry and to the RustSec advisory database (GitHub); Rust toolchain; `cargo-deny` 0.19.4 on the PATH (`cargo deny --version`) | `pnpm audit --audit-level high`, then the desktop echo `scripts/security.sh`: exact-pin check of `src-tauri/Cargo.toml`, `cargo deny --locked check advisories` with `src-tauri/deny.toml`. Exit 0 on 2026-11-30 for both (`pnpm run securityCheck`). Not wired into any pipeline. Not verified: `cargo deny` licenses, bans and sources; Rust minimum release age |

## Decisions left to the implementer

- Runner OS. Everything measured is macOS arm64. A Linux or Windows runner is a new finding to verify, not a given ([roadmap](roadmap.md)).
- Which gates block a merge. The cheap gates (install, `test:static`, `test:types`) need no Docker or window server; `test:types` needs Rust for the desktop project, and the no-desktop form above needs neither Rust nor the gateway build. Script taxonomy and hook split: [quality-gates.md](quality-gates.md).
- Caching. Nx runs with the local cache only; this repository uses no Nx Cloud ([engineering rules](engineering-rules.md)). The E2E commands above pass `--skip-nx-cache` because a cache hit would skip the run.
- Supply chain. Pin third-party actions or plugins by commit SHA, give the pipeline read-only repository permissions, and keep credentials out of pull request runs. Rust crates: `securityCheck` runs `cargo deny` advisories and the exact-pin check; a new advisory fails it. The gate needs network and `cargo-deny` installed on the runner, which this template does not provide: not verified in any CI service.
- Pre-push hook. The hook runs the Typecheck no-desktop row above, not `test:types` for every project. A pipeline should run the full `pnpm run test:types` (it covers desktop) or `pnpm run test:doctor`.
- Releases, installers and signing. Out of scope here ([product-scope.md](product-scope.md)).

## Example, not active

A minimal GitHub Actions job for the cheap gates. It is documentation: it lives in this page, not in `.github/`, and it was never run.

```yaml
name: check
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: macos-latest   # the only platform measured
    steps:
      - uses: actions/checkout@<pin a full commit sha>
      - uses: pnpm/action-setup@<pin a full commit sha>
      - uses: actions/setup-node@<pin a full commit sha>
      - uses: oven-sh/setup-bun@<pin a full commit sha>
      - run: pnpm install --frozen-lockfile
      - run: pnpm run test:types
      - run: pnpm run test:static
```
