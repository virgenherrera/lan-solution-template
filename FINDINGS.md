# FINDINGS: harvested from the pre-reset tree

Source: git tag `archive/pre-bun-reset` (all paths below are relative to that tag; read with `git show archive/pre-bun-reset:<path>`).
Harvested by 5 read-only explorers; the orchestrator re-checked the claims marked [R] against the code. Everything else is as reported by explorers, not re-run.
Status legend: **V** verified in code (seen in source) | **D** documented only | **NV** not verified | **X** contradicted (doc vs code).
This file is the only knowledge carried into the greenfield tree. Nothing here is a requirement until a new doc adopts it with evidence.

## 1. Product intent (D, consistent across SRS and requirements)

- A LAN-first template: one host serves one Angular SPA (PWA) and a Nest API over HTTPS; no Internet needed.
- Desktop shell (Tauri) starts the backend as a sidecar and shows the SPA; a second path installs it as a service-like binary.
- Out of scope: business apps, cloud, multi-tenant, default LLM, code-signing certificates.
- Auth and roles (public, employee, admin, dev-only self-destructing admin) and first-run admin setup were specified but **never built** (V: no code in `apps/**`).
- `docs/vision.md` (per-device delivery, micro-frontends) was an unapproved proposal: dropped.

## 2. Behaviors worth reproducing

### 2.1 One binary, role by argv (V [R])
- No args = supervisor; `--service <id>` = that service; `--generate-certs` = TLS generator then exit; anything else rejected with exit 2. Reads no env. (`libs/service-registry/src/dispatcher.ts:28-58`)
- Exit codes: 0 ok, 1 startup failed, 2 argument rejected. (`libs/service-registry/src/constants/exit-code.ts:2-9`)
- Supervisor = Nest `createApplicationContext` (no HTTP). Gateway = `NestFactory.create` with `NodeAdapter` (ADR-013 D1 said otherwise: X).

### 2.2 Supervisor and children (V [R])
- Child spawn: `spawn(process.execPath, ['--service', id, '--web', 'ipc'], { shell:false, stdio:['ignore','ignore','inherit','ipc'], serialization:'advanced', detached: POSIX })`. (`apps/sea-runtime/src/services/child-spawner.ts:21-27`)
- Child stdout is discarded so supervisor stdout stays a pure event channel; child logs go through inherited stderr.
- IPC control messages: child sends `{kind:'ready'}`; supervisor sends `{kind:'state',state}` and `{kind:'shutdown'}`. Child also closes on IPC `disconnect`.
- Restart policy: ready timeout 30 s (then SIGKILL, counts against budget); backoff min(1000*2^n, 30000) ms with 20 % jitter; max 5 restarts per 300 s; 60 s stable run resets; then `failed`; graceful stop 10 s. (`libs/service-registry/src/schemas/supervisor-config.ts:7-24`, `service-lifecycle.ts`)
- Aggregate state: stopping wins; failed with none ready = error; failed with some ready or any restarting = degraded; all ready = ready; else starting. Aggregate `error` makes the supervisor shut down with exit 1.
- Stop order is reverse start order; POSIX kills the process group (`process.kill(-pid,'SIGKILL')`); Windows uses `taskkill /pid /T /F` and the code itself says NOT VERIFIED.
- Dev mode (`!isSea()`) spawns **nothing**; this is why dev needed a SEA build (`supervisor.service.ts:32-35`). The new design must not have this.
- Known gaps (V): a crashed child's descendants are not swept; services start in a sync loop without waiting for ready.

### 2.3 Sidecar protocol (V [R], matches Tauri side)
- Supervisor stdout: one JSON line per aggregate state change: `{kind:'status', state: starting|ready|degraded|error|stopping, services:[{id,status,pid?,restarts?}]}`. Only on change.
- Supervisor stdin: JSON lines; the only command is `{kind:'shutdown'}`; invalid lines logged and dropped; **stdin EOF = shutdown** (gotcha: launching with a closed stdin exits immediately).
- All logs to stderr for the sidecar target.
- Tauri host: spawns `sea-runtime` with no args, pre-binds the HTTPS/HTTP ports (busy = error state, no spawn), reads status lines, on stop snapshots descendants (`ps`), writes shutdown, waits 10 s, kills survivors. No auto-restart on crash. Only macOS arm64 ever ran; Windows/Linux branches never executed. (`apps/desktop/src-tauri/src/sidecar.rs`, `platform.rs`)

