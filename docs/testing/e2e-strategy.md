# E2E strategy

[Home](../../README.md) | [Docs](../README.md) | [Overview](../architecture/overview.md)

Rules come from [AGENTS.md](../../AGENTS.md). The only tests are app-level black-box E2E through the assembled app. There are no unit or integration suites.

Counts at a glance (re-count with the commands in "Run"): SQLite gateway suite 96 tests (68 `test(` calls and 5 `test.each` calls that expand to 28 cases), desktop suite 10 tests, PostgreSQL suite 9 tests. The SQLite suite was measured after the handshake commit `2b96c7b` (2026-11-30: `96 pass`, `0 fail`). The desktop suite was measured after `e421e7f` and was not re-run for this change. The PostgreSQL suite was measured after the review fixes; its 9 of 9 run on 2026-11-30 after `2b96c7b` is recorded in the task brief and was not re-run in the documentation pass.

## What the suite starts

Suite files: `tests/api-gateway/src/gateway.e2e.test.ts` (target `test:e2e`, SQLite) and `tests/api-gateway/src-pg/gateway-pg.e2e.test.ts` (target `e2e-pg`, PostgreSQL). Runner: `bun test --timeout 60000` for the SQLite suite (review finding A07), `bun test` for the PostgreSQL suite.

| Item | Value |
|---|---|
| Subject | The compiled binary `dist/api-gateway`, copied into a fresh temp base dir per test. |
| Environment | `/usr/bin/env -i`: empty, plus only the variables a test passes. |
| Stdin | `pipe`, kept open: the supervisor treats stdin EOF as a shutdown command, so a closed stdin would stop it at once. |
| Config | `<base>/config/config.json`, written by the test with free ports and `db` `{engine: sqlite, file: app.sqlite}` and a `supervisor` block with shrunken timings (backoff base 50 ms, grace 5 s) and `certCheckIntervalMs` 86400000 (one day, so no check runs during a test unless the test sets a shorter value); the shipped example keeps the values of the old supervisor and the same `certCheckIntervalMs`. |
| Working directory | An unrelated temp dir, so the cwd is not the base. |
| Cleanup | `finally` kills the process and removes the temp dirs. Every spawned child is bounded by a timeout and killed in `finally` (review finding A09). |
| Build | None by hand: the Nx targets `api-gateway-e2e:test:e2e` and `api-gateway-e2e:e2e-pg` depend on `api-gateway:build`, which depends on `web:build`. |

Reproduce: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets["test:e2e"] | {dependsOn, command: .options.command}'` (same for `.targets["e2e-pg"]`)

```
{"dependsOn":["api-gateway:build"],"command":"bun test --timeout 60000 ./src/"}
```

## Helpers in the suite

| Helper | Use |
|---|---|
| `withGateway(act, env?)` | Starts the binary with a valid config, waits for `/api/health`, runs `act(baseUrl)`, always cleans up. Readiness throws after its attempts (A08). |
| `startupFailure(config, env?)` | Runs the binary with the given config text (`null` = no file) and returns exit code, stderr and whether `data` and `config` exist. |
| `makeGatewayBase(db?)` / `runGateway(dir, port, act)` | Prepare a base with a valid config, then start the binary in it; call `runGateway` twice on one base to test a restart. |
| `withSupervisor(overrides, act, prepare?)` | Starts the supervisor (no arguments) with stdin open and `supervisor` config overrides, collects stdout status lines and stderr, always stops it and its child pids in `finally`. `prepare` may occupy a port. |
| `makeBase(config)` | Creates the temp base dir with the binary and optional config. |
| `freePort()` / `freePorts(n)` | Probes for free ports. Probes are held open until all the ports of one boot are chosen, so two probes cannot return the same port (review finding A27). |

## Add a test

