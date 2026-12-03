# LAN solution: reference implementation and decision record

This repository is a reference of what can and cannot be done for a LAN-first solution with Bun, Nest, Nx, Angular, Tauri, SQLite or PostgreSQL, mDNS and MCP. It is not a template. For each capability it records "yes", "no" or "not verified", the device and OS where it was measured, the command that reproduces it, and the evidence file and code that prove it. Start with [docs/reference/README.md](docs/reference/README.md); every other doc is indexed in [docs/README.md](docs/README.md).

What runs here: Nest on Bun plus an Angular app, compiled into one binary. Decision and rules: `docs/architecture/adr/ADR-001-bun-compile-runtime.md`.

## Toolchain

Each tool has one job:

- **Bun** is the runtime and the single-binary compiler: it runs the gateway (`bun --watch`) and builds it with `bun build --compile`. It is also the test runner of the E2E suites ([ADR-001](docs/architecture/adr/ADR-001-bun-compile-runtime.md)).
- **Nx** runs the targets across the projects, with no build step needed to run the project.
- **pnpm** installs and links the workspace and runs the Nx CLI (`pnpm nx ...`, `pnpm dlx ...`). It stays the package manager by the rule in [AGENTS.md](AGENTS.md); the supply-chain settings (exact pins, catalogs, `minimumReleaseAge`, `strictDepBuilds`) live in `pnpm-workspace.yaml`. Why the split works and why `bun install` is not used: [ADR-003](docs/architecture/adr/ADR-003-toolchain-split.md).

Layout: `apps/` the products (api-gateway, web, desktop), `libs/` reusable commons (config, tls), `tests/` the E2E suites, `tools/migrations` the schema per engine as TypeScript (the SQL is generated from it; see [ADR-005](docs/architecture/adr/ADR-005-migrations-as-code.md)). Docker appears only as the fixture of the PostgreSQL E2E suite; the gateway itself talks to any reachable PostgreSQL through the `db` config block, or to SQLite.

## Commands

All commands run from the repository root after `pnpm install`.

```bash
pnpm nx run api-gateway:serve        # API alone under bun --watch, plain http on net.port from config/config.json (3000 in the example); no build step
pnpm nx run web:serve                # Angular dev server; its /api proxy targets http://localhost:3000 (apps/web/proxy.conf.json; changed on 2026-12-02 with the http default, not run)
pnpm nx run web:build                # Angular production build (with the PWA service worker) into apps/web/dist/web/browser
pnpm nx run api-gateway:build        # web:build, then bun build --compile into dist/api-gateway
pnpm nx run migrations:generate      # regenerate the SQL, manifests and expected schema from tools/migrations (commit the result)
pnpm nx run migrations:generate:check # regenerate into a scratch dir and fail on any difference (also inside test:static)
pnpm nx run api-gateway-e2e:test:e2e # build, then black-box bun test against the binary (SQLite)
pnpm run test:e2e:pg                 # build, then the same binary against a pgvector/pgvector:pg17 container (Docker must run; the suite fails loudly without it)
pnpm nx run desktop:build            # Tauri host: copies the gateway into the sidecar slot, then cargo build (needs Rust; target in $TMPDIR/lan-desktop-target)
pnpm nx run desktop-e2e:test:e2e     # build, then black-box bun test of the host and its sidecar (macOS, needs a window server)
pnpm run test:types                  # typecheck every project (nx run-many -t test:types)
pnpm run test:static                 # oxlint (api-gateway, config, tls) and the migrations drift check
pnpm run test:e2e                    # SQLite gateway suite + desktop suite (needs Rust, a window server)
pnpm run test:doctor                 # cleanup, test:static, test:types, test:e2e
pnpm run securityCheck               # pnpm audit (npm) + desktop echo: exact Rust pins, cargo deny advisories (needs cargo-deny 0.19.4 and network)
```

The root gates (`test:static`, `test:types`, `test:e2e`, `cleanup`, `securityCheck`) were run on 2026-11-30 with their exit codes in [docs/quality-gates.md](docs/quality-gates.md). After the review fixes (commits adc9557, 249bde7, f453608) `test:static`, `test:types` and both E2E suites were run again: the SQLite suite 78 pass, the desktop suite 10 pass; after the certificate lifecycle commit `e421e7f` the SQLite suite passed 91 and the desktop suite 10, and the root `test:e2e` and `test:e2e:pg` were not re-run (PostgreSQL: Docker was reset, see [docs/testing/e2e-strategy.md](docs/testing/e2e-strategy.md)); the other commands were run on 2026-11-28 (macOS arm64); `api-gateway:serve` through Nx, `test:doctor`, `test:e2e:pg` and `bumpDependencies` were run on 2026-11-30 (see the results table in quality-gates.md). `web:serve` was run with `api-gateway:serve`: with the CA trusted through `NODE_EXTRA_CA_CERTS`, `curl http://localhost:4200/api/health` returned `{"status":"ok"}` (evidence in [docs/architecture/overview.md](docs/architecture/overview.md)). After the handshake commit `2b96c7b` the SQLite suite passed 96 (`pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`, 2026-11-30). Start `api-gateway:serve` first: it needs the config file below. The pre-push hook runs `test:static` and `test:types` without the desktop project (no Rust compile on push); `pnpm run test:types` and `pnpm run test:doctor` still cover desktop. Running the desktop host by hand: see [docs/architecture/overview.md](docs/architecture/overview.md), Desktop shell.

