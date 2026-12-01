# Architecture overview

[Home](../../README.md) | [Docs](../README.md) | [ADR-001](adr/ADR-001-bun-compile-runtime.md) | [E2E strategy](../testing/e2e-strategy.md) | [Roadmap](../roadmap.md)

This page describes what exists on branch `major/bun-nx-greenfield` and nothing else. Each fact lists the command, test or path that reproduces it. Excerpts were produced on 2026-11-28 (macOS arm64, Bun 1.4.5). Planned features are in [the roadmap](../roadmap.md).

## Projects

Reproduce: `pnpm nx show projects`

```
api-gateway-e2e
api-gateway
migrations
desktop-e2e
desktop
config
tls
web
```

| Project | Path | Role |
|---|---|---|
| `api-gateway` | `apps/api-gateway` | Nest application on Bun. Serves `/api/*` and the embedded Angular assets. |
| `web` | `apps/web` | Angular application. Built into `apps/web/dist/web/browser`. |
| `migrations` | `tools/migrations` | Schema per engine as TypeScript (`sqlite/`, `pg/`) and the generator that writes the SQL, manifests and expected schema into `apps/api-gateway`. drizzle is a dev dependency of this package only ([ADR-005](adr/ADR-005-migrations-as-code.md)). |
| `api-gateway-e2e` | `tests/api-gateway` | Black-box tests against the compiled binary. |
| `desktop` | `apps/desktop` | Tauri 2 host (Rust) for the sidecar; `src-tauri/`. |
| `desktop-e2e` | `tests/desktop` | Black-box tests of the host binary and its sidecar. |
| `config` | `libs/config` | Config contract: zod schema, `AppConfig` type, `loadConfig`, base dir. Workspace package, no build step. |
| `tls` | `libs/tls` | Certificate code: DER, X.509, CA and leaf issuance, HTTP redirect. Workspace package, no build step. |

Layout rule: `apps/` holds runnable products, `tests/<suite>` holds black-box E2E suites, `libs/` holds reusable commons used by apps or tools (each is a workspace package whose `exports` point at its TypeScript source, so nothing needs a build step), and `tools/` holds build tools (`tools/migrations`, added with commit `cb9c671`).

## Nx targets

Reproduce, per project: `pnpm nx show project <name> --json | jq -c '.targets | to_entries[] | {t:.key, dependsOn:.value.dependsOn, cmd:.value.options.command}'`

| Project | Target | Command | dependsOn | Continuous |
|---|---|---|---|---|
| `api-gateway` | `serve` | `bun --watch src/main.ts` | none | yes |
| `api-gateway` | `build` | `bash compile.sh` | `web:build` | no |
| `api-gateway` | `test:static` | `oxlint --type-aware src/` (from `package.json`) | none | no |
| `api-gateway` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `api-gateway` | `cleanup` | `pnpm dlx rimraf@6.1.4 ../../dist/api-gateway` | none | no |
| `web` | `serve` | `ng serve --proxy-config proxy.conf.json` | none | yes |
| `web` | `build` | `ng build` | none | no |
| `web` | `test:types` | `ngc --noEmit -p tsconfig.app.json` | none | no |
| `web` | `cleanup` | `pnpm dlx rimraf@6.1.4 dist` | none | no |
| `migrations` | `generate` | `bun generate.ts` | none | no |
| `migrations` | `generate:check` | `bash check.sh` | none | no |
| `migrations` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `migrations` | `test:static` | none (`nx:noop`) | `generate:check` | no |
| `api-gateway-e2e` | `test:e2e` | `bun test --timeout 60000 ./src/` | `api-gateway:build` | no |
| `api-gateway-e2e` | `e2e-pg` | `bun test ./src-pg/` | `api-gateway:build` | no |
| `api-gateway-e2e` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `desktop` | `test:types` | `bash scripts/desktop.sh sidecar && bash scripts/desktop.sh check` | `api-gateway:build` | no |
| `desktop` | `build` | `bash scripts/desktop.sh sidecar && bash scripts/desktop.sh build` | `api-gateway:build` | no |
| `desktop` | `cleanup` | `pnpm dlx rimraf@6.1.4 src-tauri/binaries "${TMPDIR:-/tmp}/lan-desktop-target"` | none | no |
| `desktop-e2e` | `test:e2e` | `bun test ./src/` | `desktop:build` | no |
| `desktop-e2e` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `config` | `test:static` | `oxlint --type-aware src/` (from `package.json`) | none | no |
| `config` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `tls` | `test:static` | `oxlint --type-aware src/` (from `package.json`) | none | no |
| `tls` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |

Excerpt (`api-gateway-e2e`):

```
{"t":"test:e2e","dependsOn":["api-gateway:build"],"cmd":"bun test --timeout 60000 ./src/"}
```

Running the project needs no build: `api-gateway:serve` and `web:serve` have `dependsOn: []`. Reproduce: `pnpm nx run api-gateway:serve` (see "Dev loop" below). The `api-gateway` project also lists `format` and `test:static` targets from `package.json` scripts. `test:static` is also defined by `config` and `tls`. `pnpm run test:static` exits 0 for the three projects (2026-11-30, after the review fixes); `format` was not run: not verified.