1. Pick one behavior, visible from outside: an HTTP response or a process exit code and stderr.
2. Write one `test('<behavior in plain words>', ...)` with one flow: Arrange (config text, env), Act (one call to `withGateway` or `startupFailure`), Assert (status, headers, body, exit code). For several cases of one rule, use `test.each`, one test per case (review finding A10).
3. Do not read internals. Do not import code from `apps/api-gateway/src`.
4. Run the suite (below) and confirm the new test passes and the others still pass.

## What may be mocked

Only a system edge: the clock, the network beyond the app, the OS process table, the filesystem API of a host service, an external HTTP service. Assert with spies: `toHaveBeenCalledTimes`, `toHaveBeenCalledWith`, `not.toHaveBeenCalled`. Never mock the app, its modules, or the database. The current suite mocks nothing.

## Databases

| Engine | Rule | Status |
|---|---|---|
| SQLite | A real SQLite file in a temp base dir (`<base>/data/app.sqlite`); tests read it with `bun:sqlite` only to tamper with or inspect it. | in use |
| PostgreSQL | A real `pgvector/pgvector:pg17` container named `lan-e2e-pg-<8 random hex>` (review finding A26), label `lan-e2e`, host port from `freePort()`, throwaway password (a random UUID), one new database per test. The suite starts it in `beforeAll`; `afterAll` removes only the container it started, with `docker rm -f`. Tests read or tamper with it through `docker exec <container> psql`. | in use (`e2e-pg`) |

Docker is used by `e2e-pg` only. If `docker info` fails, the suite throws in `beforeAll` and every test fails; only the explicit env flag `LAN_E2E_SKIP_PG=1` skips it (not set by default). Docker Desktop is started by hand (`open -a Docker`); the suite does not start it.

## Run

```bash
pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache
pnpm nx run api-gateway-e2e:e2e-pg --skip-nx-cache
pnpm nx run desktop-e2e:test:e2e --skip-nx-cache
```

Count the calls of each file from the source: `grep -cE "^test\(" tests/api-gateway/src/gateway.e2e.test.ts` counts the plain `test(` calls (68 for the SQLite file); the five `test.each` calls expand to 28 cases, so the run reports 96. The run output is the measured count.

Observed on 2026-11-30 after the certificate lifecycle commit `e421e7f` (macOS arm64, Bun 1.4.5, `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`): exit 0, `91 pass`, `0 fail`, `225 expect() calls`, `Ran 91 tests across 1 file` (125.23 s).

Observed on 2026-11-30 after the handshake commit `2b96c7b` (same command): exit 0, `96 pass`, `0 fail`, `243 expect() calls`, `Ran 96 tests across 1 file` (137.67 s).

Before `e421e7f`, after the review fixes: exit 0, `78 pass`, `0 fail`, `184 expect() calls`, `Ran 78 tests across 1 file` (99.39 s).

Observed on 2026-11-30 after the review fixes (macOS arm64, Bun 1.4.5, `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache`, real window server): exit 0, `10 pass`, `0 fail`.

Observed before the review fixes on 2026-11-30 (same machine): SQLite `49 pass`, `0 fail`, `132 expect() calls`; desktop 7 tests. These numbers are history only.

`e2e-pg` observed on 2026-11-28 (macOS arm64, Bun 1.4.5, Docker 29.9.3, pgvector 0.8.7 on PostgreSQL 17): exit 0, `9 pass`, `0 fail`, `72 expect() calls`; no container left (`docker ps -a --filter label=lan-e2e` empty).

