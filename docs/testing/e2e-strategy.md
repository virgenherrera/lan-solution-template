# E2E strategy

[Home](../../README.md) | [Docs](../README.md) | [Overview](../architecture/overview.md)

Rules come from [AGENTS.md](../../AGENTS.md). The only tests are app-level black-box E2E through the assembled app. There are no unit or integration suites.

Counts at a glance (re-count with the commands in "Run"): SQLite gateway suite 93 tests across 9 files. Measured on 2026-12-07 after the ctl role was added: `93 pass`, `0 fail`, `Ran 93 tests across 9 files` (164.95 s); the 85 tests measured on 2026-12-03 plus the 8 of `ctl.e2e.test.ts`; the per-file counts below are from 2026-12-03 and were not re-counted. The desktop suite was measured after T19 (`3 pass`) and was not re-run for this change. The PostgreSQL suite (9 tests) was removed from the tree on 2026-12-03; it is readable at commit `436bd44` (`git show 436bd44:tests/api-gateway/src-pg/gateway-pg.e2e.test.ts`).

## What the suite starts

Suite files: `tests/api-gateway/src/gateway.e2e.test.ts` (target `test:e2e`, SQLite) and `tests/api-gateway/src/plugins-disk.e2e.test.ts`. Runner: `bun test --timeout 60000` (review finding A07).

| Item | Value |
|---|---|
| Subject | The compiled binary `dist/api-gateway`, copied into a fresh temp base dir per test. |
| Environment | `/usr/bin/env -i`: empty, plus only the variables a test passes. |
| Stdin | `pipe`, kept open: the supervisor treats stdin EOF as a shutdown command, so a closed stdin would stop it at once. |
| Config | `<base>/config/config.json`, written by the test with one free port (`net.port`), no `tls` block unless the test sets one, `db` `{engine: sqlite, file: app.sqlite}` and a `supervisor` block with shrunken timings (backoff base 50 ms, grace 5 s); the shipped example keeps the values of the old supervisor. |
| Working directory | An unrelated temp dir, so the cwd is not the base. |
| Cleanup | `finally` kills the process and removes the temp dirs. Every spawned child is bounded by a timeout and killed in `finally` (review finding A09). |
| Build | None by hand: the Nx targets `api-gateway-e2e:test:e2e` depends on `api-gateway:build`, which depends on `web:build`. |

Reproduce: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets["test:e2e"] | {dependsOn, command: .options.command}'`

```
{"dependsOn":["api-gateway:build"],"command":"bun test --timeout 60000 ./src/"}
```

## Helpers in the suite

| Helper | Use |
|---|---|
| `withGateway(act, env?)` | Starts the binary with a valid config, waits for `/api/health`, runs `act(baseUrl)`, always cleans up. Readiness throws after its attempts (A08). |
| `startupFailure(config, env?)` | Runs the binary with the given config text (`null` = no file) and returns exit code, stderr and whether `data` and `config` exist. |
| `makeGatewayBase(db?, tls?, supervisor?)` / `runGateway(dir, port, act)` | Prepare a base with a valid config (one port), then start the binary in it and wait until the port accepts a connection; the base URL is `http://127.0.0.1:<port>` (`https` only when the config has `tls`). Call `runGateway` twice on one base to test a restart. |
| `tfetch(url, init?)` / `rawRequest(base, path)` | Plain `fetch` and a raw `node:http` request over http; kept as the shared entry points of the old https helpers. |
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

