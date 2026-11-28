# E2E strategy

[Home](../../README.md) | [Docs](../README.md) | [Overview](../architecture/overview.md)

Rules come from [AGENTS.md](../../AGENTS.md). The only tests are app-level black-box E2E through the assembled app. There are no unit or integration suites.

## What the suite starts

Suite file: `apps/api-gateway-e2e/src/gateway.e2e.test.ts`. Runner: `bun test`.

| Item | Value |
|---|---|
| Subject | The compiled binary `dist/api-gateway`, copied into a fresh temp base dir per test. |
| Environment | `/usr/bin/env -i`: empty, plus only the variables a test passes. |
| Stdin | `pipe`, kept open: the supervisor treats stdin EOF as a shutdown command, so a closed stdin would stop it at once. |
| Config | `<base>/config/config.json`, written by the test with a free port from `freePort()` and `db` `{engine: sqlite, file: app.sqlite}` and a `supervisor` block with shrunken timings (backoff base 50 ms, grace 5 s); the shipped example keeps the FINDINGS values. |
| Working directory | An unrelated temp dir, so the cwd is not the base. |
| Cleanup | `finally` kills the process and removes the temp dirs. |
| Build | None by hand: the Nx target `api-gateway-e2e:e2e` depends on `api-gateway:compile`, which depends on `web:build`. |

Reproduce: `pnpm nx show project api-gateway-e2e --json | jq -c '.targets.e2e | {dependsOn, command: .options.command}'`

```
{"dependsOn":["api-gateway:compile"],"command":"bun test"}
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
| PostgreSQL | A real server in a container. | not built (no PostgreSQL adapter exists) |

Docker is not used by any current test.

## Run

```bash
pnpm nx run api-gateway-e2e:e2e --skip-nx-cache
```

Observed on 2026-11-28 (macOS arm64, Bun 1.4.5): exit 0, `44 pass`, `0 fail`, `113 expect() calls`. Every test boots the gateway through HTTPS and trusts only the CA the binary generated (`tls: { ca }` on `fetch`); verification is never disabled.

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
41. a child that never reports ready is killed at readyTimeoutMs and ends in failed
42. killing the supervisor with SIGKILL makes the child exit
43. a config without the supervisor block exits 78 naming the block
44. an unknown argument exits 2 with a usage line

## Not verified

- The suite on any platform other than macOS arm64.
- Leaf reissue on expiry (30 days) and on a key mismatch: no test.
- Trusting the CA in the macOS keychain: the app only prints the command; it was never run.
- The suite against a binary that was not built on the same machine.