`e2e-pg` observed on 2026-11-30, before the review fixes (macOS arm64, Bun 1.4.5, `pnpm run test:e2e:pg`, which ran `nx run api-gateway-e2e:e2e-pg --skip-nx-cache`): exit 0, `9 pass`, `0 fail`, `72 expect() calls`, 18.76 s. Docker `docker --version`: `Docker version 29.9.3, build 5457199` (server 29.9.3). Image `pgvector/pgvector:pg17`, `docker image inspect` id `sha256:ea96e1a928194d1e68177f53a4d05cf972ce6bbf2eeff6d7e94b447b95c6395c`; the test's container runs PostgreSQL 17.12 (`docker run --rm pgvector/pgvector:pg17 postgres --version`: `postgres (PostgreSQL) 17.12 (Debian 17.12-1.pgdg12+1)`). The pgvector version was not read on 2026-11-30 (0.8.7 is the 2026-11-28 reading). No container left (`docker ps -a --filter label=lan-e2e` empty). Docker Desktop was started with `open -a Docker` (daemon up after 10 s) and stopped afterwards; free disk was 30 Gi, above the 10 GiB threshold, so no Docker data was pruned.

Second run, same day, before the review fixes: after Docker Desktop was quit and restarted (its error dialog had reported "VM stopped unexpectedly" in between; text as reported to the agent, not captured in a log), `pnpm run test:e2e:pg` again exited 0 with `9 pass`, `0 fail`, `72 expect() calls`, 18.16 s; no container left. Root cause of the VM stop: not verified.

PostgreSQL suite after the review fixes (commits 249bde7 and f453608), 2026-11-30, after a Docker Desktop factory reset (Docker 29.9.3, `pgvector/pgvector:pg17` pulled again): exit 0, `9 pass`, `0 fail`, `72 expect() calls`, no container left. The pg code changes (ssl option, dead-client discard, advisory lock, migration re-check) ran under this suite; the ssl-enabled TLS path, the dead-client discard and the concurrent-boot race have no test of their own: not verified.

## Current tests: SQLite gateway suite (`test:e2e`, 96 cases)

The list has 73 titles: 68 `test(` calls and 5 `test.each` calls (numbers 13, 14, 32, 33 and 68). The five expand to 28 cases (5 + 5 + 6 + 8 + 4), so 68 + 28 = 96 cases, the count `bun test` reports. Items 69 to 73 were added with the handshake and are listed at the end, not at their position in the file.

Certificate lifecycle fixtures (tests 59 to 68): the certificates are built with the lib before the binary starts. `freshCa` and `caWithDaysLeft` call `createCa` (`caWithDaysLeft` sets the CA end date from `daysLeft`); `leafFor` calls `issueLeaf` with `days` and `now`; `writeCertFiles` writes them into `<base>/certs` (private keys 0600, certificates 0644); `generateCerts` runs `--generate-certs` on that base. Test 67 runs the supervisor with `certCheckIntervalMs: 300` and writes near-expiry leaves while it runs. Source: `tests/api-gateway/src/gateway.e2e.test.ts`. Review-fix tests are marked with their finding ID.

Health, index and assets:

1. GET /api/health answers 200 with JSON status ok
2. GET /api/health?db=1 answers ok for the database
3. GET / serves the Angular index
4. a hashed JS asset named by the index is served as JavaScript
5. a missing asset answers 404
6. an unknown route with Accept text/html falls back to the index
7. GET /api/nope answers the Nest JSON 404
8. an unknown /api path is never answered with the index
9. ngsw.json is served with no-cache as valid JSON listing the index
10. the service worker script is served as JavaScript with no-cache
11. the manifest is served as a web manifest with no-cache and is linked by the index
12. HEAD on the index answers the GET headers with no body (A03)
13. If-None-Match with %s answers %d on the index: 5 cases, equal tag, list that holds it, `*`, weak tag, another tag (A03, A24)
14. a path with %s answers 400: 5 cases, `%2f`, `%5c`, `%00`, backslash, `..` segment (A03)

Config and startup:

15. missing config exits 78, names the path on stderr and never listens
16. a config with an unknown key exits 78
17. an httpPort out of range exits 78
18. an httpsPort equal to httpPort exits 78
19. a PORT env different from the config is ignored
20. a config without the supervisor block exits 78 naming the block
21. a tls.extraNames entry with an IPv6 zone id exits 78 and names the field (A19)
22. a pg config whose ssl is not a boolean exits 78 naming db.ssl (A14)
23. a db.file with a separator exits 78 and creates no data dir
24. an unknown argument exits 2 with a usage line

