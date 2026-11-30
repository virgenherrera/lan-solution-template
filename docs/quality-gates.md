# Quality gates

[Home](../README.md) | [Docs](README.md) | [Engineering rules](engineering-rules.md) | [CI guide](ci-guide.md)

The echo script system: one script name for each kind of check, the same name at the root and in every project that has it, the root only forwarding through Nx. Every fact below was observed by the command shown; anything else is written "not verified".

## Echo principle

- An atomic script name is used unchanged in every place that runs it. The root `package.json` script `test:static` runs `nx run-many -t test:static`; each project that has the check defines a target named `test:static`.
- The root never runs a tool directly for a project check. It forwards. Projects own the command.
- Hooks and lint-staged call root script names (`pnpm run <name>`), never bare binaries.
- A project without a given name simply does not take part. Nx skips it.

Reproduce the target names of every project: `pnpm nx show projects`, then `pnpm nx show project <name> --json | jq -c '.targets | keys'`.

## Script taxonomy

Root scripts (`package.json`):

| Script | Kind | Runs | Where it is used |
|---|---|---|---|
| `build` | forwarder | `nx run-many -t build` | manual |
| `cleanup` | forwarder + root artifacts | `nx run-many -t cleanup`, then `pnpm dlx rimraf@6.1.4 dist artifacts` | `test`, `test:doctor` |
| `test:static` | forwarder | `nx run-many -t test:static` | `test`, `test:doctor`, pre-push |
| `test:types` | forwarder | `nx run-many -t test:types` | `test`, `test:doctor`, pre-push |
| `test:e2e` | forwarder | `nx run-many -t test:e2e --skip-nx-cache` (SQLite gateway suite and desktop suite) | `test`, `test:doctor` |
| `test:e2e:pg` | single target | `nx run api-gateway-e2e:e2e-pg --skip-nx-cache` (Docker suite) | manual, not in `test` |
| `test:doctor` | composite | `cleanup`, `test:static`, `test:types`, `test:e2e` in that order | manual |
| `test` | composite | same chain as `test:doctor` | manual |
| `securityCheck` | atomic | `pnpm audit --audit-level high` | manual, outside `test:static` |
| `bumpDependencies` | atomic | `pnpm dlx npm-check-updates@23.1.1 --target minor` (lists updates, writes nothing) | manual |
| `updatePnpm` | atomic | `corepack up` | manual |
| `prepare` | atomic | `husky` (installs the git hooks; runs on `pnpm install`) | automatic |
| `lintStaged` | atomic | `lint-staged` | pre-commit |
| `oxlintStaged` | helper | `oxlint --type-aware` (receives staged files) | lint-staged |
| `prettierFix` | helper | `prettier --write` (receives files) | lint-staged; never run on the whole tree |

Why `test` and `test:doctor` are separate names with the same chain: `test` is the pipeline name, `test:doctor` is the name the human docs use for the manual full check.

## Workspace echo matrix

Seven Nx projects. Derived from each project's `package.json` (`nx` block and scripts).

| Project | `build` | `cleanup` | `test:static` | `test:types` | `test:e2e` |
|---|---|---|---|---|---|
| `api-gateway` | `bash compile.sh` (depends on `web:build`) | `pnpm dlx rimraf@6.1.4 ../../dist/api-gateway` | `oxlint --type-aware src/` | `tsc --noEmit -p tsconfig.json` | |
| `web` | `ng build` | `pnpm dlx rimraf@6.1.4 dist` | | `ngc --noEmit -p tsconfig.app.json` | |
| `desktop` | `scripts/desktop.sh sidecar` + `build` (cargo build; depends on `api-gateway:build`) | `pnpm dlx rimraf@6.1.4 src-tauri/binaries "${TMPDIR:-/tmp}/lan-desktop-target"` | | `scripts/desktop.sh sidecar` + `check` (cargo check; depends on `api-gateway:build`) | |
| `config` (libs) | | | | `tsc --noEmit -p tsconfig.json` | |
| `tls` (libs) | | | | `tsc --noEmit -p tsconfig.json` | |
| `api-gateway-e2e` (tests) | | | | `tsc --noEmit -p tsconfig.json` | `bun test ./src/` (depends on `api-gateway:build`) |
| `desktop-e2e` (tests) | | | | `tsc --noEmit -p tsconfig.json` | `bun test ./src/` (depends on `desktop:build`, no cache) |

