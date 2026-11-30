# E2E strategy

[Home](../../README.md) | [Docs](../README.md) | [Overview](../architecture/overview.md)

Rules come from [AGENTS.md](../../AGENTS.md). The only tests are app-level black-box E2E through the assembled app. There are no unit or integration suites.

## What the suite starts

Suite files: `tests/api-gateway/src/gateway.e2e.test.ts` (target `test:e2e`, SQLite) and `tests/api-gateway/src-pg/gateway-pg.e2e.test.ts` (target `e2e-pg`, PostgreSQL). Runner: `bun test`.

| Item | Value |
|---|---|
| Subject | The compiled binary `dist/api-gateway`, copied into a fresh temp base dir per test. |
| Environment | `/usr/bin/env -i`: empty, plus only the variables a test passes. |
| Stdin | `pipe`, kept open: the supervisor treats stdin EOF as a shutdown command, so a closed stdin would stop it at once. |
| Config | `<base>/config/config.json`, written by the test with a free port from `freePort()` and `db` `{engine: sqlite, file: app.sqlite}` and a `supervisor` block with shrunken timings (backoff base 50 ms, grace 5 s); the shipped example keeps the values of the old supervisor. |
| Working directory | An unrelated temp dir, so the cwd is not the base. |
| Cleanup | `finally` kills the process and removes the temp dirs. |
| Build | None by hand: the Nx targets `api-gateway-e2e:test:e2e` and `api-gateway-e2e:e2e-pg` depend on `api-gateway:build`, which depends on `web:build`. |

Reproduce: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets["test:e2e"] | {dependsOn, command: .options.command}'` (same for `.targets["e2e-pg"]`)

```
{"dependsOn":["api-gateway:build"],"command":"bun test ./src/"}
```

## Helpers in the suite

| Helper | Use |
|---|---|
| `withGateway(act, env?)` | Starts the binary with a valid config, waits for `/api/health`, runs `act(baseUrl)`, always cleans up. |
| `startupFailure(config, env?)` | Runs the binary with the given config text (`null` = no file) and returns exit code, stderr and whether `data` and `config` exist. |
| `makeGatewayBase(db?)` / `runGateway(dir, port, act)` | Prepare a base with a valid config, then start the binary in it; call `runGateway` twice on one base to test a restart. |
| `withSupervisor(overrides, act, prepare?)` | Starts the supervisor (no arguments) with stdin open and `supervisor` config overrides, collects stdout status lines and stderr, always stops it and its child pids in `finally`. `prepare` may occupy a port. |
| `makeBase(config)` | Creates the temp base dir with the binary and optional config. |
| `freePort()` | Asks the OS for a free port. |

## Add a test

1. Pick one behavior, visible from outside: an HTTP response or a process exit code and stderr.
2. Write one `test('<behavior in plain words>', ...)` with one flow: Arrange (config text, env), Act (one call to `withGateway` or `startupFailure`), Assert (status, headers, body, exit code).
3. Do not read internals. Do not import code from `apps/api-gateway/src`.
4. Run the suite (below) and confirm the new test passes and the others still pass.

## What may be mocked

Only a system edge: the clock, the network beyond the app, the OS process table, the filesystem API of a host service, an external HTTP service. Assert with spies: `toHaveBeenCalledTimes`, `toHaveBeenCalledWith`, `not.toHaveBeenCalled`. Never mock the app, its modules, or the database. The current suite mocks nothing.

## Databases

| Engine | Rule | Status |
|---|---|---|
| SQLite | A real SQLite file in a temp base dir (`<base>/data/app.sqlite`); tests read it with `bun:sqlite` only to tamper with or inspect it. | in use |
| PostgreSQL | A real `pgvector/pgvector:pg17` container, name `lan-e2e-pg`, label `lan-e2e`, host port random in 42400-42499, throwaway password (a random UUID), one new database per test. The suite starts it in `beforeAll` and runs `docker rm -f lan-e2e-pg` in `afterAll`. Tests read or tamper with it through `docker exec lan-e2e-pg psql`. | in use (`e2e-pg`) |

Docker is used by `e2e-pg` only. If `docker info` fails, the suite throws in `beforeAll` and every test fails; only the explicit env flag `LAN_E2E_SKIP_PG=1` skips it (not set by default). Docker Desktop is started by hand (`open -a Docker`); the suite does not start it.

## Run

```bash
pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache
pnpm nx run api-gateway-e2e:e2e-pg --skip-nx-cache
```

`e2e-pg` observed on 2026-11-28 (macOS arm64, Bun 1.4.5, Docker 29.9.3, pgvector 0.8.7 on PostgreSQL 17): exit 0, `9 pass`, `0 fail`, `72 expect() calls`; no container left (`docker ps -a --filter label=lan-e2e` empty).

`e2e-pg` observed on 2026-11-30 (macOS arm64, Bun 1.4.5, `pnpm run test:e2e:pg`, which ran `nx run api-gateway-e2e:e2e-pg --skip-nx-cache`): exit 0, `9 pass`, `0 fail`, `72 expect() calls`, 18.76 s. Docker `docker --version`: `Docker version 29.9.3, build 5457199` (server 29.9.3). Image `pgvector/pgvector:pg17`, `docker image inspect` id `sha256:ea96e1a928194d1e68177f53a4d05cf972ce6bbf2eeff6d7e94b447b95c6395c`; the test's container runs PostgreSQL 17.12 (`docker run --rm pgvector/pgvector:pg17 postgres --version`: `postgres (PostgreSQL) 17.12 (Debian 17.12-1.pgdg12+1)`). The pgvector version was not read on 2026-11-30 (0.8.7 is the 2026-11-28 reading). No container left (`docker ps -a --filter label=lan-e2e` empty). Docker Desktop was started with `open -a Docker` (daemon up after 10 s) and stopped afterwards; free disk was 30 Gi, above the 10 GiB threshold, so no Docker data was pruned.