### 2.4 Config and paths (V)
- Base dir = `dirname(execPath)` when packaged, `cwd` in dev; layout `<base>/{config,data,logs,certs}`. (`libs/shared-core/src/paths.ts:21-35`) The `isSea()` switch must become a runtime-neutral rule.
- `config/config.json`: strict Zod 4, no defaults, never created by the app, missing/invalid stops startup, deep-frozen, read once. No `.env`, no env reads, no secrets in argv. Blocks: `db` (discriminated on `engine`: sqlite or pg), `net` (`bind`, `httpsPort`, `httpPort`, must differ), `tls.extraNames`.
- Dirs 0700, secret files 0600 (POSIX). Windows ACL recipe: NV.
- pg password lives in a file under `dataDir`, not in config. SQLite file name is a plain file name (no separators).

### 2.5 Persistence (V)
- Two adapters behind one `DbAdapter` port (`run/all/transaction/vector/introspect`, `?` placeholders): SQLite default, PostgreSQL + pgvector alternative. Engine chosen by config via lazy `import()`.
- Boot order in the supervisor: config, adapter, connect, vector check, migrations, schema check, `app_meta` upsert, then spawn children. Any failure closes the DB and spawns nothing.
- drizzle-orm / drizzle-kit are **build-time only** (devDeps); the runtime applies raw SQL with an in-house migrator: table `schema_migrations(version,name,checksum,applied_at,runtime_version,duration_ms)`, sha256 per file vs manifest and vs history, one transaction per migration, split on `--> statement-breakpoint`, drift check = regenerate then `git diff --exit-code`.
- Live schema gate: compares shipped descriptor to the DB (missing table/column/index or type/nullable/pk diff = fail; extra NOT NULL column without default = fail; harmless extras tolerated). Blind to CHECK, triggers, defaults, FKs.
- Only table today: `app_meta(key,value)` on both engines.
- SQLite transactions use `BEGIN IMMEDIATE`. **pg has no advisory lock** (V [R]): two runners could race.
- Vector: **sqliteai sqlite-vector 1.1.2** (not sqlite-vec). Needs a real file for `loadExtension`, so the lib is extracted to `<data>/native/<sha16>/` (0700/0600, sha256 before and after, tmp+rename). Pin table covers 7 platforms (darwin arm64/x64, linux glibc+musl arm64/x64, win32-x64); win32-arm64 unavailable. No silent non-vector fallback (`VectorUnavailableError`). `vector_init` once per connection per collection. pg tries `CREATE EXTENSION vector` and diagnoses permission failures.
- Gotchas: node:sqlite binds JS numbers as REAL, so `k` is inlined in `vector_full_scan`; glibc vs musl detected via `process.report`.

### 2.6 HTTPS gateway and PWA (V)
- HTTPS gateway is the single public entry. Plain HTTP listener only answers 308 to HTTPS for hosts in the leaf SAN (origin-form URL), else 400; non GET/HEAD = 405; Host never echoed.
- Static serving rules to keep: GET/HEAD only; exact file match else `index.html` for extension-less non-`/api` paths; missing file with extension = real 404; hashed `-XXXXXXXX.ext` = immutable 1 y; `index.html`, `ngsw-worker.js`, `ngsw.json`, manifest = no-cache; MIME from extension table. These match KT sections 4 and 7.
- Old mechanism (drop): supervisor loaded web files from SEA assets, sent one IPC message of `Uint8Array`s on every spawn, gateway waited 10 s for it. Hand-written `web-handler.ts` / `web-bundle.ts` were already flagged as debt; IPC schema was duplicated with a looser path rule on one side (X).
- `GET /api/health`: terminus report; `state` always, `memory`/`db` by query flag. The memory indicator is a hard-coded `42` (V [R]): do not carry over.
- PWA: service worker only outside dev mode; ngsw `navigationUrls` exclude `/api/**`; Angular calls relative `/api` only. Dev: `ng serve` on 4200 proxies `/api` to the HTTPS gateway with `secure:true`, trusting the CA via `NODE_EXTRA_CA_CERTS`.
- Research (D): service workers need a secure context; a public CA cannot issue for private IPs or `.local`; so a private CA is the only route. Emulator-level only (Android 15 Chrome 124, iOS 18.5 Safari register the SW after CA install). Real phones, Add to Home Screen, IP change: NV.