## Configuration

The gateway reads `<base>/config/config.json` once at startup. Base is the binary's directory when compiled and the current directory under `bun run`. The file is never created by the app. A missing or invalid file prints `config: <path>: <reason>` on stderr and exits with code 78. There are no environment variables (`PORT` is not read) and no `.env`.

Before `api-gateway:serve`, copy the example (the `config/` directory is git-ignored):

```bash
mkdir -p apps/api-gateway/config && cp apps/api-gateway/config.example.json apps/api-gateway/config/config.json
```

Block `supervisor`: `readyTimeoutMs`, `restartBackoffBaseMs`, `restartWindowMs`, `maxRestarts`, `stableResetMs`, `stopGraceMs` (positive integers up to 86400000, all required; the example carries 30000, 1000, 300000, 5, 60000, 10000).

Block `net`: `bind` (IP literal) and `port` (integer 1-65535); one listener. Optional block `tls`: `{ "keyFile": "<plain file name>", "certFile": "<plain file name>" }`, both read from `<base>/certs/`; absent = plain http. No defaults. Block `db`: `{ "engine": "sqlite", "file": "<plain file name>" }`; the file lives in `<base>/data/` and a name with a separator is rejected. Unknown keys are rejected (`httpPort`, `httpsPort` and `tls.extraNames` no longer exist).

PostgreSQL variant of `db` (example: `apps/api-gateway/config.example.pg.json`): `{ "engine": "pg", "host": "<IP literal or DNS name>", "port": <1-65535>, "database": "<name>", "user": "<name>", "passwordFile": "<plain file name>" }`. The password is the content of `<base>/data/<passwordFile>` (one line, mode 0600 on POSIX, else the binary exits 78); it is never in the config, argv or env. The role must be able to run `CREATE EXTENSION IF NOT EXISTS vector` (or a superuser creates it once); otherwise startup exits 70.

## Transport

Without a `tls` block the gateway serves plain http on `net.port`. This is for the proof of concept: encryption must be decided before real data or authentication ([ADR-006](docs/architecture/adr/ADR-006-http-same-origin-on-the-lan.md)). With a `tls` block it serves https on the same port from the two files in `<base>/certs/`; if a file is missing or unreadable it prints `tls: <reason>` on stderr, exits 70 and never listens. The gateway never creates, renews or repairs certificates and has no redirect listener; you provide the files. [ADR-004](docs/architecture/adr/ADR-004-certificate-lifecycle.md) (the removed generated CA) is superseded.

## Data

At startup the gateway creates `<base>/data` and `<base>/logs` (mode 0700) when missing; it never creates `config`. The supervisor opens the SQLite file (or connects to PostgreSQL), applies the migrations once (on PostgreSQL under an advisory lock, so concurrent boots apply each once), checks the live schema and writes `app_meta`, then starts the gateway child. The child connects and checks that the last applied migration (version and checksum) is the one this build ships, then the live schema, and only then listens. The child never migrates. Any failure there prints `db: <reason>` on stderr and exits with code 70.

- `GET /api/health?db=1` answers `{"status":"ok","db":"ok"}` after a `SELECT 1`; when the query fails it answers 503 `{"status":"error","db":"error"}`.
- `POST /api/vectors` with `{"id":<integer>,"embedding":[<numbers>]}` stores a vector (1 to 4096 dimensions, not all zero); `GET /api/vectors/nearest?q=<comma list>&k=<1-100>` returns the k nearest by exact cosine (TypeScript scan on SQLite, ADR-001; `pgvector` `<=>` on PostgreSQL; both return similarity = 1 - cosine distance).

## Supervisor and sidecar protocol

Started with no arguments, the binary is a supervisor: it prepares config, directories, the database (migrations applied once), then runs its declared first-party children (`--service gateway`, and a stub `--service extension-host` that answers a ping) and restarts each one on its own budget with backoff (limits in the `supervisor` config block). stdout carries only JSON lines `{"kind":"status","state":"starting|running|restarting|failed|stopped",...}`; logs go to stderr. A stdin line `{"kind":"shutdown"}` or stdin EOF stops it with exit 0; exhausting the restart budget exits 75. Keep stdin open when you run it by hand (a closed stdin stops it at once). `api-gateway:serve` now starts this supervisor; it was run through Nx on 2026-11-30 with stdin held open and `/api/health` returned 200 with the generated CA. Details: [docs/architecture/overview.md](docs/architecture/overview.md).