Also in the same projects, not echo names: `serve` (continuous, no dependencies), `format` (api-gateway, `prettier --write`), `ng` (web), `e2e-pg` (api-gateway-e2e, `bun test ./src-pg/`, depends on `api-gateway:build`).

`api-gateway-e2e` `test:e2e` runs the SQLite suite in `tests/api-gateway/src/`. `e2e-pg` runs the PostgreSQL suite in `tests/api-gateway/src-pg/` and is reached only through `test:e2e:pg`.

Libraries have no `test:static` yet: no `.oxlintrc.json` exists under `libs/`. Not built.

## Pipeline order

`test` and `test:doctor` run this chain, each step stopping the chain on failure:

1. `cleanup`: removes build output (`dist/api-gateway`, `apps/web/dist`, `apps/desktop/src-tauri/binaries`, the desktop Cargo target in `$TMPDIR`, root `dist` and `artifacts`).
2. `test:static`: oxlint on `api-gateway`.
3. `test:types`: `tsc` and `ngc` per project, `cargo check` for desktop.
4. `test:e2e`: the Nx `dependsOn` chain builds what the suites need (`web:build`, then `api-gateway:build`, then `desktop:build`), then runs the SQLite suite and the desktop suite.

The Nx dependency chain is the artifact graph: `api-gateway-e2e:test:e2e` -> `api-gateway:build` -> `web:build`; `desktop-e2e:test:e2e` -> `desktop:build` -> `api-gateway:build`.

Reproduce the graph: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets["test:e2e"] | {dependsOn}'`.

## Tier split: pre-commit vs pre-push

| Tier | Hook | Runs | Scope | Measured |
|---|---|---|---|---|
| Pre-commit | `.husky/pre-commit` | `pnpm run lintStaged`: `oxlintStaged` on staged `*.ts`, `prettierFix` on staged `*.ts` and `*.json` | staged files only, fast | `pnpm exec lint-staged` with no staged files: exit 0, "could not find any staged files". A staged run was not executed: nothing was staged. |
| Pre-push | `.husky/pre-push` | `pnpm run test:static && pnpm run test:types` | whole workspace | both exit 0 on 2026-11-30 |
| Manual | none | `test:doctor`, `test:e2e`, `test:e2e:pg`, `securityCheck` | whole workspace, needs Rust, a window server, Docker | see the results table |

The hooks are installed by `husky` through `prepare`. Hook scripts are executable (`chmod +x`). `core.hooksPath` points to `.husky/_`. The pre-commit hook ran in a real commit on 2026-11-30 (oxlint and prettier on the staged files passed; prettier rewrote one staged test file in full, so a first commit of an unformatted file carries formatting noise). The pre-push hook ran in a real push on 2026-11-30 (test:static and test:types passed).

Pre-push does not run `test:e2e`: the E2E suites need a compiled binary and, for the desktop suite, Rust and a window server.

## Results observed on 2026-11-30

Commands run from the repository root, one at a time.

