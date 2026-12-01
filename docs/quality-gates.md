# Quality gates

[Home](../README.md) | [Docs](README.md) | [Engineering rules](engineering-rules.md) | [CI guide](ci-guide.md)

The echo script system: one script name for each kind of check, the same name at the root and in every project that has it, the root only forwarding through Nx. Every fact below was observed by the command shown; anything else is written "not verified".

## Echo principle

- An atomic script name is used unchanged in every place that runs it. The root `package.json` script `test:static` runs `nx run-many -t test:static`; each project that has the check defines a target named `test:static`.
- The root never runs a tool directly for a project check. It forwards. Projects own the command.
- Hooks and lint-staged call root script names (`pnpm run <name>`), never bare binaries. The pre-push hook calls `test:static` and `test:types:quick` (`nx run-many -t test:types --exclude=desktop`), so it needs no Rust and no gateway build (review finding B08).
- A project without a given name simply does not take part. Nx skips it.

Reproduce the target names of every project: `pnpm nx show projects`, then `pnpm nx show project <name> --json | jq -c '.targets | keys'`.

## Script taxonomy

Root scripts (`package.json`):

| Script | Kind | Runs | Where it is used |
|---|---|---|---|
| `build` | forwarder | `nx run-many -t build` | manual |
| `cleanup` | forwarder + root artifacts | `nx run-many -t cleanup`, then `pnpm dlx rimraf@6.1.4 dist artifacts` | `test`, `test:doctor` |
| `test:static` | forwarder | `nx run-many -t test:static` | `test`, `test:doctor`, pre-push |
| `test:types:quick` | forwarder | `nx run-many -t test:types --exclude=desktop` | pre-push |
| `test:types` | forwarder | `nx run-many -t test:types` | `test`, `test:doctor`; pre-push runs `test:types:quick`, the same Nx call with `--exclude=desktop` (see tier split) |
| `test:e2e` | forwarder | `nx run-many -t test:e2e --skip-nx-cache` (SQLite gateway suite and desktop suite) | `test`, `test:doctor` |
| `test:e2e:pg` | single target | `nx run api-gateway-e2e:e2e-pg --skip-nx-cache` (Docker suite) | manual, not in `test` |
| `test:doctor` | composite | `cleanup`, `test:static`, `test:types`, `test:e2e` in that order | manual |
| `test` | composite | same chain as `test:doctor` | manual |
| `securityCheck` | forwarder + root audit | `pnpm audit --audit-level high`, then `nx run-many -t securityCheck` (desktop: `scripts/security.sh`, see the matrix) | manual, outside `test:static` |
| `bumpDependencies` | atomic | `pnpm dlx npm-check-updates@23.1.1 --target minor` (lists updates, writes nothing) | manual |
| `updatePnpm` | atomic | `corepack up` | manual |
| `prepare` | atomic | `husky` (installs the git hooks; runs on `pnpm install`) | automatic |
| `lintStaged` | atomic | `lint-staged` | pre-commit |
| `oxlintStaged` | helper | `oxlint --type-aware` (receives staged files) | lint-staged |
| `prettierFix` | helper | `prettier --write` (receives files) | lint-staged; never run on the whole tree |

Why `test` and `test:doctor` are separate names with the same chain: `test` is the pipeline name, `test:doctor` is the name the human docs use for the manual full check.

## Workspace echo matrix

Eight Nx projects. Derived from each project's `package.json` (`nx` block and scripts).