Database and vectors:

25. first boot creates data, logs and certs with mode 0700 and the database file, and never config
26. existing data and logs directories left at mode 0755 become 0700 on boot (A13)
27. a missing config directory is not created by the boot
28. a second boot applies no migration again
29. a tampered migration checksum exits 70 with a db line and never listens
30. a vector inserted persists across a restart and is found nearest
31. nearest ranks by cosine without assuming unit length
32. a rejected insert (%s) answers %d and leaves stored data unchanged: 6 cases, non-numeric id, empty embedding, zero vector, non-numeric component, dimension mismatch (400), duplicate id (409)
33. nearest answers 400 for %s: 8 cases (no query, missing k, k 0, k 101, non-numeric k, non-numeric q component, q of the wrong dimension, zero q vector) (A10)

TLS and certificates:

34. --generate-certs prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database
35. --generate-certs writes the files with private keys 0600 and the directory 0700
36. a second --generate-certs leaves the CA certificate byte-identical
37. a changed extraNames reissues the leaf and keeps the CA
38. extraNames appear in the leaf SAN
39. HTTPS /api/health answers 200 verified against the generated CA
40. HTTPS without the CA is refused
41. the served leaf is issued and signed by the generated CA
42. plain HTTP with an allowed Host answers 308 to the exact HTTPS location
43. plain HTTP with an unknown Host answers 400 and never echoes it
44. POST on plain HTTP answers 405
45. --generate-certs prints a trust command whose quoted CA path survives a shell round trip (A21)

Supervisor and sidecar protocol:

46. stdout carries only JSON status lines and the gateway answers as soon as the first running line is read
47. the supervisor itself never listens: only its child holds the ports
48. stdin shutdown exits 0, reports stopped, closes the port and ends the child
49. stdin EOF exits 0, reports stopped, closes the port and ends the child
50. an invalid stdin line is dropped and the supervisor keeps running
51. a SIGKILLed child leads to restarting, then running with a new pid, and health answers again
52. more child failures than maxRestarts end in failed and exit 75
53. a stable run resets the restart counter
54. a child that never reports ready is killed at readyTimeoutMs and ends in failed
55. a child that exits before ready is restarted and the supervisor ends in failed with exit 75
56. killing the supervisor with SIGKILL makes the child exit
57. the CA key becomes unreadable after the first boot and the supervised gateway still reaches running (A01)
58. a busy HTTP port makes the child exit before ready: the supervisor ends failed with 75 and never reports running (A02)

Certificate lifecycle (S5):

59. an expired CA exits 70, names its expiry date and file, and never listens
60. a CA expiring in less than 90 days boots and warns on stderr with its expiry date and the days left
61. an orphan CA private key is recovered: a new CA pair is created, logged, and the gateway reaches running
62. an orphan CA certificate without its private key exits 70 and names the missing file as unrecoverable
63. an expired leaf under a live CA is reissued and the new leaf verifies against the CA
64. a leaf expiring in less than 30 days is reissued
65. a leaf whose key does not match its certificate is reissued with a matching key
66. a leaf issued when the CA has 20 days left ends with the CA and the next boot keeps its bytes
67. a leaf that turns near expiry while the supervisor runs is reissued by a planned restart that does not use the restart budget
68. supervisor.certCheckIntervalMs (%s) exits 78 and names the field: 4 cases, missing, a string, zero, a fraction
69. the gateway child on a never-migrated database exits 70 with one db line saying it is not migrated and never listens
70. the gateway child on a database newer than this build exits 70 with one db line saying it is newer and never listens
71. the gateway child whose last applied checksum differs exits 70 with one db line naming the checksum and never listens
72. a supervised boot writes the app_meta runtime_version row
73. a gateway child boot never writes app_meta

## Current tests: PostgreSQL suite (`e2e-pg`, 9 tests)

