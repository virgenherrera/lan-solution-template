# CI guide for implementers

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

This template ships no pipeline: there is no `.github/` directory on purpose. Each project that uses it chooses its CI system and gates. This page lists what a pipeline can call, what each command needs, and what was never run in CI. Every command below was run by hand on macOS arm64; none was run in a CI service: not verified.

## Commands a pipeline can call

| Gate | Command | Needs | Notes |
|---|---|---|---|
| Install | `pnpm install --frozen-lockfile` | pnpm 12.23.0 (`packageManager` in `package.json`), Node | `strictDepBuilds` fails the install on an unlisted build script |
| Typecheck | `pnpm nx run-many -t typecheck --skip-nx-cache` | Bun; Rust toolchain for `desktop:typecheck` (`cargo check`) | `desktop:typecheck` took about 37 s on the last run |
| Lint | `pnpm nx run api-gateway:lint` | nothing extra | defined on `api-gateway` only; exit 0 on the last run |
| Format | not a gate | none | `api-gateway:format` runs `prettier --write` and rewrites files; the current sources are not Prettier-formatted (running it changed 25 files), so no check gate exists: not built |
| E2E, SQLite | `pnpm nx run api-gateway-e2e:e2e --skip-nx-cache` | Bun; compiles the binary first | 48 tests; the compiled binary is platform specific |
| E2E, PostgreSQL | `pnpm nx run api-gateway-e2e:e2e-pg --skip-nx-cache` | Docker and the `pgvector/pgvector:pg17` image | 9 tests; fails loudly without Docker; `LAN_E2E_SKIP_PG=1` is the only skip |
| E2E, desktop | `pnpm nx run desktop-e2e:e2e --skip-nx-cache` | Rust toolchain, a window server | 7 tests; a headless runner without a window server: not verified |

## Decisions left to the implementer

- Runner OS. Everything measured is macOS arm64. A Linux or Windows runner is a new finding to verify, not a given ([roadmap](roadmap.md)).
- Which gates block a merge. The cheap gates (install, typecheck, lint) need no Docker or window server.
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
      - run: pnpm nx run-many -t typecheck lint --skip-nx-cache
```
