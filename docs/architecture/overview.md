# Architecture overview

[Home](../../README.md) | [Docs](../README.md) | [ADR-001](adr/ADR-001-bun-compile-runtime.md) | [E2E strategy](../testing/e2e-strategy.md) | [Roadmap](../roadmap.md)

This page describes what exists on branch `major/bun-nx-greenfield` and nothing else. Each fact lists the command, test or path that reproduces it. Excerpts were produced on 2026-11-28 (macOS arm64, Bun 1.4.5). Planned features are in [the roadmap](../roadmap.md).

## Projects

Reproduce: `pnpm nx show projects`

```
api-gateway-e2e
api-gateway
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
| `api-gateway-e2e` | `tests/api-gateway` | Black-box tests against the compiled binary. |
| `desktop` | `apps/desktop` | Tauri 2 host (Rust) for the sidecar; `src-tauri/`. |
| `desktop-e2e` | `tests/desktop` | Black-box tests of the host binary and its sidecar. |
| `config` | `libs/config` | Config contract: zod schema, `AppConfig` type, `loadConfig`, base dir. Workspace package, no build step. |
| `tls` | `libs/tls` | Certificate code: DER, X.509, CA and leaf issuance, HTTP redirect. Workspace package, no build step. |

Layout rule: `apps/` holds runnable products, `tests/<suite>` holds black-box E2E suites, `libs/` holds reusable commons used by apps or tools (each is a workspace package whose `exports` point at its TypeScript source, so nothing needs a build step), and `tools/` holds build tools. `tools/` does not exist yet: it is created when the first build tool arrives.

## Nx targets

Reproduce, per project: `pnpm nx show project <name> --json | jq -c '.targets | to_entries[] | {t:.key, dependsOn:.value.dependsOn, cmd:.value.options.command}'`

| Project | Target | Command | dependsOn | Continuous |
|---|---|---|---|---|
| `api-gateway` | `serve` | `bun --watch src/main.ts` | none | yes |
| `api-gateway` | `build` | `bash compile.sh` | `web:build` | no |
| `api-gateway` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `web` | `serve` | `ng serve --proxy-config proxy.conf.json` | none | yes |
| `web` | `build` | `ng build` | none | no |
| `web` | `test:types` | `ngc --noEmit -p tsconfig.app.json` | none | no |
| `api-gateway-e2e` | `test:e2e` | `bun test ./src/` | `api-gateway:build` | no |
| `api-gateway-e2e` | `e2e-pg` | `bun test ./src-pg/` | `api-gateway:build` | no |
| `api-gateway-e2e` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `desktop` | `test:types` | `bash scripts/desktop.sh sidecar && bash scripts/desktop.sh check` | `api-gateway:build` | no |
| `desktop` | `build` | `bash scripts/desktop.sh sidecar && bash scripts/desktop.sh build` | `api-gateway:build` | no |
| `desktop-e2e` | `test:e2e` | `bun test ./src/` | `desktop:build` | no |
| `desktop-e2e` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `config` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |
| `tls` | `test:types` | `tsc --noEmit -p tsconfig.json` | none | no |

Excerpt (`api-gateway-e2e`):

```
{"t":"test:e2e","dependsOn":["api-gateway:build"],"cmd":"bun test ./src/"}
```

Running the project needs no build: `api-gateway:serve` and `web:serve` have `dependsOn: []`. Reproduce: `pnpm nx run api-gateway:serve` (see "Dev loop" below). The `api-gateway` project also lists `format` and `test:static` targets from `package.json` scripts. `test:static` exits 0 (`pnpm run test:static`, 2026-11-30); `format` was not run: not verified.

Reproduce typecheck of all projects: `pnpm run test:types` exits 0 (7 projects, run 2026-11-30 with the desktop slice).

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

Rules read from `serve-blob.provider.ts` (the tests above cover only the rows in the table; the other rules have no test: not verified by a test):

- A path equal to `/api` or starting with `/api/` is not served from assets; the request goes back to the router.
- SPA fallback applies only when the last path segment has no `.` and `Accept` contains `text/html`.
- Hashed names (`-XXXXXXXX.ext`) get `public, max-age=31536000, immutable`; other assets get `no-cache`. `index.html`, `ngsw-worker.js`, `ngsw.json` and `manifest.webmanifest` always get `no-cache`.
- PWA: `apps/web` registers `ngsw-worker.js` only when `isDevMode()` is false (`app.config.ts`); `ngsw-config.json` `navigationUrls` exclude `/api/**`. Registration in a browser (and the absence of it under `web:serve`) has no test: not verified.
- Paths with `\`, `%2f`, `%5c`, `%00`, `.` or `..` segments answer 400.
- GET and HEAD only; an `If-None-Match` equal to the ETag answers 304.

Reproduce: `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`, excerpt:

```
✓ GET /api/health answers 200 with JSON status ok
✓ GET / serves the Angular index
 49 pass
 0 fail
```

## Configuration contract

Source: `libs/config/src/{app-config,load-config,base-dir}.ts`, `apps/api-gateway/config.example.json`.

| Rule | Evidence |
|---|---|
| The file is `<base>/config/config.json`, read once at startup, never created by the app. | `load-config.ts`; test: missing config exits 78, names the path on stderr and never listens |
| Schema: `net.bind` (IPv4 or IPv6 literal), `net.httpPort` and `net.httpsPort` (integers 1-65535, different), `tls.extraNames` (array of DNS names or IP literals, may be empty). No defaults; unknown keys are rejected. | `app-config.ts`; tests: a config with an unknown key exits 78, an httpPort out of range exits 78, an httpsPort equal to httpPort exits 78 |
| Block `db`: `{"engine":"sqlite","file":"<plain file name>"}` (discriminated on `engine`); a name with a separator is rejected. Variant `{"engine":"pg","host","port","database","user","passwordFile"}` (host = IP literal or DNS name, port 1-65535, `passwordFile` a plain file name under `<base>/data`); example `apps/api-gateway/config.example.pg.json`. | `app-config.ts`; test: a db.file with a separator exits 78 and creates no data dir |
| Block `supervisor`: `readyTimeoutMs`, `restartBackoffBaseMs`, `restartWindowMs`, `maxRestarts`, `stableResetMs`, `stopGraceMs`; all required, no defaults, unknown keys rejected. | `app-config.ts`; test: a config without the supervisor block exits 78 naming the block |
| Any read, JSON or schema failure prints one line `config: <path>: <reason>` on stderr and exits 78. | tests above |
| The environment is not read: `PORT` is ignored. | test: a PORT env different from the config is ignored |

Reproduce the exit code with the compiled binary (after `pnpm nx run api-gateway:build`), from a directory with no config:

```
$ cd "$(mktemp -d)" && cp <repo>/dist/api-gateway . && env -i ./api-gateway; echo "exit $?"
config: /private/var/folders/.../config/config.json: cannot read file (ENOENT)
exit 78
```

Example file (`apps/api-gateway/config.example.json`): `{"net":{"bind":"127.0.0.1","httpPort":3000,"httpsPort":3443},"tls":{"extraNames":[]},"db":{"engine":"sqlite","file":"app.sqlite"},"supervisor":{"readyTimeoutMs":30000,"restartBackoffBaseMs":1000,"restartWindowMs":300000,"maxRestarts":5,"stableResetMs":60000,"stopGraceMs":10000}}` (formatted over several lines in the file; the supervisor values are the numbers of the old supervisor, git tag `archive/pre-bun-reset`).

## TLS and HTTPS gateway

Source: `libs/tls/src/*`, `apps/api-gateway/src/main.ts`. `node:crypto` only (no openssl binary, no new dependency).

- Files in `<base>/certs/` (dir 0700): `ca.crt`, `ca.key`, `leaf.crt`, `leaf.key`. Private keys 0600, certificates 0644. Test: `--generate-certs` writes the files with private keys 0600 and the directory 0700.
- CA: EC P-256, SHA-256, 10 years, created only when both CA files are absent, never replaced (one file alone is an error, exit 70 with a `tls: ` line). Test: a second `--generate-certs` leaves the CA certificate byte-identical.
- Leaf: 397 days, SAN = `localhost`, `127.0.0.1`, `::1`, the machine hostname when it is a valid DNS name, plus `tls.extraNames`. LAN interface addresses are not added automatically: put them in `tls.extraNames`. Reissued when absent, unreadable, not issued by the CA, not matching its key, expiring within 30 days or with a SAN that differs from the wanted names. Tests: extraNames appear in the leaf SAN; a changed extraNames reissues the leaf and keeps the CA; the served leaf is issued and signed by the generated CA. Expiry and key-mismatch reissue have no test: not verified by a test.
- `api-gateway --generate-certs`: loads the config, creates what is missing, prints one JSON line `{"caSha256":"<hex>","caCertPath":"...","trustCommandMacos":"security add-trusted-cert -r trustRoot -k \"$HOME/Library/Keychains/login.keychain-db\" \"<ca path>\""}`, exits 0, opens no listener and no database. The gateway never runs the trust command (the desktop tray item Trust CA runs its own `security add-trusted-cert` call: not verified). Test: `--generate-certs` prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database. Running the trust command: not verified.
- A normal boot also runs the same generator (after the database steps, before listening), then serves HTTPS on `net.bind:httpsPort` through Nest (`httpsOptions`) with everything the plain server served before. Tests: HTTPS `/api/health` answers 200 verified against the generated CA; HTTPS without the CA is refused (the tests never disable verification).
- Plain HTTP on `net.bind:httpPort` (`http-redirect.ts`): GET/HEAD with a Host in the leaf SAN answer 308 with `Location: https://<host>:<httpsPort><path and query>`; another Host answers 400; any other method answers 405; the Host is never echoed in a body. Tests: plain HTTP with an allowed Host answers 308 to the exact HTTPS location; with an unknown Host answers 400 and never echoes it; POST answers 405.

## Persistence

Source: `apps/api-gateway/src/db/*`, `src/vectors/vectors.controller.ts`.

- Layout: `<base>/{config,data,logs,certs}`. `data`, `logs`, `certs` are created at startup when missing, mode 0700; `config` is never created. Test: first boot creates data, logs and certs with mode 0700 and the database file, and never config.
- `DbAdapter` is an abstract class used as the injection token. Every method is async (`run`, `all`, `transaction(fn(tx))`, `exclusive`, `prepare`, `vector.{insert,nearest,dimensions}`, `introspect`, `close`; `?` placeholders). Two implementations: `SqliteAdapter` on `bun:sqlite` (calls and transactions queue on one connection; transactions start with `BEGIN IMMEDIATE`; no extension is loaded) and `PgAdapter` on `pg` 8.23.1 (`src/db/pg-adapter.ts`: a pool, `?` rewritten to `$n`, one checked-out client per transaction with `BEGIN`/`COMMIT`/`ROLLBACK`). The engine comes from `db.engine`; `pg-adapter.js` is loaded with a lazy `import()` only for `pg`.
- Vectors: Float32 BLOB in `vectors(id, e)`; nearest-k is an exact cosine scan in TypeScript (norms computed, unit length not assumed). Test: nearest ranks by cosine without assuming unit length. On PostgreSQL: column `e vector` without fixed dimensions (the dimension comes from the first stored vector, checked by the API as on SQLite), `ORDER BY e <=> $1::vector, id`, score = `1 - distance`; no index. Test (`src-pg`): the same vectors give the same ordering and similarity on pg and on SQLite.
- Migrations: raw `.sql` files imported as text, so the bundler embeds them in the binary. The manifest (`src/db/migrations/manifest.ts`) holds a sha256 per file; PostgreSQL has its own folder and manifest (`src/db/migrations/pg/`, `PG_MIGRATIONS`) because the vector column differs. On PostgreSQL the whole prepare-and-migrate step runs inside `pg_advisory_lock(hashtext('lan-solution-template:migrations'))` on a dedicated connection, released in `finally`; the `vector` extension is created inside it (`CREATE EXTENSION IF NOT EXISTS vector`; a failure exits 70 with `db: cannot create the pgvector extension: ...`). History table `schema_migrations(version,name,checksum,applied_at,runtime_version,duration_ms)`; one transaction per migration; a changed applied file aborts startup. Tests: a second boot applies no migration again; a tampered migration checksum exits 70 with a db line and never listens.
- Schema gate: `src/db/schema-gate.ts` compares a shipped descriptor per engine (PostgreSQL reads `information_schema`) with `introspect()` (missing table or column, or a type, nullable or pk difference, fails; extras are tolerated). No test tampers with the schema: not verified by a test.
- PostgreSQL password: read from `<base>/data/<db.passwordFile>`; a missing file, a non-regular file, an empty file or a mode other than 0600 (POSIX) exits 78 with a `config:` line before any connection. Wrong credentials or an unreachable server exit 70 with `db: <reason>`. Tests (`src-pg`): a wrong password exits 70 with one db line; a passwordFile with a loose mode exits 78 before any connection; a role that cannot create the vector extension exits 70; a tampered applied checksum exits 70 with a db line; two supervisors started together apply each migration exactly once (fails 3 of 3 runs with the lock removed; checked once by hand).
- Boot order: config, dirs, adapter, extension and migrations (under the lock on pg), schema gate, `app_meta` upsert of `runtime_version`, then listen. A failure closes the DB, prints one line `db: <reason>` and exits 70.

## Supervisor and sidecar protocol

Source: `apps/api-gateway/src/main.ts`, `src/supervisor/{supervisor,restart-policy}.ts`. One binary, role by argv: no arguments = supervisor, `--service gateway` = the HTTPS gateway child, `--generate-certs` = certificate generator; anything else prints `usage: ...` on stderr and exits 2 (test: an unknown argument exits 2 with a usage line).

- Supervisor boot: config, dirs, database (migrations, schema gate; then closed), certificates, then it spawns the child. The supervisor opens no listener (test: the supervisor itself never listens: only its child holds the ports).
- Child spawn: `spawn(process.execPath, [...(compiled ? [] : [Bun.main]), '--service', 'gateway'], { shell: false, stdio: ['ignore','ignore','inherit','ipc'], serialization: 'advanced', detached: true })` (ADR-001 R8, G3). Reproduced by hand under `bun run`: the supervisor printed `starting`, `running`, and `stopped` on stdin EOF.
- The child re-reads the config, opens the database and certificates, listens (HTTPS, then the HTTP redirect), then sends `{kind:'ready'}` over IPC. It exits on IPC `{kind:'shutdown'}` or on IPC `disconnect`.
- Ready timeout: `readyTimeoutMs`; on expiry the supervisor kills the child's process group and counts a failure (test: a child that never reports ready is killed at readyTimeoutMs and ends in failed).
- Restart policy (`restart-policy.ts`): delay = min(`restartBackoffBaseMs` * 2^n, 30000) ms with 20 % jitter, n = restarts inside `restartWindowMs`; more than `maxRestarts` inside the window ends in `failed` and exit 75; a run of `stableResetMs` clears the counter. The 30000 cap and the 20 % jitter are constants in that module; everything else comes from the `supervisor` config block. Tests: a SIGKILLed child leads to restarting, then running with a new pid, and health answers again; more child failures than maxRestarts end in failed and exit 75; a stable run resets the restart counter.
- Stop: IPC `{kind:'shutdown'}`, then after `stopGraceMs` `process.kill(-pid, 'SIGKILL')` on the child's process group. The grace-expiry path (a child that ignores shutdown) has no test: not verified by a test. SIGTERM, SIGINT and SIGHUP on the supervisor also stop it gracefully (the suite uses SIGTERM to end every supervisor).
- Sidecar protocol: stdout carries only JSON lines `{"kind":"status","state":"starting|running|restarting|failed|stopped", ...}` (`childPid` on `starting` and `running`, `restarts` on `running`, `restarting` and `failed`; `delayMs` and `reason` on `restarting`). Logs go to stderr. Stdin line `{"kind":"shutdown"}` or stdin EOF stops the supervisor with exit 0 after a `stopped` line; an invalid or unknown stdin line is logged and dropped. Tests: stdout carries only JSON status lines and the gateway answers as soon as the first running line is read; stdin shutdown exits 0, reports stopped, closes the port and ends the child; stdin EOF exits 0, reports stopped, closes the port and ends the child; an invalid stdin line is dropped and the supervisor keeps running.
- Supervisor death: the child sees IPC `disconnect` and exits (test: killing the supervisor with SIGKILL makes the child exit).
- Gotcha: a supervisor started with stdin closed or `/dev/null` sees EOF at once and stops with exit 0. Every test that boots the binary keeps stdin open. `pnpm nx run api-gateway:serve` (continuous target) was run on 2026-11-30 with stdin held open (`(sleep 400) | pnpm nx run api-gateway:serve --skip-nx-cache`): `curl --cacert apps/api-gateway/certs/ca.crt https://127.0.0.1:3443/api/health` returned HTTP 200 `{"status":"ok"}`; the process group was stopped with SIGTERM and ports 3000 and 3443 were free afterwards. Run with stdin closed (`pnpm nx run api-gateway:serve` alone), the supervisor logged `supervisor: stopping (stdin eof)` and exited within about 1 s.
- Not verified: Linux and Windows, `--minify`, a child that ignores IPC shutdown, the Tauri host GUI behaviour (see Desktop shell).

## Desktop shell

Source: `apps/desktop/src-tauri/src/{main,lib,sidecar,ca_check}.rs`, `tauri.conf.json`, `capabilities/default.json`, `scripts/desktop.sh`. Decisions: [ADR-002](adr/ADR-002-desktop-csp-and-sidecar.md).

Build: `pnpm nx run desktop:build` runs `api-gateway:build`, copies `dist/api-gateway` to `src-tauri/binaries/api-gateway-<host triple>` (git-ignored) and runs `cargo build` with `CARGO_TARGET_DIR=$TMPDIR/lan-desktop-target`, outside the repo. Measured 2026-11-30 (macOS arm64, Tauri 2.12.7): the target dir is 1.5 GB after the first build; the binary is 23 MB.

Verified by `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (7 pass, 0 fail, real window server):

- The host spawns the sidecar with no arguments from its own directory, pre-binds both ports, reads the status lines and loads `https://127.0.0.1:<httpsPort>/` once `running`. Test: HTTPS `/api/health` answers 200 `{"status":"ok"}` with the generated CA.
- SIGTERM to the host: exit 0, HTTPS health stops answering, no sidecar process left (`pgrep`).
- Busy HTTPS port: exit 70, `port busy` on stderr, no sidecar, the HTTP port not listening.
- Exit codes (code, `lib.rs`): 70 for an unavailable resource (busy port, sidecar missing, window), 78 for a config problem (`config: ...` on stderr). Only the 70 busy-port case is covered by a test.
- `lan-desktop --check-ca <path>` (one JSON line; exit 0 accepted, 1 refused) refuses a symlink, a file over 64 KiB, a file with a private key block and a non-CA certificate, and accepts the generated CA with the SHA-256 that `api-gateway --generate-certs` prints.

Code only, not run by a test: the single-instance plugin (a second launch only focuses the first window), `freezePrototype` in `tauri.conf.json`, the symlink refusal for `current_exe`, Quit and SIGINT/SIGHUP (only SIGTERM is tested), the host not restarting the sidecar, the kill of descendants after the 10 s grace.

Not verified: needs GUI automation. Tray items (Show, Trust CA, Quit from the menu), close-to-tray, the navigation filter on a real navigation, new-window denial, the splash rendering, the keychain prompt of Trust CA, the autostart toggle, the CSP effect on the splash. The autostart plugin is registered and never enabled.

Known limits: the CSP hard-codes `https://127.0.0.1:3443`; only macOS arm64 was run.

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
- Behavior of HEAD, 304 and the 400 path rules: no E2E test covers them.