From `tests/api-gateway/src-pg/gateway-pg.e2e.test.ts`:

1. boots on pg, applies the migration once and not again on the second boot
2. two supervisors started together on an empty database apply each migration exactly once
3. the same vectors give the same ordering and similarity on pg and on SQLite
4. a wrong password exits 70 with one db line, never listens and never echoes the password
5. a passwordFile with a loose mode exits 78 before any connection and never listens
6. a role that cannot create the vector extension exits 70 with a db line naming it
7. a tampered applied checksum exits 70 with a db line and never listens
8. inserted vectors persist across a restart and are found nearest
9. a rejected insert answers 400 or 409 and leaves the stored rows unchanged

No pg test covers `ssl: true` (TLS to PostgreSQL): not verified by a test.

## Current tests: desktop suite (`desktop-e2e`, 10 tests)

Run with `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (or `pnpm run test:e2e` for both the SQLite and desktop suites). It builds the desktop host (Cargo target outside the repo) and drives the real binary; the host opens a real window, so it needs a window server (macOS). The suite refuses to start while a `lan-desktop` process is running (B10).

`--check-ca` (7 tests):

1. refuses a symlink that points at a valid CA
2. refuses a file larger than 64 KiB
3. refuses a file that contains a private key block
4. refuses a certificate that is not a CA
5. accepts the generated CA and prints the fingerprint `--generate-certs` prints
6. refuses a valid CA followed by a second PEM block (B02)
7. refuses a valid CA followed by garbage (B02)

Host and sidecar lifecycle (3 tests):

8. starts the sidecar, serves /api/health over HTTPS, and stops the sidecar on SIGTERM
9. derives the window host from a 0.0.0.0 bind: the gateway answers on 127.0.0.1 and stops on SIGTERM (B03)
10. refuses to spawn the sidecar when the HTTPS port is busy

Result after the review fixes (2026-11-30): exit 0, `10 pass`, `0 fail`.

## Not verified

- Concurrent inserts into an empty `vectors` table with different dimensions on pg: a transaction-level advisory lock was added (A05), but no test runs two inserts at once. Not verified by a test.
- The PostgreSQL ssl-enabled connection, the dead-client discard (A04) and the concurrent dimension and migration races (A05, A06) have no test that provokes them: not verified. The suites themselves pass (SQLite 96 after `2b96c7b`; desktop 10 after `e421e7f`; PostgreSQL 9 on 2026-11-30 after `2b96c7b`, as recorded in the task brief).
- The `older` branch of the child handshake (an applied version below the shipped one): no test. The PostgreSQL handshake path is covered only through the supervised pg suite (`tests/api-gateway/src-pg/`); no pg test isolates it.
- The suite on any platform other than macOS arm64.
- Lifecycle, not verified by a test: the periodic check error path; a CA that expires while the supervisor runs (the repeated warning); the timer that must not keep a stopping supervisor alive; a leaf renewed while a child is starting; the kill of a planned-restart child after `stopGraceMs` (code only); the rotation sequence as a whole ([ca-rotation.md](../operations/ca-rotation.md)).
- The expired CA, the orphan CA keys and the boot warning are tested (items 59 to 62); their remaining limits are listed in [ADR-004](../architecture/adr/ADR-004-certificate-lifecycle.md).
- Hashed-name immutability rule and the newer media types of serve-blob: no test.
- Trusting the CA in the macOS keychain: the gateway only prints the command; the desktop tray runs its own `security` call (`-p ssl`); the effect of `-p ssl` in the keychain was never run: not verified.
- The suite against a binary that was not built on the same machine.
- The service worker registering in a browser, and not registering under `web:serve`: the suite has no browser, and the compiled binary carries the production build only.
- Desktop GUI effects (tray items, close-to-tray, navigation filter on a real navigation, new-window denial, splash rendering, keychain prompt of Trust CA, autostart toggle, CSP effect on the splash): not verified, needs GUI automation (no UI driver in the repo).