| Project | `build` | `cleanup` | `test:static` | `test:types` | `test:e2e` | `securityCheck` |
|---|---|---|---|---|---|---|
| `api-gateway` | `bash compile.sh` (depends on `web:build`) | `pnpm dlx rimraf@6.1.4 ../../dist/api-gateway` | `oxlint --type-aware src/` | `tsc --noEmit -p tsconfig.json` | | |
| `web` | `ng build` | `pnpm dlx rimraf@6.1.4 dist` | | `ngc --noEmit -p tsconfig.app.json` | | |
| `desktop` | `scripts/desktop.sh sidecar` + `build` (cargo build --locked; depends on `api-gateway:build`) | `pnpm dlx rimraf@6.1.4 src-tauri/binaries "${TMPDIR:-/tmp}/lan-desktop-target"` | | `scripts/desktop.sh sidecar` + `check` (cargo check --locked; depends on `api-gateway:build`) | | `bash scripts/security.sh` (exact-pin check of `src-tauri/Cargo.toml`, then `cargo deny --locked ... check advisories`, then `cargo deny --version`) |
| `config` (libs) | | | `oxlint --type-aware src/` | `tsc --noEmit -p tsconfig.json` | | |
| `tls` (libs) | | | `oxlint --type-aware src/` | `tsc --noEmit -p tsconfig.json` | | |
| `migrations` (tools) | | | `nx:noop`, depends on `generate:check` (`bash check.sh`, the drift gate) | `tsc --noEmit -p tsconfig.json` | | |
| `api-gateway-e2e` (tests) | | | | `tsc --noEmit -p tsconfig.json` | `bun test --timeout 60000 ./src/` (depends on `api-gateway:build`) | |
| `desktop-e2e` (tests) | | | | `tsc --noEmit -p tsconfig.json` | `bun test ./src/` (depends on `desktop:build`, no cache) | |

Also in the same projects, not echo names: `serve` (continuous, no dependencies), `format` (api-gateway, `prettier --write`), `ng` (web), `generate` and `generate:check` (migrations, see the section below), `e2e-pg` (api-gateway-e2e, `bun test ./src-pg/`, depends on `api-gateway:build`).

`api-gateway-e2e` `test:e2e` runs the SQLite suite in `tests/api-gateway/src/`. `e2e-pg` runs the PostgreSQL suite in `tests/api-gateway/src-pg/` and is reached only through `test:e2e:pg`.

The libraries `config` and `tls` define `test:static` (`oxlint --type-aware src/`), each with its own `.oxlintrc.json`. `web` and `desktop` have no `test:static`.

## Pipeline order

`test` and `test:doctor` run this chain, each step stopping the chain on failure:

1. `cleanup`: removes build output (`dist/api-gateway`, `apps/web/dist`, `apps/desktop/src-tauri/binaries`, the desktop Cargo target in `$TMPDIR`, root `dist` and `artifacts`).
2. `test:static`: oxlint on `api-gateway`, `config` and `tls`, and the migrations drift gate (`migrations:generate:check`).
3. `test:types`: `tsc` and `ngc` per project, `cargo check` for desktop.
4. `test:e2e`: the Nx `dependsOn` chain builds what the suites need (`web:build`, then `api-gateway:build`, then `desktop:build`), then runs the SQLite suite and the desktop suite.

The Nx dependency chain is the artifact graph: `api-gateway-e2e:test:e2e` -> `api-gateway:build` -> `web:build`; `desktop-e2e:test:e2e` -> `desktop:build` -> `api-gateway:build`.

Reproduce the graph: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets["test:e2e"] | {dependsOn}'`.

## Tier split: pre-commit vs pre-push

| Tier | Hook | Runs | Scope | Measured |
|---|---|---|---|---|
| Pre-commit | `.husky/pre-commit` | `pnpm run lintStaged`: `oxlintStaged` on staged `*.ts`, `prettierFix` on staged `*.ts` and `*.json` | staged files only, fast | `pnpm exec lint-staged` with no staged files: exit 0, "could not find any staged files". A staged run was not executed: nothing was staged. |
| Pre-push | `.husky/pre-push` | `pnpm run test:static && pnpm run test:types:quick` | whole workspace except the desktop host | see the results table; the current command is not verified in a real push |
| Manual | none | `test:doctor`, `test:e2e`, `test:e2e:pg`, `securityCheck` | whole workspace, needs Rust, a window server, Docker | see the results table |