`cleanup` exists in `api-gateway`, `web` and `desktop` (the root `cleanup` runs `nx run-many -t cleanup`). `test:static` exists in `api-gateway`, `config`, `tls` and `migrations` (in `migrations` it is a no-op that depends on `generate:check`); `web`, `desktop` and the two E2E projects have none. The `cleanup` and `test:static` rows were read with `pnpm nx show project <name> --json` on 2026-11-30.

Reproduce typecheck of all projects: `pnpm run test:types` exits 0 (7 projects, run 2026-11-30 with the desktop slice, before `migrations` was added). `pnpm nx run migrations:test:types --skip-nx-cache` exits 0 (2026-11-30). A full `pnpm run test:types` after `cb9c671` was not run: not verified. The pre-push hook runs `pnpm nx run-many -t test:types --exclude=desktop` instead (no Rust compile on push); `pnpm run test:types` and `pnpm run test:doctor` still cover desktop.

## Request routing

Source: `apps/api-gateway/src/root.module.ts`, `serve-blob/serve-blob.provider.ts`, `serve-blob/serve-blob.controller.ts`. The API sits under `/api` through `RouterModule`; there is no global prefix, so the asset controller owns every other path.

| Request | Result | Test name (`tests/api-gateway/src/gateway.e2e.test.ts`) |
|---|---|---|
| `GET /api/health` | 200, `{"status":"ok"}`, JSON | GET /api/health answers 200 with JSON status ok |
| `GET /` | 200, the embedded `index.html` | GET / serves the Angular index |
| `GET /main-<hash>.js` | 200, `text/javascript`, `Cache-Control` contains `immutable` | a hashed JS asset named by the index is served as JavaScript |
| `GET /missing.js` (Accept `text/html`) | 404, not HTML | a missing asset answers 404 |
| `GET /some/route` (Accept `text/html`) | 200, the index (SPA fallback) | an unknown route with Accept text/html falls back to the index |
| `GET /api/health?db=1` | 200, `{"status":"ok","db":"ok"}` after `SELECT 1` | GET /api/health?db=1 answers ok for the database |
| `POST /api/vectors` | 201 `{id,dimensions}`; 400 on bad input, 409 on a duplicate id | a rejected insert answers 400 and leaves stored data unchanged |
| `GET /api/vectors/nearest?q=<list>&k=<n>` | 200 `{results:[{id,score}]}`, exact cosine, best first; 400 on bad input (k 1-100) | a vector inserted persists across a restart and is found nearest |
| `GET /api/nope` | 404, Nest JSON body with `statusCode` 404 | GET /api/nope answers the Nest JSON 404 |
| `GET /ngsw.json` | 200, JSON with `index` `/index.html`, `Cache-Control: no-cache` | ngsw.json is served with no-cache as valid JSON listing the index |
| `GET /ngsw-worker.js` | 200, `text/javascript`, `no-cache` | the service worker script is served as JavaScript with no-cache |
| `GET /manifest.webmanifest` | 200, `application/manifest+json`, `no-cache`; the index links it | the manifest is served as a web manifest with no-cache and is linked by the index |
| `GET /api/ngsw.json` (Accept `text/html`) | 404, not HTML, not served by serve-blob | an unknown /api path is never answered with the index |

Rules read from `serve-blob.provider.ts` (each rule names its test, or says that it has none):

- A path equal to `/api` or starting with `/api/` is not served from assets; the request goes back to the router.
- SPA fallback applies only when the last path segment has no `.` and `Accept` contains `text/html`.
- Hashed names (`-XXXXXXXX.ext`) get `public, max-age=31536000, immutable`; other assets get `no-cache`. `index.html`, `ngsw-worker.js`, `ngsw.json` and `manifest.webmanifest` always get `no-cache`.
- PWA: `apps/web` registers `ngsw-worker.js` only when `isDevMode()` is false (`app.config.ts`); `ngsw-config.json` `navigationUrls` exclude `/api/**`. Registration in a browser (and the absence of it under `web:serve`) has no test: not verified.
- Paths with a backslash, `%2f`, `%5c`, `%00`, `.` or `..` segments answer 400. Test: `a path with %s answers 400` (5 cases, `test.each`).
- `HEAD` on the index answers the GET status and headers (same `ETag` and `Content-Length`) with no body. Test: `HEAD on the index answers the GET headers with no body`.
- `If-None-Match` on the index (RFC 9110 weak comparison): `*`, an equal tag, a comma list that holds it and a weak `W/` form of it answer 304; another tag answers 200. Test: `If-None-Match with %s answers %d on the index` (5 cases, `test.each`).
- Hashed names: the rule is `-XXXXXXXX.ext` where the 8-character part has a digit or an upper-case letter, so an ordinary lower-case name such as `logo-darkmode.png` is not immutable. Code only (`serve-blob.provider.ts`): not verified by a test.
- Media types (`asset-index.ts`) now include jpeg, gif, webp, avif, woff, ttf, map, xml and wasm besides the earlier set. Code only: not verified by a test.
- Methods other than GET and HEAD on the index: only `POST` on plain HTTP is tested (405, see the TLS section); other methods on HTTPS were not measured: not verified.