| Command | Exit | Observed |
|---|---|---|
| `pnpm run test:static` | 0 | `nx run api-gateway:"test:static"` successful |
| `pnpm run test:types` | 0 | 7 projects successful, 2 dependency tasks (`web:build`, `api-gateway:build`) |
| `pnpm run test:e2e` | 0 | `api-gateway-e2e:test:e2e` and `desktop-e2e:test:e2e` successful |
| `bun test ./src/` in `tests/api-gateway` | 0 | 49 pass, 0 fail, 132 expect() calls (the same suite `test:e2e` ran) |
| `pnpm run cleanup` | 0 | removed `dist`, `apps/web/dist`, `apps/desktop/src-tauri/binaries` |
| `pnpm run securityCheck` | 0 | "No known vulnerabilities found" |
| `pnpm nx run api-gateway:test:static` | 0 | colon-named target resolves |
| `pnpm exec lint-staged` | 0 | no staged files; config parsed |
| `pnpm run test:doctor` | 0 | one run on 2026-11-30, 1m 11s: `cleanup` (desktop, api-gateway, web), `test:static` (tls, config, api-gateway), `test:types` (all tasks successful), `test:e2e` (`api-gateway-e2e` and `desktop-e2e` successful, real window). Nx hides the output of successful tasks, so per-suite counts are not shown by this run; the counts are in [e2e-strategy.md](testing/e2e-strategy.md) |
| `pnpm run test:e2e:pg` | 0 | 2026-11-30, two runs. First: `9 pass`, `0 fail`, `72 expect() calls`, 18.76 s. Second, after Docker Desktop was quit and restarted: `9 pass`, `0 fail`, `72 expect() calls`, 18.16 s. Between the runs Docker Desktop reported "VM stopped unexpectedly" in an error dialog (text as reported to the agent, not captured in a log; memory free 57% at the time). `docker ps -a --filter label=lan-e2e` empty after each run |
| `pnpm nx run api-gateway:serve` | none (stopped by hand) | 2026-11-30, run with stdin held open: `curl --cacert apps/api-gateway/certs/ca.crt https://127.0.0.1:3443/api/health` gave HTTP 200 `{"status":"ok"}`; the process group was stopped with SIGTERM and ports 3000 and 3443 were free. Run with stdin closed, the supervisor stopped at once (`supervisor: stopping (stdin eof)`, Nx reported success) |
| `pnpm run bumpDependencies` | 0 | 2026-11-30: lists `pnpm 12.23.0 → 12.25.0 [cooldown] 12.25.1` and `Run ncu --target minor -u`; `git status -s` identical before and after, nothing written |

Not run in this pass: `pnpm run build` as a root command (its targets ran as dependencies of `test:e2e` and `test:doctor`); `pnpm run updatePnpm` (not verified, it may change the tree). `test:doctor`, `test:e2e:pg`, `api-gateway:serve` and `bumpDependencies` ran on 2026-11-30 (table above).

## Desktop requirements

`desktop:test:types`, `desktop:build`, and `desktop-e2e:test:e2e` need the Rust toolchain (`cargo`, `rustc`). `desktop-e2e` opens a real window and needs a window server; a headless runner: not verified. The Cargo target dir is `$TMPDIR/lan-desktop-target`, outside the repository.

## Adding a script

1. Pick a name from the taxonomy. Do not invent a per-tool alias.
2. Add the target with the same name to every project that has the check, with `cache` set on purpose: E2E targets use `cache: false`, and their root script passes `--skip-nx-cache`.
3. Add the root script as `nx run-many -t <name>`. Use `nx run <project>:<name>` only for a single-project target.
4. Put the name in a hook or in `.lintstagedrc.json` only as `pnpm run <name>`.
5. Run it and record the exit code in the results table above.
6. Update [ci-guide.md](ci-guide.md), [README.md](../README.md) and [AGENTS.md](../AGENTS.md) in the same commit.

## Not built

- A Prettier check gate. The sources are not Prettier-formatted; `prettierFix` is a helper only.
- `test:static` for `libs/*`: needs a `.oxlintrc.json` per library.
- Per-project `test:doctor`. The full check is root-only.
- A CI pipeline that calls these scripts. See [ci-guide.md](ci-guide.md).
- An automated check that the hooks run on a real commit or push.
