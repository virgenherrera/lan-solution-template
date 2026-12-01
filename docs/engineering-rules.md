# Engineering rules

[Home](../README.md) | [Docs](README.md) | [Overview](architecture/overview.md)

The rules that keep this tree reproducible. Each rule names the file or command that shows it in force.

## Docs

- A doc states a fact only when a command or test in the repository reproduces it. Anything unmeasured is written "not verified". Anything planned is written "not built". No "maybe".
- Docs and code change in the same commit. A drift between them is a defect.
- Why: the previous tree lost its docs to drift. Its ADRs described child stdio, config defaults, exit codes, a Tauri CSP and a database adapter that the code did not have, and no step re-checked them. Docs written as intent and never re-checked were the root cause.
- `docs/` is the single source of truth. Task briefs and agent plans stay local and are not committed.

## Dependencies and supply chain

Source: `pnpm-workspace.yaml`.

- pnpm only. Every dependency is pinned to an exact version: `savePrefix: ''` and `catalogMode: strict`, with versions in the `catalog` block.
- `minimumReleaseAge: 1440`: a version must be at least one day old before it installs.
- `strictDepBuilds: true` with an explicit `allowBuilds` list: install scripts run only for packages listed there.
- Brotli is banned. Use gzip when compression is needed.
- `pnpm run securityCheck` runs `pnpm audit --audit-level high`, then `nx run-many -t securityCheck`. The desktop target runs `apps/desktop/scripts/security.sh` (exit 0 on 2026-11-30, `pnpm run securityCheck`).
- Rust crates, exact pins: every direct dependency in `apps/desktop/src-tauri/Cargo.toml` (`dependencies`, `build-dependencies`, `dev-dependencies`) uses `=`. `security.sh` fails and prints the line when a requirement does not start with `=` (measured: 9 requirements checked; a non-exact `serde_json` line made it exit 1). The desktop `check` and `build` run with `--locked`: `Cargo.lock` is the pin for every transitive crate (496 packages, `grep -c '^name = '`).
- Rust crates, advisories: `cargo deny` 0.19.4 (`cargo deny --version`) runs `check advisories` with `apps/desktop/src-tauri/deny.toml`. A vulnerability, and any unmaintained or unsound advisory not listed there, fails the gate. Four advisories are accepted, each with a reason in `deny.toml`, all "unmaintained, no safe upgrade" (measured 2026-11-30): `RUSTSEC-2024-0370` (proc-macro-error 1.0.4, Tauri tray GTK stack), `RUSTSEC-2026-0370` (zvariant 5.15.1), `RUSTSEC-2026-0371` (zbus_names 4.3.5) and `RUSTSEC-2026-0372` (zvariant_derive 5.15.1); the three zbus-family ones come through `tauri-plugin-single-instance`. Review them when Tauri or that plugin moves.
- Rust crates, release age: not verified: no minimum release age for Rust crates. pnpm's `minimumReleaseAge` has no Cargo equivalent in this tree.
- Not verified: `cargo deny` licenses, bans and sources checks are not run. Not built: a pipeline that runs `securityCheck`, and an automated check for the other rules in this section.

## TypeScript

Source: `tsconfig.base.json`.

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and `noFallthroughCasesInSwitch` are on.
- `experimentalDecorators` and `emitDecoratorMetadata` are on because Nest injects by class. The compiled binary is tested for working injection ([ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md)).
- No `any`, and no `@ts-ignore` as a fix.

## Input validation

Source: `apps/api-gateway/src/*.schema.ts`, `apps/api-gateway/src/{vectors,health,serve-blob}/*.schema.ts`, `libs/config/src` (zod 4.6.7, `pnpm-workspace.yaml`).

- A pure input check at an edge (HTTP body, query or path; the config file; IPC messages; argv; the supervisor's stdin command) is a zod schema in a `*.schema.ts` file next to the code that uses it, parsed once at that edge. Examples: `vectors/vectors.schema.ts` (body, id, embedding, nearest query), `health/health.schema.ts` (`?db=1`), `serve-blob/serve-blob.schema.ts` (path), `db/password-file.schema.ts` (pg password file metadata and text), `cli.schema.ts` (argv), `ipc.schema.ts` (IPC messages and the stdin command). The config contract is a zod schema in `libs/config` (the existing rule).
- A check that depends on database or file state stays code: the stored dimension, a duplicate id and the database probe (`vectors.service.ts`), and the certificate state (`libs/tls`). The filesystem reads of the pg password file (stat, read) stay code; the checks on their results are the schema in `db/password-file.schema.ts`.
- A state machine stays code: the supervisor state machine, its timers and the restart budget (`supervisor/supervisor.service.ts`, `supervisor/restart-policy.ts`).
- Stayed code on purpose, not zod:
  - `libs/tls/src/http-redirect.ts`: the method and Host checks use `isIP` and the SAN set; the lib has no zod dependency.
  - `JSON.parse` of a stdin line in `supervisor/stdin-command.reader.ts`: the parse is code; only the parsed value goes through `stdinCommandSchema`.
  - The stateful checks listed above.
- Moving a check to a schema keeps the HTTP statuses, exit codes and stderr texts unchanged. The E2E suite asserts statuses and exit codes (commits `2a28cd2` and `e3d5bb4`).

## Nx

Source: `nx.json`, [overview.md](architecture/overview.md) (Nx targets).

- Nx is the monorepo tool. Running the project must not require a prior build: `serve` runs the TypeScript entry point directly with Bun and has no `build` dependency.
- No Nx Cloud, no remote cache, telemetry off (`"analytics": false`).
- Project files come from the official CLIs through `pnpm dlx` (`nx`, `@nestjs/cli`, `@angular/cli`, `@tauri-apps/cli`). A hand edit is listed in the commit that makes it. Generated `*.spec.ts` files are deleted in the same commit.
- Not built: lockstep versioning of `package.json`, `Cargo.toml` and `tauri.conf.json` driven by the branch prefix, which the old tree had.

## Tests

Source: [e2e-strategy.md](testing/e2e-strategy.md).

- Only app-level black-box E2E through the assembled app. No unit or integration suites. There is no `test:unit` script.
- Test gates and the echo script names (`test:static`, `test:types`, `test:e2e`) are in [quality-gates.md](quality-gates.md). Pre-commit runs lint-staged; pre-push runs `test:static` and `nx run-many -t test:types --exclude=desktop` (no Rust compile on push; `pnpm run test:types` still covers desktop).
- Mock only system edges and assert with spies. The database stays real: a SQLite file in a temporary base, PostgreSQL in a container.
- One Arrange, Act, Assert flow per test. A test asserts every observable effect of the rule it covers and checks it through the public interface.

## Git

- Never commit to `main`. Branch prefixes: `major/`, `minor/`, `fix/`, `docs/`, `chore/`.
- Conventional Commits (`feat`, `fix`, `docs`, `chore`, `task`, `spike`): imperative lowercase subject up to 72 characters, a short description, then bullets.
- Technical artifacts (code, docs, commits) are in English.