The hooks are installed by `husky` through `prepare`. Hook scripts are executable (`chmod +x`). `core.hooksPath` points to `.husky/_`. The pre-commit hook ran in a real commit on 2026-11-30 (oxlint and prettier on the staged files passed; prettier rewrote one staged test file in full, so a first commit of an unformatted file carries formatting noise). The earlier pre-push command (`pnpm run test:static && pnpm run test:types`, which included desktop) ran in a real push on 2026-11-30. The current command was not run in a real push: not verified.

Pre-push does not run `test:e2e`: the E2E suites need a compiled binary and, for the desktop suite, Rust and a window server.

Pre-push excludes the `desktop` project from `test:types` (review finding B08). Its `test:types` is `cargo check`, and it depends on `api-gateway:build`, which runs `web:build` and a 97 MB `bun build --compile`; a push should not pay for that. Coverage of desktop: `pnpm run test:types` and `pnpm run test:doctor` still run `desktop:test:types`. `desktop-e2e` is not excluded: its `test:types` is a plain `tsc` with no Rust. The hook banner in `.husky/pre-push` says the same.

The hook runs in `.husky/pre-push`, whose banner text states this split.

## Generated migrations and Prettier

- `apps/api-gateway/src/db/migrations/` is generated. Do not edit it: change the TypeScript schema in `tools/migrations/<engine>/` and run `pnpm nx run migrations:generate` (`bun generate.ts`). Regenerating writes the `.sql` files, `manifest.ts` per engine and `expected-schema.ts`, and the drizzle journal under `tools/migrations/<engine>/drizzle`. Commit them together. Decision: [ADR-005](architecture/adr/ADR-005-migrations-as-code.md).
- `pnpm nx run migrations:generate:check` (`bash check.sh`) regenerates into a `mktemp -d` scratch directory and compares the five generated paths with the repository using `git diff --no-index --exit-code`. It never writes into the repository. It runs inside `pnpm run test:static`, because the migrations project's `test:static` depends on it. Its trap removes the scratch directory with `pnpm dlx rimraf@6.1.4`.
- `.prettierignore` lists `/apps/api-gateway/src/db/migrations`. Why: the drift check compares the raw generator output. Prettier would rewrite that output (for example the quoted keys of `expected-schema.ts`), so the committed files and the generator output would differ. `pnpm exec prettier --file-info apps/api-gateway/src/db/migrations/expected-schema.ts` prints `"ignored": true` (2026-11-30).

## Results observed on 2026-11-30

Commands run from the repository root, one at a time.

