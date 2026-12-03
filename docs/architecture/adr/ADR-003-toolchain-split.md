# ADR-003: Bun runs and compiles, pnpm installs, Nx orchestrates

- Status: accepted (macOS arm64 only; nothing else was run)
- Date: 2026-11-30
- Relates to: ADR-001 (Bun `build --compile` as runtime and single-binary target)

## Decision

1. **Bun is the runtime and the compiler.** It runs the gateway (`bun --watch`), builds the single binary (`bun build --compile`) and runs the E2E suites (`bun test`). Decision and build rules: [ADR-001](ADR-001-bun-compile-runtime.md).
2. **pnpm is the package manager.** It installs and links the workspace and runs the Nx CLI (`pnpm install`, `pnpm nx ...`, `pnpm dlx ...`). `package.json` pins it in `packageManager` (`pnpm@12.23.0`), and the supply-chain settings live in `pnpm-workspace.yaml`: exact pins (`savePrefix: ''`, `catalogMode: strict`), `minimumReleaseAge: 1440`, `strictDepBuilds: true` with an explicit `allowBuilds` list.
3. **Nx orchestrates the targets** across the projects, so running the project needs no build step ([engineering-rules.md](../../engineering-rules.md), Nx).
4. **`bun install` is not used.** The repository has one lockfile, `pnpm-lock.yaml`, and no `bun.lock`. Contributors and agents run `pnpm install` only (`AGENTS.md`).

## Why

- **The two choices do not interfere.** Bun reads the `node_modules` tree that pnpm leaves; it does not care which tool installed it. Observed on 2026-11-30 (Bun 1.4.5, pnpm 12.23.0, Node 26.13.0, macOS arm64), with every dependency installed by pnpm:
  - `pnpm run test` exited 0: `test:static`, `test:types` and `test:e2e` (49 SQLite gateway tests, 7 desktop tests, at that date; the counts after the review fixes are in [e2e-strategy.md](../../testing/e2e-strategy.md)).
  - `pnpm run test:e2e:pg` passed 9 of 9, twice, against `pgvector/pgvector:pg17` (superseded 2026-12-03: the PostgreSQL suite and that script were removed from the tree; readable at commit `436bd44`).
  - The workspace libraries are linked with `workspace:*` (`apps/api-gateway/package.json`, `libs/config/package.json`) and resolve both under `bun --watch` and inside the compiled binary.
- **The compiled binary does not depend on the package manager.** `bun build --compile` embeds the dependencies, so the shipped artifact carries no `node_modules` and the choice of installer does not exist at run time.
- **Replacing pnpm would reopen a policy that works.** The supply-chain rules above are configured in pnpm and enforced by it today. Whether `bun install` can express each of them (strict catalogs, a minimum release age, blocking install scripts by default) was not evaluated: not verified. The proof of concept gains nothing measurable from the switch.
- **The original request did not ask for it.** The brief was Bun as runtime and compiler instead of Node SEA, and Nx as the monorepo tool. The Bun proof-of-concept brief also said not to force `bun install` onto a workspace that already uses pnpm (the brief is no longer in the tree: `git show 16141a7:KT-POC-Nest-Bun-Nx-Community.md`, section 2).

## Risks of mixing the two

None observed. Possible, not observed:

- Two lockfiles if someone runs `bun install`: a `bun.lock` appears beside `pnpm-lock.yaml` and they drift. The rule in `AGENTS.md` prevents it; nothing checks it automatically: not built.
- A future Bun release could change how it walks pnpm's symlinked layout. Every E2E suite and the compile step would fail at once, so the break would show on the next `pnpm run test`.

## When to revisit

Revisit this decision when one of these happens:

- A concrete benefit of `bun install` is measured (install time or disk use on this repository).
- Bun's installer is shown to cover the supply-chain settings listed above, each with a command that reproduces it.
- The mixed setup fails: a Bun release that cannot resolve pnpm's layout, or a second lockfile that drifts in a real change.

## Not verified

- `bun install` on this workspace: never run, with or without the supply-chain settings.
- Linux and Windows: only macOS arm64 was run.
- Any measured install time or disk difference between the two package managers.
