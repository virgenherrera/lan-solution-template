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
- `pnpm run securityCheck` runs `pnpm audit --audit-level high` (exit 0 on 2026-11-30). It covers npm packages only. Not verified: Rust crates are not audited. `apps/desktop/src-tauri/Cargo.lock` lists 496 packages (`grep -c '^name = '`), and no `cargo audit` or equivalent is in the toolchain or any script. Not built: a pipeline that runs `securityCheck`, and an automated check for the other rules in this section.

## TypeScript

Source: `tsconfig.base.json`.

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and `noFallthroughCasesInSwitch` are on.
- `experimentalDecorators` and `emitDecoratorMetadata` are on because Nest injects by class. The compiled binary is tested for working injection ([ADR-001](architecture/adr/ADR-001-bun-compile-runtime.md)).
- No `any`, and no `@ts-ignore` as a fix.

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