| Command | Exit | Observed |
|---|---|---|
| `pnpm run test:static` | 0 | after the review fixes: `Successfully ran target test:static for 3 projects` (api-gateway, config, tls) |
| `pnpm run test:types` | 0 | after the review fixes: `Successfully ran target test:types for 7 projects and 2 tasks they depend on` (`web:build`, `api-gateway:build`) |
| `pnpm nx run-many -t test:types --exclude=desktop` (the pre-push command, run as written) | 0 | `Successfully ran target test:types for 6 projects`; Nx read 5 of 6 tasks from the cache |
| same command with `--skip-nx-cache` | 0 | `Successfully ran target test:types for 6 projects` (no cache) |
| `bash .husky/pre-push` (the hook itself, run by hand) | 0 | the banner, then `test:static` (3 projects) and the no-desktop `test:types` (6 projects) succeeded |
| `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache` | 0 | after the handshake commit `2b96c7b` (2026-11-30): `96 pass`, `0 fail`, `243 expect() calls`, `Ran 96 tests across 1 file` (137.67 s) |
| `pnpm nx run migrations:test:static --skip-nx-cache` | 0 | 2026-11-30: runs `migrations:generate:check` through `dependsOn`; no drift |
| `pnpm nx run migrations:test:types --skip-nx-cache` | 0 | 2026-11-30: `tsc --noEmit` of `tools/migrations` |
| `strings dist/api-gateway \| grep -ci drizzle` | 0 | 2026-11-30, after `pnpm nx run api-gateway:build` (exit 0): prints `0` |
| `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache` | 0 | after the certificate lifecycle commit `e421e7f` (2026-11-30): `91 pass`, `0 fail`, `225 expect() calls`, `Ran 91 tests across 1 file` (125.23 s); before `e421e7f`, after the review fixes: `78 pass`, `184 expect() calls` (99.39 s) |
| `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` | 0 | after the review fixes: `10 pass`, `0 fail`, real window (macOS); after `e421e7f` (2026-11-30): `10 pass`, `0 fail`, `Ran 10 tests across 1 file` (15.73 s), real window |
| `pnpm run test:e2e` | 0 | 2026-11-30, before the review fixes: `api-gateway-e2e:test:e2e` and `desktop-e2e:test:e2e` successful. Not re-run as a root command after the fixes (the two Nx calls above ran the same suites) |
| `bun test ./src/` in `tests/api-gateway` | 0 | 2026-11-30, before the review fixes: 49 pass, 0 fail, 132 expect() calls. The current suite is 96 tests (see the `nx run` row above) |
| `pnpm run cleanup` | 0 | removed `dist`, `apps/web/dist`, `apps/desktop/src-tauri/binaries` |
| `pnpm run securityCheck` | 0 | 2026-11-30: `$ pnpm audit --audit-level high && nx run-many -t securityCheck`, then `No known vulnerabilities found`, then `nx run desktop:securityCheck` succeeded (the output of the desktop task is shown in the next row) |
| `pnpm nx run desktop:securityCheck --skip-nx-cache --output-style=static` | 0 | `exact pins: 9 direct version requirements checked`, `cargo-deny 0.19.4`, `advisories ok`. Run 2026-11-30. `cargo deny --version` prints `cargo-deny 0.19.4` on this machine |
| gate experiment 1: `serde_json` requirement in `apps/desktop/src-tauri/Cargo.toml` changed from `=1.0.154` to `1.0.154`, then `bash scripts/security.sh` (run in `apps/desktop`) | 1 | `exact pins: 9 direct version requirements checked`, `security: direct dependency requirements must start with '=' (exact pin)`, and the offending line `.../apps/desktop/scripts/../src-tauri/Cargo.toml:24: serde_json = { version = "1.0.154" }`. File restored; `git diff` on it empty |
| gate experiment 2: `RUSTSEC-2026-0372` entry removed from `apps/desktop/src-tauri/deny.toml`, then `bash scripts/security.sh` | 1 | `error[unmaintained]: \`zvariant_derive\` is unmaintained`, `ID: RUSTSEC-2026-0372`, `advisories FAILED`. Entry restored; `bash scripts/security.sh` then exit 0 with `advisories ok` |
| `pnpm run test:static` | 0 | `Successfully ran target test:static for 3 projects` (2026-11-30, after the C1 change) |
| `pnpm run test:types:quick` | 0 | `Successfully ran target test:types for 6 projects` (2026-11-30, after the C1 change) |
| `pnpm nx run desktop:test:types --skip-nx-cache` | 0 | `cargo check --locked` finished; `Successfully ran target test:types for project desktop and 2 tasks it depends on` (2026-11-30). `Cargo.lock` was current: no lock update was needed |
| `pnpm nx run api-gateway:test:static` | 0 | colon-named target resolves |
| `pnpm exec lint-staged` | 0 | no staged files; config parsed |
| `pnpm run test:doctor` | 0 | one run on 2026-11-30, before the review fixes, 1m 11s: `cleanup` (desktop, api-gateway, web), `test:static` (tls, config, api-gateway), `test:types` (all tasks successful), `test:e2e` (`api-gateway-e2e` and `desktop-e2e` successful, real window). Nx hides the output of successful tasks, so per-suite counts are not shown by this run; the counts are in [e2e-strategy.md](testing/e2e-strategy.md) |
| `pnpm run test:e2e:pg` | 0 | After the review fixes (commits adc9557, 249bde7, f453608), 2026-11-30, after a Docker Desktop factory reset: exit 0, `9 pass`, `0 fail`, `72 expect() calls`, no container left (`docker ps -a --filter label=lan-e2e` empty); the image `pgvector/pgvector:pg17` was pulled again. Earlier the same day, before the fixes, two runs. First: `9 pass`, `0 fail`, `72 expect() calls`, 18.76 s. Second, after Docker Desktop was quit and restarted: `9 pass`, `0 fail`, `72 expect() calls`, 18.16 s. Between the runs Docker Desktop reported "VM stopped unexpectedly" in an error dialog (text as reported to the agent, not captured in a log; memory free 57% at the time). `docker ps -a --filter label=lan-e2e` empty after each run |
| `pnpm nx run api-gateway:serve` | none (stopped by hand) | 2026-11-30, run with stdin held open: `curl --cacert apps/api-gateway/certs/ca.crt https://127.0.0.1:3443/api/health` gave HTTP 200 `{"status":"ok"}`; the process group was stopped with SIGTERM and ports 3000 and 3443 were free. Run with stdin closed, the supervisor stopped at once (`supervisor: stopping (stdin eof)`, Nx reported success) |
| `pnpm run bumpDependencies` | 0 | 2026-11-30: lists `pnpm 12.23.0 → 12.25.0 [cooldown] 12.25.1` and `Run ncu --target minor -u`; `git status -s` identical before and after, nothing written |