Reproduce: `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`, excerpt:

```
✓ GET /api/health answers 200 with JSON status ok
✓ GET / serves the Angular index
 96 pass
 0 fail
```

## Configuration contract

Source: `libs/config/src/{app-config,load-config,base-dir}.ts`, `apps/api-gateway/config.example.json`.

| Rule | Evidence |
|---|---|
| The file is `<base>/config/config.json`, read once at startup, never created by the app. | `load-config.ts`; test: missing config exits 78, names the path on stderr and never listens |
| Schema: `net.bind` (IPv4 or IPv6 literal), `net.httpPort` and `net.httpsPort` (integers 1-65535, different), `tls.extraNames` (array of DNS names or IP literals, may be empty; a name containing `%`, an IPv6 zone id, is rejected, review finding A19). No defaults; unknown keys are rejected. | `app-config.ts`; tests: a config with an unknown key exits 78, an httpPort out of range exits 78, an httpsPort equal to httpPort exits 78, a tls.extraNames entry with an IPv6 zone id exits 78 and names the field |
| Block `db`: `{"engine":"sqlite","file":"<plain file name>"}` (discriminated on `engine`); a name with a separator is rejected. Variant `{"engine":"pg","host","port","database","user","passwordFile"}` (host = IP literal or DNS name, port 1-65535, `passwordFile` a plain file name under `<base>/data`; optional boolean `ssl`, absent means off; `ssl: true` makes the pool use `ssl: { rejectUnauthorized: true }`, so the server certificate is verified against the system CAs; example `apps/api-gateway/config.example.pg.json`). A non-loopback `host` without `ssl` sends the password and the data in clear text: a known limit, the code does not refuse it (review finding A14). | `app-config.ts`, `pg/pg.adapter.ts`; tests: a db.file with a separator exits 78 and creates no data dir; a pg config whose ssl is not a boolean exits 78 naming db.ssl. The TLS connection to PostgreSQL is not tested: not verified. |
| Block `supervisor`: `readyTimeoutMs`, `restartBackoffBaseMs`, `restartWindowMs`, `maxRestarts`, `stableResetMs`, `stopGraceMs`, `certCheckIntervalMs`; all required, no defaults, unknown keys rejected. Each `*Ms` key is an integer from 1 to 86400000; `maxRestarts` is an integer from 0 to 1000. `certCheckIntervalMs` is how often the supervisor re-checks the certificates (TLS section). | `app-config.ts`; tests: a config without the supervisor block exits 78 naming the block; `supervisor.certCheckIntervalMs (missing, a string, zero, a fraction) exits 78 and names the field` (4 cases) |
| Any read, JSON or schema failure prints one line `config: <path>: <reason>` on stderr and exits 78. | tests above |
| The environment is not read: `PORT` is ignored. | test: a PORT env different from the config is ignored |

Reproduce the exit code with the compiled binary (after `pnpm nx run api-gateway:build`), from a directory with no config:

```
$ cd "$(mktemp -d)" && cp <repo>/dist/api-gateway . && env -i ./api-gateway; echo "exit $?"
config: /private/var/folders/.../config/config.json: cannot read file (ENOENT)
exit 78
```

Example file (`apps/api-gateway/config.example.json`): `{"net":{"bind":"127.0.0.1","httpPort":3000,"httpsPort":3443},"tls":{"extraNames":[]},"db":{"engine":"sqlite","file":"app.sqlite"},"supervisor":{"readyTimeoutMs":30000,"restartBackoffBaseMs":1000,"restartWindowMs":300000,"maxRestarts":5,"stableResetMs":60000,"stopGraceMs":10000,"certCheckIntervalMs":86400000}}` (formatted over several lines in the file; the supervisor values are the numbers of the old supervisor, git tag `archive/pre-bun-reset`).

## TLS and HTTPS gateway

Source: `libs/tls/src/*`, `apps/api-gateway/src/main.ts`. `node:crypto` only (no openssl binary, no new dependency).