### 2.7 TLS (V)
- CA and leaf from `node:crypto` only (EC P-256, SHA-256, hand-written DER/X.509; serial = `0x01` + 15 random bytes because a leading `0x00` broke the parser). CA 10 y, leaf 397 d.
- SAN = localhost, 127.0.0.1, ::1, hostname if DNS-valid, non-internal IPv4, `tls.extraNames`; interface IPv6 excluded (rotating).
- Generator: CA created only if both `ca.crt` and `ca.key` are absent, never replaced; one present = error; leaf reissued on missing/broken/foreign/key mismatch/SAN diff/under 30 d. Gateway only reads `ca.crt`, `leaf.crt`, `leaf.key`, validates, never writes, never reads `ca.key`. Never `rejectUnauthorized=false`.
- Contract: `--generate-certs` prints `CA SHA-256 <fp>`; the macOS pkg postinstall parses it with `sed`.
- Known weak spots: predictable temp name `<file>.<pid>.tmp`; leaf.key written before leaf.crt (crash leaves mismatch; next run repairs).
- `trust-ca`: macOS `security add-trusted-cert` (login keychain), Windows `certutil -user -addstore Root`, Linux prints manual steps; refuses non-CA input. Store changes never run in CI.

### 2.8 Desktop shell (V, macOS arm64 only)
- WebView loads `https://127.0.0.1:<port>/` after a static splash; no capabilities (no IPC to the page); navigation filter allows only the splash and that origin; new windows denied; close hides to tray; Quit kills the tree; single-instance plugin first; autostart LaunchAgent; wdio feature gated behind a cargo feature.
- Tray "Trust CA": refuses symlinks, over 64 KiB, private keys, non-CA; shows SHA-256; trusts a staged 0600 copy; never reads `ca.key`.
- Tauri refuses to spawn a sidecar when `current_exe` crosses a symlink (D).
- macOS installer: `.pkg` (no `.app`, because adding files to a signed `.app` breaks the seal), default `/usr/local/lan-solution`; postinstall runs `--generate-certs` as the console user and records `.installer/ca.sha256`; optional trust package (off by default); uninstall untrusts before removing certs. Never installed, scripts never run as root, unsigned: **NV**.

### 2.9 Tests that existed
- One APP suite: `apps/api-gateway/test/health/get-health.spec.ts` (8 Jest + Supertest cases on `/api/health`, real SQLite in a temp cwd, no port). Jest ESM needs `--experimental-vm-modules`.
- One desktop e2e (WebdriverIO, embedded driver, mocha) asserting sidecar start, splash then navigate, navigation blocks.
- Black-box smoke commands on the packaged binary (`smoke-sea`: bad selectors, same-exe child, TLS modes, 308/400, `app_meta`, SIGKILL restart, no `node` artifact; `smoke-pg` against a pgvector Docker image; `smoke-dev`). These are the best behavioral spec the old tree has; their check lists should inform the new E2E suite.
- Nothing tests the supervisor, web handler, redirect, TLS, migrator, or pg in isolation. web-angular and libs only ran `tsc --noEmit`.
- Test-double decisions (D): real SQLite file and real pg container; `node:fs` spy and wdio `addTauriApi` failure cause are NV.

## 3. Bun gate: risks that need evidence (all NV, from S4)

Nothing in the old tree says whether these work under Bun. The spike must test each, in this order of risk:

1. `sqlite-vector` via `loadExtension` on macOS. (`bun:sqlite` on macOS uses Apple's SQLite, which cannot load extensions unless a custom SQLite is set.) Also the REAL-binding gotcha and `process.report` for glibc/musl.
2. `pg` 8.23.1 (pure JS, no native addon per V) and Drizzle build-time tooling inside or beside the binary.
3. Self-spawn: `spawn(process.execPath, ...)` with `serialization:'advanced'` IPC, `detached` process groups, `process.kill(-pid)`, `disconnect` event.
4. Nest 12 `NodeAdapter` (`@nestjs/platform-node`), HTTPS options, `emitDecoratorMetadata` in the compiled binary, class names kept (old build needed `keep_classnames`: DI by class, nestjs-zod, Reflector).
5. `node:crypto` `X509Certificate` (`checkPrivateKey`, `verify`, `fingerprint256`, `subjectAltName`) and `sign` with `dsaEncoding: der`, used by the TLS code.
6. Embedded assets (`Bun.embeddedFiles`) with nested and duplicate basenames (KT section 4).
7. Whether a Bun binary needs ad-hoc codesign on macOS arm64 (old SEA binary was killed at start without it) and whether Linux needs `libatomic`.
8. Tauri sidecar naming (`binaries/<name>-<target-triple>`) and the stdout/stdin contract above.

## 4. Drop list (SEA/Node specific or defective)

- `node:sea` coupling: **11 files** [R] (`sea-runtime`: `web/web-bundle.ts`, `persistence/asset-source.ts`, `modules/persistence.module.ts`, `services/supervisor.service.ts`, `services/web-bundle.service.ts`, `supervisor/service-routes-source.ts`; `shared-core`: `tls/certs-command.ts`, `db/sqlite/vector.ts`, `paths.ts`, `services/app-paths.service.ts`; `tools/rspack/nest.config.ts`).
- Build chain: `node --build-sea` + SEA config literals, two-stage build (nest build then rspack into `sea-app.mjs`), `createRequire` banner, `node-engine` check (engines `>=26.13.0 <27`), sea-assets/sea-target/sea-dependencies services, dependency classification by `nx show project`.
- `tools-cli` has 17 commands; the 6 `sea/*` services and `compile-sea` exist only for SEA. Keep the ideas of `generate-certs`, `trust-ca`, `db-parity`, `installer-build`, `verify-platform`, `e2e-desktop`, `stage-sidecar`, `pack-migrations`, smoke checks; drop `RepoRoot`-from-argv, `test-filter` (filters never consumed), and the rebuild-before-run pattern.
- Web delivery over IPC and the hand-written static handler.
- Hard-coded memory indicator (`DUMMY_MB = 42`).
- Dev mode that spawns nothing.
- Old docs: SRS text still describing `ServeStaticModule`, `drizzle-orm/node-sqlite`, `start:dev`/`start:prod`, `tools/scripts/*.ts` paths.

## 5. Nx as it was (why the user wants it replaced)

- No `project.json` anywhere; targets were `package.json` scripts; `nx.json` had no plugins. `targetDefaults`: `build` depends on `^build`, `test` on `build`, `package` on `test`; cache only on build/test/lint.
- `pnpm tools` rebuilt `tools-cli` on every call; `dev:gateway` ran `nx build api-gateway` first; desktop scripts needed `tools-cli:build` and `sea-runtime:package` first. Running the project required builds.
- Lockstep versioning through a custom Nx `VersionActions` module writing `package.json`, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`; branch prefix (`major/`, `minor/`, `fix/`) sets the bump; `docs/` and `chore/` exempt. Worth keeping the idea.
- Supply chain (V): exact pins via pnpm catalogs, `savePrefix ''`, `minimumReleaseAge 1440`, `strictDepBuilds`, explicit `allowBuilds`; `pnpm audit --audit-level=high` fail-closed; pnpm 12.16.1 pinned; Brotli banned.

## 6. Drift catalogue (lessons, not content)

Verified contradictions between docs and code; all carried **no** doc forward:
- ADR-002: child stdio and "anything else exits 2" vs code (`ignore/ignore/inherit/ipc`; unknown options ignored).
- ADR-003: config root chain and per-key defaults vs code (neither exists).
- ADR-007: "pg not declared" vs a full pg adapter; absolute SQLite path forbidden vs adapter accepting it.
- ADR-013: `createApplicationContext` in every process (gateway is `NestFactory.create`); `EXIT_CODE` covers 130 (code has 0/1/2).
- ADR-001 / CHORE: explicit Tauri CSP vs `csp: null` in `tauri.conf.json`.
- Docs cite `tools/scripts/*.ts` that moved into `apps/tools-cli`.
- Playwright declared mandatory for Angular, but `test:dynamic` was an `echo`; vitest devDeps with no tests.
- `@types/node` 24 vs engines Node 26; Tauri minimum 2.12.5 vs catalog 2.12.4; `dangerouslyAllowAllBuilds:false` required but absent.
- Misleading code comments (web flag "Deprecated" but load-bearing; "supervisor answers on its status endpoint"; "not ready in time = error" vs kill and restart).

Root cause to avoid: docs written as intent and never re-checked against code. New rule: a claim in docs exists only with evidence and a test or command that reproduces it.

## 7. Not verified anywhere (carry as open)

- Windows and Linux paths (taskkill, trust, installers, WebKitGTK); real x64; second service; every measured number (binary sizes, restart delays, RSS) is macOS arm64 only and doc-only.
- Real phones, A2HS, IP change for the PWA.
- `.pkg` install, root postinstall execution, code signing.
- ADR-010 first-run admin: design only.
- Whether Nx cached `package` correctly; Nx Cloud off was not checked.