SQLite is the only engine: PostgreSQL and its Docker fixture were removed on 2026-12-03 because the reference targets small LAN devices where a single-file embedded database is the engine (owner's decision; overhead of a database server: not measured) and running a database server is out of scope. The removed suite and its measurements are readable at commit `436bd44`.

## Run

```bash
pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache
pnpm nx run desktop-e2e:test:e2e --skip-nx-cache
```

Count the calls of each file from the source: `grep -cE "^test\(" tests/api-gateway/src/gateway.e2e.test.ts` counts the plain `test(` calls (51 for the gateway file, 2 in `plugins-disk.e2e.test.ts`); the seven `test.each` calls of the gateway file expand to 32 cases, so the run reports 85. The run output is the measured count.

Observed on 2026-12-02 after T18 (macOS arm64, Bun 1.4.5, `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`): exit 0, `80 pass`, `0 fail`, `228 expect() calls`, `Ran 80 tests across 2 files` (111.73 s). `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache`: exit 0, 10 tests (`Ran 10 tests across 1 file`).

Observed on 2026-11-30 after the certificate lifecycle commit `e421e7f` (macOS arm64, Bun 1.4.5, `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`): exit 0, `91 pass`, `0 fail`, `225 expect() calls`, `Ran 91 tests across 1 file` (125.23 s).

Observed on 2026-11-30 after the handshake commit `2b96c7b` (same command): exit 0, `96 pass`, `0 fail`, `243 expect() calls`, `Ran 96 tests across 1 file` (137.67 s).

Before `e421e7f`, after the review fixes: exit 0, `78 pass`, `0 fail`, `184 expect() calls`, `Ran 78 tests across 1 file` (99.39 s).

Observed on 2026-11-30 after the review fixes (macOS arm64, Bun 1.4.5, `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache`, real window server): exit 0, `10 pass`, `0 fail`.

Observed before the review fixes on 2026-11-30 (same machine): SQLite `49 pass`, `0 fail`, `132 expect() calls`; desktop 7 tests. These numbers are history only.

## Current tests: gateway suites (`test:e2e`, 93 cases)

Files: `tests/api-gateway/src/gateway.e2e.test.ts` and `tests/api-gateway/src/plugins-disk.e2e.test.ts`. The source holds 53 `test(` calls and 7 `test.each` calls (60 titles); the `test.each` calls expand to 32 cases, so the 2026-12-03 run reports 85. The list below was extracted before T20 and is not re-extracted: the child registry and stub extension host titles are missing from it (not verified against the source line by line). The titles were extracted from the source (the `%s`, `%d` are the `test.each` placeholders). The TLS-about tests of the removed generated CA (certificate creation, CA and leaf lifecycle, renewal, redirect 308, `--generate-certs`: 29 plus their `test.each` cases) were deleted in T18 with the code they tested.

Transport fixtures: `tests/api-gateway/src/self-signed.ts` builds a self-signed ECDSA P-256 certificate for 127.0.0.1 and localhost with `node:crypto` (the gateway never creates certificates); the https and missing-file tests write it, or part of it, into `<base>/certs/` before the binary starts.

1. GET /api/health answers 200 with JSON status ok
2. GET / serves the Angular index
3. a hashed JS asset named by the index is served as JavaScript
4. a missing asset answers 404
5. an unknown route with Accept text/html falls back to the index
6. GET /api/nope answers the Nest JSON 404
7. ngsw.json is served with no-cache as valid JSON listing the index
8. the service worker script is served as JavaScript with no-cache
9. the manifest is served as a web manifest with no-cache and is linked by the index
10. an unknown /api path is never answered with the index
11. missing config exits 78, names the path on stderr and never listens
12. a config with an unknown key exits 78
13. a port out of range exits 78
14. a PORT env different from the config is ignored
15. without a tls block the gateway serves plain http on net.port
16. with tls files the gateway serves https on net.port, trusted only through the configured certificate, and starts no redirect listener
17. a configured tls %s missing exits 70 with one tls line, never listens and creates no certificate (test.each)
18. the supervisor with a configured but missing tls file never reports running and never listens
19. a tls block with %s exits 78 naming the field (test.each)
20. a net block that still carries httpPort and httpsPort exits 78
21. first boot creates data and logs with mode 0700 and the database file, and never config
22. a missing config directory is not created by the boot
23. a second boot applies no migration again
24. a tampered migration checksum exits 70 with a db line and never listens
25. the gateway child on a never-migrated database exits 70 with one db line saying it is not migrated and never listens
26. the gateway child on a database newer than this build exits 70 with one db line saying it is newer and never listens
27. the gateway child whose last applied checksum differs exits 70 with one db line naming the checksum and never listens
28. the gateway child on a base with no data directory exits 70 with one db line saying the database file does not exist and creates nothing
29. a supervised boot writes the app_meta runtime_version row
30. a gateway child boot never writes app_meta
31. a db.file with a separator exits 78 and creates no data dir
32. GET /api/health?db=1 answers ok for the database
33. a vector inserted persists across a restart and is found nearest
34. nearest ranks by cosine without assuming unit length
35. a rejected insert (%s) answers %d and leaves stored data unchanged (test.each)
36. nearest answers 400 for %s (test.each)
37. stdout carries only JSON status lines and the gateway answers as soon as the first running line is read
38. the supervisor itself never listens: only its child holds the ports
39. stdin shutdown exits 0, reports stopped, closes the port and ends the child
40. stdin EOF exits 0, reports stopped, closes the port and ends the child
41. an invalid stdin line is dropped and the supervisor keeps running
42. a SIGKILLed child leads to restarting, then running with a new pid, and health answers again
43. more child failures than maxRestarts end in failed and exit 75
44. a stable run resets the restart counter
45. a child that never reports ready is killed at readyTimeoutMs and ends in failed
46. a child that exits before ready is restarted and the supervisor ends in failed
47. killing the supervisor with SIGKILL makes the child exit
48. a config without the supervisor block exits 78 naming the block
49. an unknown argument exits 2 with a usage line
50. a path with %s answers 400 (test.each)
51. HEAD on the index answers the GET headers with no body
52. If-None-Match with %s answers %d on the index (test.each)
53. existing data and logs directories left at mode 0755 become 0700 on boot
54. a file under base/plugins is served over http with the embedded-asset rules, and a directory is not listed
55. a traversal path and a missing plugins dir are rejected without leaking a path

## Current tests: desktop suite (`desktop-e2e`, 3 tests)

Run with `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` (or `pnpm run test:e2e` for both the SQLite and desktop suites). It builds the desktop host (Cargo target outside the repo) and drives the real binary; the host opens a real window, so it needs a window server (macOS). The suite refuses to start while a `lan-desktop` process is running (B10).


Host and sidecar lifecycle (3 tests):

1. starts the sidecar, serves /api/health over http, and stops the sidecar on SIGTERM
2. derives the window host from a 0.0.0.0 bind: the gateway answers on 127.0.0.1 and stops on SIGTERM (B03)
3. refuses to spawn the sidecar when the port is busy

Result after T19 (2026-12-02): exit 0, `3 pass`, `0 fail`.

## Not verified

- The `older` branch of the child handshake (an applied version below the shipped one): no test.
- The suite on any platform other than macOS arm64.
- Hashed-name immutability rule and the newer media types of serve-blob: no test.
- The suite against a binary that was not built on the same machine.
- The service worker registering in a browser, and not registering under `web:serve`: the suite has no browser, and the compiled binary carries the production build only.
- Desktop GUI effects (tray items, close-to-tray, navigation filter on a real navigation, new-window denial, splash rendering, autostart toggle, CSP effect on the splash): not verified, needs GUI automation (no UI driver in the repo).