- Files in `<base>/certs/` (dir 0700): `ca.crt`, `ca.key`, `leaf.crt`, `leaf.key`. Private keys 0600, certificates 0644. Test: `--generate-certs` writes the files with private keys 0600 and the directory 0700.
- Key handling (review finding A01, `libs/tls/src/certs.ts`): `ensureCerts` creates the CA and the leaf and reads `ca.key`. It is called by the supervisor boot, by each certificate check of the running supervisor (every `supervisor.certCheckIntervalMs`) and by `--generate-certs`. The gateway child calls `loadCerts`, which reads `ca.crt`, `leaf.crt` and `leaf.key` and never opens `ca.key`. Test: the CA key becomes unreadable after the first boot and the supervised gateway still reaches running.
- Existing `certs`, `data` and `logs` directories are set to mode 0700 on every supervisor boot, not only when created (review findings A13 and the certs code). Test: existing data and logs directories left at mode 0755 become 0700 on boot.
- CA: EC P-256, SHA-256, 10 years (`CA_YEARS`), created when both CA files are absent and never replaced automatically. The one exception is an orphan CA private key, recovered as described below. Test: a second `--generate-certs` leaves the CA certificate byte-identical.
  - Orphan CA private key (only `ca.key`, a stop after the key was written): a new CA pair replaces it on that boot, and stderr prints `tls: orphan CA private key without a CA certificate: created a new CA pair`. Test: an orphan CA private key is recovered: a new CA pair is created, logged, and the gateway reaches running.
  - Orphan CA certificate (only `ca.crt`): exit 70 with `tls: the CA private key <path> is missing, so the CA certificate <path> cannot be recovered; move the certificate out of <dir> to create a new CA`. It is never replaced automatically. Test: an orphan CA certificate without its private key exits 70 and names the missing file as unrecoverable.
  - Expired CA (now at or after the certificate `validTo`): exit 70 with `tls: CA expired on <date> (...)`. The CA is never replaced automatically; the message says to move `ca.crt` and `ca.key` out to make a new one (review finding A20). Test: an expired CA exits 70, names its expiry date and file, and never listens. Rotation steps: [ca-rotation.md](../operations/ca-rotation.md); decision: [ADR-004](adr/ADR-004-certificate-lifecycle.md).
  - CA warning: when the CA expires within 90 days, stderr prints `tls: CA expires on <date> (<n> days left); plan the CA rotation` at boot and on every supervisor check (the repeat on later checks is code only). Test: a CA expiring in less than 90 days boots and warns on stderr with its expiry date and the days left.
  - No `nameConstraints` on the CA (known limit). The CA is never replaced while the SAN set follows `tls.extraNames`, so a name added later is covered by the leaf, not by a constraint on the CA.
- Leaf: 397 days, clamped to the CA `notAfter` (a leaf never outlives its CA), SAN = `localhost`, `127.0.0.1`, `::1`, the machine hostname when it is a valid DNS name, plus `tls.extraNames`. LAN interface addresses are not added automatically: put them in `tls.extraNames`. Reissued when absent, unreadable, not issued by the CA, not matching its key, expiring within 30 days or with a SAN that differs from the wanted names. Tests: extraNames appear in the leaf SAN; a changed extraNames reissues the leaf and keeps the CA; the served leaf is issued and signed by the generated CA. Tests: an expired leaf under a live CA is reissued and the new leaf verifies against the CA; a leaf expiring in less than 30 days is reissued; a leaf whose key does not match its certificate is reissued with a matching key; a leaf issued when the CA has 20 days left ends with the CA. A leaf that already ends with its CA is not renewed for the window.
- Renewal while the supervisor runs (review finding D2, [ADR-004](adr/ADR-004-certificate-lifecycle.md)): the supervisor runs the same check every `supervisor.certCheckIntervalMs`. A reissued leaf restarts the gateway child as a planned restart: the status line is `{"kind":"status","state":"restarting","reason":"leaf renewed",...}`, the old child gets the shutdown message, and the new child serves the new leaf. The restart budget is not touched. A failed check is logged as `supervisor: certificate check failed: <message>` and the supervisor keeps running (no test). Test: a leaf that turns near expiry while the supervisor runs is reissued by a planned restart that does not use the restart budget.
- `api-gateway --generate-certs`: loads the config, creates what is missing, prints one JSON line `{"caSha256":"<hex>","caCertPath":"...","trustCommandMacos":"security add-trusted-cert -r trustRoot -p ssl -k \"$HOME/Library/Keychains/login.keychain-db\" '<ca path>' (the path is single-quoted, with embedded single quotes escaped, review finding A21; `-p ssl` limits the trust to TLS server certificates)"}`, exits 0, opens no listener and no database. The gateway never runs the trust command (the desktop tray item Trust CA runs its own `security add-trusted-cert` call: not verified). Test: `--generate-certs` prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database. Running the trust command: not verified.
- A normal boot (the supervisor) runs the same generator after the database steps and before the child starts. The child then serves HTTPS on `net.bind:httpsPort` through Nest (`httpsOptions`) with the leaf key it loaded, and the plain server on `httpPort` after it. Tests: HTTPS `/api/health` answers 200 verified against the generated CA; HTTPS without the CA is refused (the tests never disable verification).
- Plain HTTP on `net.bind:httpPort` (`http-redirect.ts`): GET/HEAD with a Host in the leaf SAN answer 308 with `Location: https://<host>:<httpsPort><path and query>`; another Host answers 400; any other method answers 405; the Host is never echoed in a body. Tests: plain HTTP with an allowed Host answers 308 to the exact HTTPS location; with an unknown Host answers 400 and never echoes it; POST answers 405.

## Persistence

Source: `apps/api-gateway/src/db/*`, `src/vectors/vectors.controller.ts`.