Second run, same day: after Docker Desktop was quit and restarted (its error dialog had reported "VM stopped unexpectedly" in between; text as reported to the agent, not captured in a log), `pnpm run test:e2e:pg` again exited 0 with `9 pass`, `0 fail`, `72 expect() calls`, 18.16 s; no container left. Root cause of the VM stop: not verified.

Observed on 2026-11-30 (macOS arm64, Bun 1.4.5): exit 0, `49 pass`, `0 fail`, `132 expect() calls`. Every test boots the gateway through HTTPS and trusts only the CA the binary generated (`tls: { ca }` on `fetch`); verification is never disabled.

## Current tests

From the run above:

1. GET /api/health answers 200 with JSON status ok
2. GET / serves the Angular index
3. a hashed JS asset named by the index is served as JavaScript
4. a missing asset answers 404
5. an unknown route with Accept text/html falls back to the index
6. GET /api/nope answers the Nest JSON 404
7. missing config exits 78, names the path on stderr and never listens
8. a config with an unknown key exits 78
9. an httpPort out of range exits 78
10. a PORT env different from the config is ignored
11. first boot creates data, logs and certs with mode 0700 and the database file, and never config
12. a missing config directory is not created by the boot
13. a second boot applies no migration again
14. a tampered migration checksum exits 70 with a db line and never listens
15. a db.file with a separator exits 78 and creates no data dir
16. GET /api/health?db=1 answers ok for the database
17. a vector inserted persists across a restart and is found nearest
18. nearest ranks by cosine without assuming unit length
19. a rejected insert answers 400 and leaves stored data unchanged
20. nearest answers 400 on bad query input
21. --generate-certs prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database
22. --generate-certs writes the files with private keys 0600 and the directory 0700
23. a second --generate-certs leaves the CA certificate byte-identical
24. a changed extraNames reissues the leaf and keeps the CA
25. extraNames appear in the leaf SAN
26. HTTPS /api/health answers 200 verified against the generated CA
27. HTTPS without the CA is refused
28. the served leaf is issued and signed by the generated CA
29. plain HTTP with an allowed Host answers 308 to the exact HTTPS location
30. plain HTTP with an unknown Host answers 400 and never echoes it
31. POST on plain HTTP answers 405
32. an httpsPort equal to httpPort exits 78
33. stdout carries only JSON status lines and the gateway answers as soon as the first running line is read
34. the supervisor itself never listens: only its child holds the ports
35. stdin shutdown exits 0, reports stopped, closes the port and ends the child
36. stdin EOF exits 0, reports stopped, closes the port and ends the child
37. an invalid stdin line is dropped and the supervisor keeps running
38. a SIGKILLed child leads to restarting, then running with a new pid, and health answers again
39. more child failures than maxRestarts end in failed and exit 75
40. a stable run resets the restart counter
41. a child that never reports ready is killed at readyTimeoutMs (1 ms, so the timer always wins over the child boot) and ends in failed
42. a child that exits before ready (HTTPS port blocked) is restarted and the supervisor ends in failed with exit 75, reporting `before ready` and no ready timeout
43. killing the supervisor with SIGKILL makes the child exit
44. a config without the supervisor block exits 78 naming the block
45. an unknown argument exits 2 with a usage line
46. ngsw.json is served with no-cache as valid JSON listing the index
47. the service worker script is served as JavaScript with no-cache
48. the manifest is served as a web manifest with no-cache and is linked by the index
49. an unknown /api path is never answered with the index

## Current pg tests (`e2e-pg`)

1. boots on pg, applies the migration once and not again on the second boot
2. two supervisors started together on an empty database apply each migration exactly once
3. the same vectors give the same ordering and similarity on pg and on SQLite
4. a wrong password exits 70 with one db line, never listens and never echoes the password
5. a passwordFile with a loose mode exits 78 before any connection and never listens
6. a role that cannot create the vector extension exits 70 with a db line naming it
7. a tampered applied checksum exits 70 with a db line and never listens
8. inserted vectors persist across a restart and are found nearest
9. a rejected insert answers 400 or 409 and leaves the stored rows unchanged

## Not verified

- Concurrent inserts into an empty `vectors` table with different dimensions on pg (the API check and the insert are not one atomic step there).
- The suite on any platform other than macOS arm64.
- Leaf reissue on expiry (30 days) and on a key mismatch: no test.
- Trusting the CA in the macOS keychain: the app only prints the command; it was never run.
- The suite against a binary that was not built on the same machine.
- The service worker registering in a browser, and not registering under `web:serve`: the suite has no browser, and the compiled binary carries the production build only.

## Desktop host (`desktop-e2e`)

Run with `pnpm nx run desktop-e2e:test:e2e` (or `pnpm run test:e2e` for both suites). It builds the desktop host (Cargo target outside the repo) and drives the real binary; the host opens a real window, so it needs a window server (macOS). 7 tests pass in the last run:

1. `--check-ca` refuses a symlink that points at a valid CA
2. `--check-ca` refuses a file larger than 64 KiB
3. `--check-ca` refuses a file that contains a private key block
4. `--check-ca` refuses a certificate that is not a CA
5. `--check-ca` accepts the generated CA and prints the fingerprint `--generate-certs` prints
6. the sidecar comes up behind HTTPS and dies with the host on SIGTERM
7. the host refuses to spawn the sidecar when the HTTPS port is busy (exit 70, no listener)

Not verified: needs GUI automation. Tray items, close-to-tray, the navigation filter on a real navigation, new-window denial, splash rendering, the keychain prompt of Trust CA, the autostart toggle, and the CSP effect on the splash.
