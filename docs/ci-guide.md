# CI guide for implementers

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

This template ships no pipeline: there is no `.github/` directory on purpose. Each project that uses it chooses its CI system and gates. This page lists what a pipeline can call, what each command needs, and what was never run in CI. Every command below was run by hand on macOS arm64; none was run in a CI service: not verified.

## Commands a pipeline can call

| Gate | Command | Needs | Notes |
|---|---|---|---|
| Install | `pnpm install --frozen-lockfile` | pnpm 12.23.0 (`packageManager` in `package.json`), Node | `strictDepBuilds` fails the install on an unlisted build script |
| Typecheck | `pnpm run test:types` (`nx run-many -t test:types`) | Bun; Rust toolchain for `desktop:test:types` (`cargo check`) | exit 0 on 2026-11-30 (7 projects) |
| Static | `pnpm run test:static` (`nx run-many -t test:static`) | nothing extra | oxlint, defined on `api-gateway` only; exit 0 on 2026-11-30 |
| Format | not a gate | none | `api-gateway:format` runs `prettier --write` and rewrites files; the current sources are not Prettier-formatted (running it changed 25 files), so no check gate exists: not built |
| E2E, SQLite and desktop | `pnpm run test:e2e` | Bun; builds the binary first; desktop also needs Rust and a window server | SQLite: 48 tests, exit 0 on 2026-11-30; the compiled binary is platform specific. Desktop: exit 0 on 2026-11-30 (7 tests, real window); a headless runner without a window server: not verified |
| E2E, PostgreSQL | `pnpm run test:e2e:pg` | Docker and the `pgvector/pgvector:pg17` image | 9 tests; fails loudly without Docker; `LAN_E2E_SKIP_PG=1` is the only skip |
| Cleanup | `pnpm run cleanup` | `pnpm dlx rimraf@6.1.4` | removes build output; exit 0 on 2026-11-30 |
| Security audit | `pnpm run securityCheck` | network access to the npm registry | `pnpm audit --audit-level high`; exit 0 on 2026-11-30 ("No known vulnerabilities found"); not wired into any pipeline |

## Decisions left to the implementer

- Runner OS. Everything measured is macOS arm64. A Linux or Windows runner is a new finding to verify, not a given ([roadmap](roadmap.md)).
- Which gates block a merge. The cheap gates (install, `test:types`, `test:static`) need no Docker or window server. Script taxonomy and hook split: [quality-gates.md](quality-gates.md).
- Caching. Nx runs with the local cache only; the template uses no Nx Cloud ([engineering rules](engineering-rules.md)). The E2E commands above pass `--skip-nx-cache` because a cache hit would skip the run.
- Supply chain. Pin third-party actions or plugins by commit SHA, give the pipeline read-only repository permissions, and keep credentials out of pull request runs.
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