- Layout: `<base>/{config,data,logs,certs}`. `data`, `logs`, `certs` are created by the supervisor at startup when missing, mode 0700; the gateway child creates nothing; `config` is never created. Test: first boot creates data, logs and certs with mode 0700 and the database file, and never config.
- `DbAdapter` is an abstract class used as the injection token. Every method is async (`run`, `all`, `transaction(fn(tx))`, `exclusive`, `prepare`, `vector.{insert,nearest,dimensions}`, `introspect`, `close`; `?` placeholders). Two implementations: `SqliteAdapter` on `bun:sqlite` (calls and transactions queue on one connection; transactions start with `BEGIN IMMEDIATE`; no extension is loaded) and `PgAdapter` on `pg` 8.23.1 (`src/db/pg/pg.adapter.ts`: a pool, `?` rewritten to `$n`, one checked-out client per transaction with `BEGIN`/`COMMIT`/`ROLLBACK`). The engine comes from `db.engine`; `pg-adapter.js` is loaded with a lazy `import()` only for `pg`.
- Vectors: Float32 BLOB in `vectors(id, e)`; nearest-k is an exact cosine scan in TypeScript (norms computed, unit length not assumed). Test: nearest ranks by cosine without assuming unit length. The scan (`nearestNow` in `sqlite/sqlite.adapter.ts`) is synchronous and O(n): it reads every row in one tick and blocks the event loop for the whole scan. This is a known limit (review finding A15, documented, not changed); no timing was measured after the review fixes. On PostgreSQL: column `e vector` without fixed dimensions (the dimension comes from the first stored vector, checked by the API as on SQLite), `ORDER BY e <=> $1::vector, id`, score = `1 - distance`; no index. Test (`src-pg`): the same vectors give the same ordering and similarity on pg and on SQLite.
- Pool clients and the vector lock (review findings A04, A05; code only, no test): on PostgreSQL a pool client is discarded after an error unless the error carries a 5-character SQLSTATE, so a socket error such as ECONNRESET or EPIPE does not return a dead client to the pool. The insert path takes `pg_advisory_xact_lock(hashtext('lan-solution-template:vectors'))` before the dimension check, so two first inserts with different dimensions cannot both pass the check. Not verified by a test.
- Migrations: the schema is TypeScript under `tools/migrations/<engine>/`; `pnpm nx run migrations:generate` writes the `.sql` files into `src/db/migrations/<engine>/`. The gateway embeds that SQL as text, so the bundler puts it in the binary. Each `src/db/migrations/<engine>/manifest.ts` holds a sha256 per file, computed by the generator (`src/db/migrations/manifest.ts` re-exports the SQLite one). PostgreSQL has its own folder and manifest (`pg/`, `PG_MIGRATIONS`) because the vector column differs. Decision and reasons: [ADR-005](adr/ADR-005-migrations-as-code.md). On PostgreSQL the whole prepare-and-migrate step runs inside `pg_advisory_lock(hashtext('lan-solution-template:migrations'))` on a dedicated connection, released in `finally`; the `vector` extension is created inside it (`CREATE EXTENSION IF NOT EXISTS vector`; a failure exits 70 with `db: cannot create the pgvector extension: ...`). History table `schema_migrations(version,name,checksum,applied_at,runtime_version,duration_ms)`; one transaction per migration; a changed applied file aborts startup. Inside each migration transaction the version is checked again and skipped when already applied (review finding A06; code only, the second-boot test below covers the normal path). Tests: a second boot applies no migration again; a tampered migration checksum exits 70 with a db line and never listens.
- Schema gate: `src/db/schema-gate.ts` compares the generated descriptor `src/db/migrations/expected-schema.ts` (both engines, built from the TypeScript schemas) with `introspect()` (PostgreSQL's reads `information_schema`) (missing table or column, or a type, nullable or pk difference, fails; extras are tolerated). No test tampers with the schema: not verified by a test.
- PostgreSQL password: read from `<base>/data/<db.passwordFile>`; a missing file, a non-regular file, an empty file or a mode other than 0600 (POSIX) exits 78 with a `config:` line before any connection. Wrong credentials or an unreachable server exit 70 with `db: <reason>`. Tests (`src-pg`): a wrong password exits 70 with one db line; a passwordFile with a loose mode exits 78 before any connection; a role that cannot create the vector extension exits 70; a tampered applied checksum exits 70 with a db line; two supervisors started together apply each migration exactly once (fails 3 of 3 runs with the lock removed; checked once by hand).
- Boot order, supervisor (`SuperviseCommand`, `DbMigrationService`): config, dirs, adapter, extension and migrations (under the lock on pg), schema gate, `app_meta` upsert of `runtime_version`, close. Then certificates and the spawn of the child.
- Boot order, gateway child (`GatewayCommand`, `DbChildService`): config, dirs, adapter, handshake (the last applied migration's version and checksum must equal the shipped ones, then the read-only schema gate), certificates (`loadCerts`), listen HTTPS, listen HTTP, `ready`. The child never migrates and never writes `app_meta`.
- A failure closes the DB, prints one line `db: <reason>` and exits 70. Tests: the gateway child on a never-migrated database, on a newer database and on a different last checksum each exit 70 with one db line and never listen; a supervised boot writes the `runtime_version` row; a gateway child boot never writes `app_meta`.

## Supervisor and sidecar protocol

Source: `apps/api-gateway/src/main.ts`, `src/command/*`, `src/supervisor/*`. One binary, role by argv: no arguments = supervisor, `--service gateway` = the HTTPS gateway child, `--generate-certs` = certificate generator; anything else prints `usage: ...` on stderr and exits 2 (test: an unknown argument exits 2 with a usage line).

- Supervisor boot: config, dirs, database (migrates once: migrations, schema gate, `app_meta`; then closed), certificates, then it spawns the child. The child never migrates; it verifies the database before it listens (see Persistence). The supervisor opens no listener (test: the supervisor itself never listens: only its child holds the ports).
- A child that ends (exit, error event, or a `spawn` that throws synchronously) takes one failure path in the supervisor (review finding A23; code only, no test).
- Child spawn: `spawn(process.execPath, [...(compiled ? [] : [Bun.main]), '--service', 'gateway'], { shell: false, stdio: ['ignore','ignore','inherit','ipc'], serialization: 'advanced', detached: true })` (ADR-001 R8, G3). Reproduced by hand under `bun run`: the supervisor printed `starting`, `running`, and `stopped` on stdin EOF.
- The child re-reads the config, connects to the database and verifies it (handshake, no migration), loads the certificates, listens (HTTPS, then the HTTP redirect) and sends `{kind:'ready'}` over IPC only after both listeners are up (review finding A02: `listen` waits for `listening`). A busy HTTP or HTTPS port makes the child exit before `ready`; the supervisor then restarts it and ends in `failed` with exit 75 when the restart budget is spent. Test: a busy HTTP port makes the child exit before ready: the supervisor ends failed with 75 and never reports running.
- Shutdown in the child (IPC `{kind:'shutdown'}` or IPC `disconnect`): closes the Nest app, the HTTP redirect server and the database, each step bounded by a 2 s race, then exits 0 (review finding A16). Code only: the stop tests check the ports and the child, not the database close: not verified by a test.
- Ready timeout: `readyTimeoutMs`; on expiry the supervisor kills the child's process group and counts a failure (test: a child that never reports ready is killed at readyTimeoutMs and ends in failed).
- Certificate check: every `supervisor.certCheckIntervalMs` the supervisor runs the certificate check (TLS section). A reissued leaf is a planned restart of the child, not a failure, and does not use the restart budget. Test: a leaf that turns near expiry while the supervisor runs is reissued by a planned restart that does not use the restart budget.
- Restart policy (`restart-policy.ts`): delay = min(`restartBackoffBaseMs` * 2^n, 30000) ms with 20 % jitter, n = restarts inside `restartWindowMs`; more than `maxRestarts` inside the window ends in `failed` and exit 75; a run of `stableResetMs` clears the counter. The 30000 cap and the 20 % jitter are constants in that module; everything else comes from the `supervisor` config block. Tests: a SIGKILLed child leads to restarting, then running with a new pid, and health answers again; more child failures than maxRestarts end in failed and exit 75; a stable run resets the restart counter.
- Stop: IPC `{kind:'shutdown'}`, then after `stopGraceMs` `process.kill(-pid, 'SIGKILL')` on the child's process group. The grace-expiry path (a child that ignores shutdown) has no test: not verified by a test. SIGTERM, SIGINT and SIGHUP on the supervisor also stop it gracefully (the suite uses SIGTERM to end every supervisor).
- Sidecar protocol: stdout carries only JSON lines `{"kind":"status","state":"starting|running|restarting|failed|stopped", ...}` (`childPid` on `starting` and `running`, `restarts` on `running`, `restarting` and `failed`; `delayMs` and `reason` on `restarting`). Logs go to stderr. Stdin line `{"kind":"shutdown"}` or stdin EOF stops the supervisor with exit 0 after a `stopped` line; an invalid or unknown stdin line is logged and dropped. Tests: stdout carries only JSON status lines and the gateway answers as soon as the first running line is read; stdin shutdown exits 0, reports stopped, closes the port and ends the child; stdin EOF exits 0, reports stopped, closes the port and ends the child; an invalid stdin line is dropped and the supervisor keeps running.
- Supervisor death: the child sees IPC `disconnect` and exits (test: killing the supervisor with SIGKILL makes the child exit).
- Decision A22 (review, documented, not changed): stdin EOF is a shutdown on purpose, because the Tauri host and the sidecar contract rely on it. The cost is a footgun: a supervisor started with stdin closed or `/dev/null` sees EOF at once and stops with exit 0. Every test that boots the binary keeps stdin open. `pnpm nx run api-gateway:serve` (continuous target) was run on 2026-11-30 with stdin held open (`(sleep 400) | pnpm nx run api-gateway:serve --skip-nx-cache`): `curl --cacert apps/api-gateway/certs/ca.crt https://127.0.0.1:3443/api/health` returned HTTP 200 `{"status":"ok"}`; the process group was stopped with SIGTERM and ports 3000 and 3443 were free afterwards. Run with stdin closed (`pnpm nx run api-gateway:serve` alone), the supervisor logged `supervisor: stopping (stdin eof)` and exited within about 1 s.
- Not verified: Linux and Windows, `--minify`, a child that ignores IPC shutdown, the Tauri host GUI behaviour (see Desktop shell).

## Desktop shell

Source: `apps/desktop/src-tauri/src/{main,lib,sidecar,ca_check}.rs`, `tauri.conf.json`, `capabilities/default.json`, `scripts/desktop.sh`. Decisions: [ADR-002](adr/ADR-002-desktop-csp-and-sidecar.md).

Build: `pnpm nx run desktop:build` runs `api-gateway:build`, copies `dist/api-gateway` to `src-tauri/binaries/api-gateway-<host triple>` (git-ignored) and runs `cargo build` with `CARGO_TARGET_DIR=$TMPDIR/lan-desktop-target`, outside the repo. Measured 2026-11-30 (macOS arm64, Tauri 2.12.7): the target dir is 1.5 GB after the first build; the binary is 23 MB.

Verified by `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (10 tests in `tests/desktop/src/desktop.e2e.test.ts`: 10 pass, 0 fail, exit 0 on 2026-11-30, real window server; run after the review fixes of commit adc9557):

- The host spawns the sidecar with no arguments from its own directory, pre-binds both ports, reads the status lines and loads `https://127.0.0.1:<httpsPort>/` once `running`. Test: HTTPS `/api/health` answers 200 `{"status":"ok"}` with the generated CA.
- SIGTERM to the host: exit 0, HTTPS health stops answering, no sidecar process left (`pgrep`).
- Busy HTTPS port: exit 70, `port busy` on stderr, no sidecar, the HTTP port not listening.
- Exit codes (code, `lib.rs`): 70 for an unavailable resource (busy port, sidecar missing, window), 78 for a config problem (`config: ...` on stderr). Only the 70 busy-port case is covered by a test.
- `lan-desktop --check-ca <path>` (one JSON line; exit 0 accepted, 1 refused) refuses a symlink, a file over 64 KiB, a file with a private key block, a non-CA certificate, a valid CA followed by a second PEM block and a valid CA followed by garbage (review finding B02), and accepts the generated CA with the SHA-256 that `api-gateway --generate-certs` prints. The file is read through an `O_NOFOLLOW` descriptor; the bytes handed to the trust step are re-encoded from the validated DER.
- The window origin and the navigation filter are derived from `net.bind` and `net.httpsPort`: `0.0.0.0` becomes `127.0.0.1`, `::` becomes `[::1]`, any other IP literal is used as is (review finding B03). Test: `derives the window host from a 0.0.0.0 bind: the gateway answers on 127.0.0.1 and stops on SIGTERM`.
- The host waits `supervisor.stopGraceMs` + 2 s, read from the config, before the final kill (B04). The final kill only signals pids that are still alive and still match the snapshot by pid and start time (B05). Only SIGTERM is tested; the grace-expiry kill is code only.
- The suite refuses to start while a `lan-desktop` process runs, because the single-instance guard would make the host exit at once (review finding B10). The guard is `assertNoRunningHost` in `desktop.e2e.test.ts`; no test checks that a running host blocks the suite: not verified by a test.
- Trust CA (tray): `/usr/bin/security add-trusted-cert -r trustRoot -p ssl` on a worker thread, with the staged bytes from `ca_check`; `/bin/ps` is called by absolute path (B06). The effect of `-p ssl` in the keychain: not verified (needs GUI automation and a keychain prompt).
- Manual run (B11): `apps/desktop/scripts/desktop.sh build` prints the real path of the built `lan-desktop` and the layout the host needs. By hand: copy `lan-desktop`, `api-gateway` (from `dist/api-gateway`) and `config/config.json` into one real directory with no symlinked component, then run that copy of `lan-desktop`; the host refuses symlinked paths. Code and script only, not run by a test.

Code only, not run by a test: the single-instance plugin (a second launch only focuses the first window), `freezePrototype` in `tauri.conf.json`, the symlink refusal for `current_exe`, Quit and SIGINT/SIGHUP (only SIGTERM is tested), the host not restarting the sidecar, the kill of descendants after the grace (`stopGraceMs` + 2 s).

Not verified: needs GUI automation. Tray items (Show, Trust CA, Quit from the menu), close-to-tray, the navigation filter on a real navigation, new-window denial, the splash rendering, the keychain prompt of Trust CA, the autostart toggle, the CSP effect on the splash. The autostart plugin is registered and never enabled.

Web app (`apps/web`, review finding B07): `tsconfig.json` sets `strict` and `strictTemplates` (plus `strictInjectionParameters` and `strictInputAccessModifiers`); `pnpm run test:types` (`ngc --noEmit`) is the check. The PWA manifest (`apps/web/public/manifest.webmanifest`, B13) has `name` and `short_name` `LAN solution template`, `theme_color` `#1f2937` and `background_color` `#ffffff`; the install prompt and the colours in a browser: not verified (needs GUI automation).

Known limits: the CSP hard-codes `https://127.0.0.1:3443`, which must follow `net.httpsPort` by an edit and a rebuild ([ADR-002](adr/ADR-002-desktop-csp-and-sidecar.md), decision 2); only macOS arm64 was run.

## Base dir rule

Source: `libs/config/src/base-dir.ts`.

| Mode | Base |
|---|---|
| Compiled binary (`Bun.main` starts with `/$bunfs/`) | directory of `process.execPath` |
| `bun run` / `bun --watch` | current working directory |

Under `nx run api-gateway:serve` the cwd is `apps/api-gateway` (target option `cwd: {projectRoot}`), so the config is `apps/api-gateway/config/config.json`. That directory is git-ignored (`/apps/*/config/` in `.gitignore`; reproduce: `git check-ignore -v apps/api-gateway/config/config.json`). Compiled-binary base: every E2E test copies the binary into a temp dir and places `config/config.json` next to it.

## Compile pipeline

Reproduce: `pnpm nx run api-gateway:build`. Source: `apps/api-gateway/compile.sh`.

1. Nx runs `web:build` first (`ng build` into `apps/web/dist/web/browser`).
2. `compile.sh` stops with `missing .../index.html: run web:build first` if the build output is absent.
3. It creates a scratch directory under `${TMPDIR:-/tmp}` and runs `bun build --compile` from there (ADR-001 R3), then removes it on exit.
4. Flags: `--tsconfig-override apps/api-gateway/tsconfig.json`, `--bytecode --format=esm`, `--minify-syntax --minify-whitespace`, `--no-compile-autoload-dotenv --no-compile-autoload-bunfig`, externals for `@nestjs/microservices`, `@nestjs/websockets/*`, `class-validator`, `class-transformer`, and `--asset=<web build dir>`.
5. Output: `dist/api-gateway`, git-ignored (`git check-ignore -v dist` prints `.gitignore:9:dist/`). Observed size: 97,581,186 bytes.

Rule numbers (R1-R8) and their evidence are in [ADR-001](adr/ADR-001-bun-compile-runtime.md).

No drizzle in the binary: `strings dist/api-gateway | grep -ci drizzle` prints `0` after `pnpm nx run api-gateway:build` (exit 0, 2026-11-30). See [ADR-005](adr/ADR-005-migrations-as-code.md).

## Dev loop

Run on 2026-11-28 with `apps/api-gateway/config/config.json` copied from the example. Steps: `pnpm nx run api-gateway:serve`, then `pnpm nx run web:serve` (Angular default port 4200, proxy from `apps/web/proxy.conf.json`: `/api` to `https://localhost:3443` with `secure: true`). The gateway generated `apps/api-gateway/certs/` on its first start; `web:serve` was started with `NODE_EXTRA_CA_CERTS` pointing at the generated CA certificate. Then:

```
$ curl -s -i http://localhost:4200/api/health | sed -n '1p;$p'
HTTP/1.1 200 OK
{"status":"ok"}
$ curl -s http://localhost:4200/ | grep -o '<app-root>' | head -1
<app-root>
```

Both processes were stopped afterwards; `pgrep` found no `ng serve`, `bun --watch` or `nx.js` process and nothing listened on 3000, 3443 or 4200. `web:serve` without `NODE_EXTRA_CA_CERTS` was not run: not verified (expected to fail certificate verification).

## Not verified

- Any platform other than macOS arm64.
- `format` target of `api-gateway`. The script names are in [quality-gates.md](../quality-gates.md).
- The binary on a machine without Bun and Node (ADR-001, "Not verified").
- Not verified: the periodic check error path (a failed tick is logged; no test), a CA that expires while the supervisor runs (no test of the repeated warning), a leaf renewed while a child is still starting, the kill of a planned-restart child after `stopGraceMs` (code only), and the rotation sequence as a whole ([ca-rotation.md](../operations/ca-rotation.md)). The expired-CA, orphan-key, leaf-clamp and boot-warning cases are tested (TLS section).
- Hashed-name immutability rule and the newer media types of serve-blob: no test (code only).
- The TLS connection from the gateway to PostgreSQL (`db.ssl: true`): no test.
- The `older` branch of the database handshake (an applied version below the shipped one): no test ([ADR-005](adr/ADR-005-migrations-as-code.md), Not verified).
- The effect of `-p ssl` on the macOS keychain, and the desktop GUI effects (see Desktop shell): not verified, needs GUI automation.

## Known limits

Found by the review of 2026-11-30 and documented, not changed:

- SQLite nearest scan: synchronous, O(n), blocks the event loop (A15). Also in [ADR-001](adr/ADR-001-bun-compile-runtime.md), Known limits.
- The CA has no `nameConstraints`; it is never replaced, while the leaf SAN follows `tls.extraNames` (TLS section).
- The supervisor reads the CA private key on every certificate check, not only at boot ([ADR-004](adr/ADR-004-certificate-lifecycle.md), Risks).
- PostgreSQL without `ssl: true` on a non-loopback host sends the password and the data in clear text (A14).
- stdin EOF stops the supervisor (A22, Supervisor section): a footgun for `api-gateway:serve` without an open stdin.
- The desktop CSP port is a constant `3443` (ADR-002, decision 2).
- Rust crates are audited by `desktop:securityCheck` (`cargo deny`, 4 unmaintained advisories accepted with a reason each, no vulnerability) and pinned exactly; see [quality-gates.md](../quality-gates.md). A minimum release age for crates does not exist: not verified.
- Pre-push runs `nx run-many -t test:types --exclude=desktop`: the desktop host is typechecked only by `pnpm run test:types` and `pnpm run test:doctor`.
