<!-- toon-meta
fmt: TOON
doc: docs/architecture/adr/ADR-007-persistence-system.md
title: "ADR-007 Persistence system"
type: architecture
summary: "Strict engine-keyed config, one base directory (cwd in dev, executable directory in prod), lazy engine loading, engine-keyed migrations."
ids[0]:
related[7]: docs/architecture/adr/ADR-003-config-and-db-strategy.md,docs/architecture/adr/ADR-004-drizzle-build-time-migrations.md,docs/architecture/adr/ADR-005-live-schema-validation.md,docs/backlog/persistence-system.md,docs/requirements/04-configuration.md,docs/requirements/05-persistence.md,docs/requirements/amendments-2026-10-30.md
status: current
updated: 2026-11-09
-->

# ADR-007: Persistence system

[Overview](../overview.md) | [Roadmap](../../roadmap/PROPOSAL.md) | [ADR-004](ADR-004-drizzle-build-time-migrations.md) | [ADR-005](ADR-005-live-schema-validation.md) | [Persistence system backlog](../../backlog/persistence-system.md) | [Amendments 2026-10-30](../../requirements/amendments-2026-10-30.md)

## Navigation

- [Status](#status)
- [Context](#context)
- [Decision](#decision)
- [Options rejected](#options-rejected)
- [Consequences](#consequences)
- [Not verified](#not-verified)
- [Implementation status](#implementation-status)

## Status

Accepted for the design, 2026-11-03. The human asked for the direction and decided the base directory rule. The other details below are agent proposals. The code is implemented in PR #17 (merged). The slices are on the [backlog page](../../backlog/persistence-system.md).

Update 2026-11-03: the lazy loading is `createDbAdapter` in `libs/shared-core/src/db/factory.ts`: an async function with a literal `import()`. In `sea-runtime`, `PersistenceService` calls it in `onModuleInit` with the injected `DbConfig` namespace and `AppPathsService`; no consumer reads the whole config. In `api-gateway`, `DatabaseService` does the same in `onModuleInit` and closes in `onApplicationShutdown`; `main` calls `app.init()` before `listen`, so a database failure is not reported as a listen failure. Providers are classes injected by class, with no Symbol tokens.

## Context

The human asked for a tightly bounded persistence system. In the human's words, if something is not validated, "boom, it blows up". The config is validated with Zod, and the database answers a handshake.

The human also said the config "ALWAYS BLOWS UP if it is invalid or missing" (translated from Spanish; src: [amendments](../../requirements/amendments-2026-10-30.md)). The cases are: a config that names sqlite and pg, a half config, or one engine and nothing else. That rule allows lazy loading of the selected engine, so both engines are not loaded in memory.

Facts found before this decision:

- `paths.ts` resolves the root through a chain. It is replaced by one base directory (see below).
- `ensureConfigFile` in `config.ts` creates the file when it is absent.
- `z.object` strips unknown keys.
- The barrel `libs/shared-core/src/index.ts` re-exports `sqlite-adapter`, so any import of the barrel pulls the engine in.

## Decision

### Strict config: one engine or nothing

The config is a discriminated union on `engine`. Each variant is a strict object.

```ts
z.discriminatedUnion('engine', [
  z.strictObject({ engine: z.literal('sqlite'), sqlite: /* sqlite block */ }),
])
```

- No `.default`, no `.prefault`, no `superRefine`.
- The union has one variant today (sqlite). PostgreSQL is TBD and joins as one more variant later. No pg config block exists in this work.
- Probe on zod 4.6.7: all of these fail. A missing engine block. Extra keys. Both blocks. An unknown engine. An empty object. `null`.
- `sqlite.file` is a plain file name: `z.string().regex(/^(?!\.+$)[\w.-]+$/)`. A path separator, an absolute path or `..` fails, so the database cannot leave the data directory. It is a regex, not a `refine`.
- The pg variant is not declared yet. A declared variant would make an `engine: "pg"` config valid while the runtime still has no adapter for it. Until PG is in scope, `engine: "pg"` fails with `Invalid discriminator value. Expected 'sqlite'`.

### Always throws, never auto-created

- A missing config file throws. An invalid config throws.
- The `ensureConfigFile` auto-create path is removed. The code never writes a config on its own.
- The installer assistant will create the valid `config.json`. Where and how is TBD until the installer work ([OQ24](../../roadmap/PROPOSAL.md#open-questions)).
- A service or a migration script that needs the database throws without a valid config.
- JSON text is parsed inside the zod pipeline with one helper, `jsonText(schema)` in `service-registry`: `z.string().transform(JSON.parse in try/catch, addIssue).pipe(schema)`. A JSON error and a schema error come out of the same `safeParse`, so `loadConfig` has one error path. `JSON.parse` appears nowhere else in the repo code.

### Lazy engine selection

The database provider is an async `useFactory`. It reads the validated config. It then runs `await import()` of the selected engine only.

Measured on rspack 2.3.0 and Node 26.13:

- Only the selected engine module is evaluated.
- Heap grows about 5 MB for each 5 MB engine that is loaded.
- Both engines stay in the single-file SEA blob (one file, 10.4 MiB). Lazy loading saves memory, not binary size.
- The `import()` argument must be a literal, or a ternary of literals, so the bundler sees every target.
- `LazyModuleLoader` is not used.
- `LimitChunkCountPlugin(1)` inlines the `import()` targets into the one file.
- Node SEA cannot `import()` file-system modules unless `useVfs` is set. `useVfs` excludes `useCodeCache`. So the engines stay bundled and the code cache option is kept.

### Barrel split of shared-core

The root of `libs/shared-core` stops re-exporting `sqlite-adapter` and `sqlite-vector`. Engine code lives behind a subpath export. `SqliteVector` moves into the sqlite engine. A consumer of the root cannot pull an engine in by accident.

### Engine-keyed migration assets

Migration assets move to `db-migrations/<engine>/...`. Only `sqlite` exists. No pg folder is created. [REQ-DB-03](../../requirements/05-persistence.md) already says each engine keeps its own schemas and migrations.

### One base directory

Decided by the human (2026-11-03, [OQ23](../../roadmap/PROPOSAL.md#open-questions)). The human said: "the only thing that changes between dev and prod is the CWD in dev (whatever pnpm says) and, in built/prod/deploy, the installPath that the install assistant defined" (translated from Spanish; src: [OQ23](../../roadmap/PROPOSAL.md#open-questions) and [amendments](../../requirements/amendments-2026-10-30.md)).

One parameter changes between dev and prod: the base directory.

| Run | Base directory |
|---|---|
| Dev | `process.cwd()`, whatever pnpm gives |
| Built, prod, deploy | the install path: the directory of the executable, defined by the installer assistant |

Under the base directory the layout is identical in dev and prod:

- `config/config.json`
- `data/`
- `logs/`
- `certs/`

Rules:

- There is no `--root` flag, no `APP_HOME`, no marker file, no OS default root, no `.local/` folder and no `dev:config` script.
- `config/config.json` MUST exist. A missing file throws. Nothing creates it.
- A `config.example.json` documents the file. A developer copies it to `<cwd>/config/config.json`. The human said: "an .example file would be enough (no scripts, only documenting that this file MUST exist and letting it blow up otherwise)" (translated from Spanish; src: not verified).
- The packaged smoke writes a valid config into its scratch base directory before it starts the binary.

Why:

- Occam: one parameter changes, the rest is equal. Fewer switches means fewer states to test and to explain.
- Professional layouts do the same: a program finds its config, data and logs relative to one base.

Consequence, stated plainly:

- In dev, each app started with its own cwd resolves its own base. `pnpm --filter` changes the cwd to the app folder.
- To share one dev base, start every app from the same cwd.

### Install path and the default copy

[REQ-CFG-05](../../requirements/04-configuration.md) said the install path holds only read-only defaults. Strict config has no defaults. So the shipped `config.default.json` copy path is removed. The install path is now the base directory. The installer assistant creates `config/config.json` there ([OQ24](../../roadmap/PROPOSAL.md#open-questions)). The removal needed a requirement text change. It is an amendment approved on 2026-11-03 in [Amendments 2026-10-30](../../requirements/amendments-2026-10-30.md#approved-amendment-req-cfg-05-no-default-config-copy). The REQ text is edited.

REQ-CFG-05 used to forbid the current working directory as an anchor. This decision uses the cwd as the dev base. The human approved that on 2026-11-03, and REQ-CFG-05 now says so.

## Options rejected

- A flat object with optional `sqlite` and `pg` blocks and a `superRefine` to check that one is set: it allows an in-between state. The human asked for one or the other, never anything in the middle.
- `.default()` or `.prefault()` on the engine or the block: a missing config would silently get a value. That is the opposite of "it blows up".
- `z.object` instead of `z.strictObject`: it strips unknown keys without an error.
- `LazyModuleLoader`: the logbook decision is not to use it. A plain async factory with `import()` gave the measured result.
- `import()` of engine files at runtime from disk: Node SEA refuses it unless `useVfs` is on, and `useVfs` excludes `useCodeCache`.
- Auto-create of the config on first start: it hides a missing install step. The installer assistant owns that step.

## Consequences

- A start without a valid config exits with an error. A developer copies `config.example.json` to `<cwd>/config/config.json` once.
- [REQ-CFG-04](../../requirements/04-configuration.md) still holds. Persistence initialization depends on the validated config through async DI.
- [REQ-DB-02](../../requirements/05-persistence.md) still holds. The engine comes from the config singleton.
- [REQ-CFG-05](../../requirements/04-configuration.md) was amended (approved on 2026-11-03) to match the removed default copy.
- Adding PostgreSQL later means: one union variant, one engine module, one more literal in the `import()` ternary, one migrations folder.
- The schema gate of [ADR-005](ADR-005-live-schema-validation.md) and the migrator of [ADR-004](ADR-004-drizzle-build-time-migrations.md) do not change.

## Not verified

- The zod probe and the lazy-load measurements come from the task logbook, taken on a scratch setup. They were not re-run for this page.
- That the heap and blob numbers hold on other Node versions, on other rspack versions, or on Windows.
- That `process.cwd()` is the same for every app in a dev run: it depends on how pnpm starts each app.
- How the installer assistant defines the install path and creates `config/config.json` there, and with which tool: TBD.
- Any PostgreSQL behavior: no pg engine, driver or config block exists in this work.

## Implementation status

[Back to navigation](#navigation)

Audit of 2026-11-09 against `main` at `cfec959`. The decision text above is kept as the record. This table says what the code does today.

| Decision | Decision status | Implementation | Check | Evidence | Gap |
|---|---|---|---|---|---|
| Strict engine-keyed discriminated union config | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:17-39,60` | none |
| Only sqlite variant; pg variant not declared yet | Accepted for the design | Outdated | adjudicated | `libs/shared-core/src/config.ts:17`, `libs/shared-core/src/config.ts:28`, `libs/shared-core/src/config.ts:29` | config.ts declares an engine 'pg' variant with a pg block; ADR says it is not declared. Superseded by POC-6 (ADR text stale) |
| No default, prefault or superRefine in db union | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:17-39` | none |
| sqlite.file plain file name regex | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:11-13,22` | none |
| Missing or invalid config always throws | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:77-85` | none |
| ensureConfigFile auto-create removed | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:76-81` | none |
| One jsonText helper; JSON.parse nowhere else | Accepted for the design | Partial | confirmed | `libs/service-registry/src/json-text.ts:4-14`, `libs/shared-core/src/config.ts:83` | Library code uses jsonText only, but tools scripts still call JSON.parse: tools/scripts/version-check.ts:17, installer-macos.ts:27, release-version-actions.ts:86, verify-platform.ts:110 (also Rust serde_json in sidecar.rs). ADR says nowhere else in repo code. |
| Lazy engine selection via literal import() | Accepted for the design | Implemented | single source | `libs/shared-core/src/db/factory.ts:21-35`, `apps/sea-runtime/src/services/persistence.service.ts:25,41-49`, `apps/api-gateway/src/database/database.module.ts:37-43` | none |
| Engines stay bundled, useVfs off, code cache kept | Accepted for the design | Implemented | single source | `libs/service-registry/src/schemas/assembler-config.ts:9`, `apps/tools-cli/src/sea/sea-bundler.service.ts:115` | none |
| Barrel split: root excludes engine code, subpath export | Accepted for the design | Implemented | single source | `libs/shared-core/src/index.ts:1-14`, `libs/shared-core/package.json:11-14` | none |
| Engine-keyed migration assets db-migrations/<engine> | Accepted for the design | Implemented | single source | `apps/tools-cli/src/commands/pack-migrations.command.ts:8-9`, `libs/db-migrations/sqlite/migrations/0000_create_app_meta.sql:1`, `libs/db-migrations/pg/migrations/0000_create_app_meta.sql:1` | none |
| One base directory: cwd in dev, exe dir in prod | Accepted for the design | Implemented | confirmed | `libs/shared-core/src/paths.ts:21-35` | none |
| Layout config/ data/ logs/ certs/ identical in dev and prod | Accepted for the design | Implemented | single source | `libs/shared-core/src/paths.ts:26-34` | none |
| No --root, APP_HOME, marker file, .local or dev:config | Accepted for the design | Implemented | single source | `libs/shared-core/src/paths.ts:21-23` | none |
| config.example.json documents the required file | Accepted for the design | Implemented | single source | `libs/shared-core/config.example.json:1`, `libs/shared-core/src/config.ts:80` | none |
| Packaged smoke writes valid config into scratch base | Accepted for the design | Implemented | confirmed | `apps/tools-cli/src/commands/smoke-sea.command.ts:398-399`, `apps/tools-cli/src/commands/smoke-pg.command.ts:456` | none |
| Installer assistant creates config/config.json | Accepted for the design | Partial | adjudicated | `apps/desktop/installer/macos/scripts/postinstall:40`, `apps/desktop/installer/macos/scripts/postinstall:49` | macOS only; no Windows or Linux installer |
| Shipped config.default.json copy path removed | Accepted for the design | Implemented | single source | `libs/shared-core/src/config.ts:76-81` | none |
| Services open DB in onModuleInit; app.init before listen | Accepted for the design | Implemented | single source | `apps/api-gateway/src/main.ts:46`, `apps/api-gateway/src/database/database.module.ts:37-43` | none |
