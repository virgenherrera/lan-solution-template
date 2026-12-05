# ADR-005: Migrations as code, generated SQL, one runner per engine, the supervisor migrates

- Status: accepted (macOS arm64 only; nothing else was run)
- Date: 2026-11-30
- Superseded in part 2026-12-03: the PostgreSQL half of this decision is removed (the reference targets small LAN devices where a single-file embedded database is the engine (owner's decision; overhead of a database server: not measured); running a database server is out of scope). Only SQLite remains: `tools/migrations/pg/`, `src/db/migrations/pg/`, `PgMigrationRunner`, the advisory lock and the pg suite are gone from the tree and readable at commit `436bd44` (`git show 436bd44:<path>`). The text below records the decision as accepted; read every "per engine", "both engines" and pg statement as history. The generator now loops over one engine, `sqlite`, and the drift gate compares three paths (the SQLite journal, the SQLite folder and `expected-schema.ts`).
- Relates to: ADR-001 (SQLite vector scan, supervisor and gateway child), ADR-003 (toolchain split), ADR-004 (same boot-failure rule: a bad state exits 70 before listening), commits `cb9c671` (migrations as code), `2b96c7b` (migrate once and the child handshake), `2a28cd2` and `e3d5bb4` (zod at the edges, not part of this decision)

## Decision

1. **The schema per engine is TypeScript.** `tools/migrations/sqlite/schema.ts` and `tools/migrations/pg/schema.ts` define the tables the gateway owns (`app_meta`, `vectors`). `tools/migrations/<engine>/history.ts` describes the migrator's own `schema_migrations` table only so the schema gate checks it. The migrator creates that table itself (`apps/api-gateway/src/db/migrator/migrate.ts`); drizzle does not.
2. **Exact dev dependencies of the migrations package only.** `drizzle-orm` 0.45.4 and `drizzle-kit` 0.31.11 come from the pnpm catalog (`pnpm-workspace.yaml`, lines 41-42) and are `devDependencies` of `@lan-solution-template/migrations` (`tools/migrations/package.json`). `grep -rln drizzle --include=package.json . --exclude-dir=node_modules --exclude-dir=.git` lists that one file (2026-11-30).
3. **The build generates the artifacts.** `pnpm nx run migrations:generate` runs `bun generate.ts`. For each engine, drizzle-kit generate runs on a scratch copy of the committed journal (`tools/migrations/<engine>/drizzle`). The generator writes into `apps/api-gateway/src/db/migrations/`:
   - `<engine>/NNNN_init.sql`, the SQL of each migration;
   - `<engine>/manifest.ts`, one entry per migration with `version`, `name`, `sha256` (computed by the generator, not typed by hand) and `sql`;
   - `expected-schema.ts`, one descriptor for both engines, built from the same column definitions as the schema files.

   The journal and the drizzle snapshots go back to `tools/migrations/<engine>/drizzle`.
4. **Drift gate.** `pnpm nx run migrations:generate:check` runs `bash check.sh`: it regenerates into a `mktemp -d` scratch root and runs `git diff --no-index --exit-code` on the five generated paths (the two journals, the two generated folders and `expected-schema.ts`). The migrations project's `test:static` depends on it, so `pnpm run test:static` runs it.
5. **The journal never reaches the gateway.** The drizzle `meta/` folders exist only under `tools/migrations/<engine>/drizzle`. `apps/api-gateway/src/db/migrations/sqlite` and `.../pg` hold only `.sql` and `manifest.ts` (`ls`, 2026-11-30).
6. **The compiled binary has no drizzle.** After `pnpm nx run api-gateway:build` (exit 0), `strings dist/api-gateway | grep -ci drizzle` prints `0` (2026-11-30).
7. **The SQL runs through the in-house migrator.** `apps/api-gateway/src/db/migrator/migrate.ts` checks each file's sha256 against the manifest, creates `schema_migrations` if absent, and applies each pending file in its own transaction.
8. **Strategy per engine.** `MigrationRunner` has one implementation, `SqliteMigrationRunner` (the PostgreSQL one was removed on 2026-12-03). The injectable `MigrationRunners` (`apps/api-gateway/src/db/migration-runner.ts`) picks it by `config.db.engine`, the same key that picks the `DbAdapter`. The generic steps (`migrate`, `verifyHistory`, `checkSchema`) are shared.
9. **Who migrates.**
   - **The supervisor, once, before it spawns the child.** `SuperviseCommand` in `apps/api-gateway/src/command/supervise.command.ts` calls `DbMigrationService.migrate` (`db/db-migration.service.ts`): connect, prepare, migrate under the engine's exclusive lock, run the schema gate, upsert `app_meta.runtime_version`, close. Any failure exits 70 before `runSupervisor` starts.
   - **The gateway child only connects and verifies.** `GatewayCommand` calls `DbChildService.openVerified` (`db/db-child.service.ts`), which runs `verify`: a read-only check that the last applied row (version and checksum) equals the last migration this build ships. "Not migrated" (no history table or no row), "older", "newer" and "different checksum" each throw a `DatabaseError`; `fail()` prints one `db: <message>` line and exits 70 before any `listen`. Then the read-only schema gate runs. The child never writes `app_meta`. The engine is selected by a lookup table, not by branches: engine strategies (`db/*-engine.strategy.ts`) in `db-open.factory.ts` and `RUNNERS` in `migration-runner.ts`, both `Record`s keyed by `config.db.engine`, so an engine without an entry fails type-check. The child creates and changes nothing on disk (see the note below).

## Why

- **A restart of the child must not re-run migrations.** The supervisor restarts the child on a crash, a planned restart or a renewed leaf. If the child migrated, each restart would repeat schema work and would depend on migration success.
- **A service that cannot trust its database dies instead of becoming a zombie.** Before `2b96c7b` the child migrated forward on its own boot, so an older database was upgraded by a child process with no decision by the supervisor. Now a database that is not exactly the one this build expects exits 70 with one line, and nothing listens.
- **Migration and runtime roles can be separated later.** Today one `db` block and one role run both steps. The split is possible because only the supervisor migrates. It is not implemented.

## Alternatives considered

- **TypeORM.** Its migrations are `.ts` files; SQL-only output is an open request in its tracker (task brief, not checked here); pgvector types exist (not measured here; PostgreSQL is no longer a target). No measured path under `bun build --compile` in this repository. Not used.
- **Prisma.** Vector support comes through an extension package that was seen only in release notes (not measured here). No measured path under compile. Not used.
- **Drizzle at runtime.** Rejected: the binary would import a dev dependency, which breaks decision 2. SQLite has no vector support there either (ADR-001).
- **Hand-written SQL and a hand-written sha256 (the state before `cb9c671`).** Rejected: the column types were written twice (SQL and the gate), and the checksums were typed by hand.

## Risks

- A schema change without regenerating fails only when the gate runs: `test:static` (pre-push runs it) or `generate:check` by hand.
- `drizzle-kit` can print an error and still exit 0 (seen while building; the comment in `tools/migrations/generate.ts` says ENOENT). The generator therefore scans drizzle's output for `ENOENT` or `Error` and fails on a match. That scan is a text match, so a different error wording would pass it.
- A database created by a build before `cb9c671` exits 70 on the checksum, because the shipped `0001` text changed. The fix is to delete the data file. Nobody consumes this template yet (`AGENTS.md`), so no migration path was written.
- The Drizzle issue about `bun build --compile` with drizzle-kit is open (drizzle-orm #5122 per the task brief; not checked here). The mitigation is that drizzle-kit is not in the compiled graph (the `strings` count above).
- The SQLite nearest-k scan stays TypeScript (ADR-001, Known limits).

## When to revisit

- drizzle-orm or drizzle-kit moves off the exact pins.
- A runtime feature needs a dialect construct the generator cannot express (the removed pg `vector` column was a `customType` for this reason).
- The migration role and the runtime role are split, or a second process needs to migrate.
- Upstream closes #5122, or drizzle-kit starts returning a non-zero exit on every error (then the output scan can go).
- A rollback policy is wanted. Today the only answer to a changed applied migration is exit 70.

## Not verified

- The `older` branch of the child handshake (`verifyHistory`, applied version below the shipped one): no test.
- The child creates and changes nothing on disk: it never calls `ensureDataDirs` and opens the SQLite file with `create: false`, so a missing file or data directory exits 70 with `database file does not exist (not migrated)`. Test: the gateway child on a base with no data directory exits 70 and creates nothing. The Windows behaviour of `ensureDataDirs` (`chmodSync` with 0700 on every platform) is not verified.
- The bundle input list of `api-gateway:build`: the `0` count above comes from `strings` on the binary only. No metafile was produced.
- A database created by an older build: the exit 70 on the checksum was not run here.
- drizzle-kit and the generator on platforms other than macOS arm64.
- The PostgreSQL handshake path was covered only by the supervised pg suite; it is removed from the tree and readable at commit `436bd44`.
- TypeORM and Prisma capabilities listed above: not measured in this repository.