Not run in this pass: `pnpm run build` as a root command (its targets ran as dependencies of `test:e2e` and `test:doctor`); `pnpm run updatePnpm` (not verified, it may change the tree). `test:doctor`, `test:e2e:pg`, `api-gateway:serve` and `bumpDependencies` ran on 2026-11-30 (table above).

## Desktop requirements

`desktop:test:types` (run by `pnpm run test:types`, not by pre-push), `desktop:build`, `desktop:securityCheck` and `desktop-e2e:test:e2e` need the Rust toolchain (`cargo`, `rustc`). `desktop:securityCheck` also needs `cargo-deny` on the PATH (measured: `cargo-deny 0.19.4`, `cargo deny --version`) and network access to the RustSec advisory database. The desktop Cargo commands run with `--locked`. `desktop-e2e` opens a real window and needs a window server; a headless runner: not verified. The Cargo target dir is `$TMPDIR/lan-desktop-target`, outside the repository.

## Adding a script

1. Pick a name from the taxonomy. Do not invent a per-tool alias.
2. Add the target with the same name to every project that has the check, with `cache` set on purpose: E2E targets use `cache: false`, and their root script passes `--skip-nx-cache`.
3. Add the root script as `nx run-many -t <name>`. Use `nx run <project>:<name>` only for a single-project target.
4. Put the name in a hook or in `.lintstagedrc.json` only as `pnpm run <name>`.
5. Run it and record the exit code in the results table above.
6. Update [ci-guide.md](ci-guide.md), [README.md](../README.md) and [AGENTS.md](../AGENTS.md) in the same commit.

## Not built

- A Prettier check gate. The sources are not Prettier-formatted; `prettierFix` is a helper only.
- Rust checks beyond advisories: not built. `cargo deny` licenses, bans and sources checks are not run by `securityCheck`; not verified. Minimum release age for Rust crates: not verified (no equivalent of pnpm's `minimumReleaseAge`; `Cargo.lock` is the pin). `apps/desktop/src-tauri/Cargo.lock` lists 496 packages (`grep -c '^name = ' apps/desktop/src-tauri/Cargo.lock`, 2026-11-30).
- Per-project `test:doctor`. The full check is root-only.
- A CI pipeline that calls these scripts. See [ci-guide.md](ci-guide.md).
- An automated check that the hooks run on a real commit or push.
