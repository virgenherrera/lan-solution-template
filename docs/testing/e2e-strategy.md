# E2E strategy

[Home](../../README.md) | [Docs](../README.md) | [Overview](../architecture/overview.md)

Rules come from [AGENTS.md](../../AGENTS.md). The only tests are app-level black-box E2E through the assembled app. There are no unit or integration suites.

## What the suite starts

Suite file: `apps/api-gateway-e2e/src/gateway.e2e.test.ts`. Runner: `bun test`.

| Item | Value |
|---|---|
| Subject | The compiled binary `dist/api-gateway`, copied into a fresh temp base dir per test. |
| Environment | `/usr/bin/env -i`: empty, plus only the variables a test passes. |
| Config | `<base>/config/config.json`, written by the test with a free port from `freePort()`. |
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
| `startupFailure(config, env?)` | Runs the binary with the given config text (`null` = no file) and returns exit code and stderr. |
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
| SQLite | A real SQLite file in a temp base dir. | not built (no database code exists) |
| PostgreSQL | A real server in a container. | not built (no database code exists) |

Docker is not used by any current test.

## Run

```bash
pnpm nx run api-gateway-e2e:e2e --skip-nx-cache
```

Observed on 2026-11-28 (macOS arm64, Bun 1.4.5): exit 0, `10 pass`, `0 fail`, `27 expect() calls`.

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

## Not verified

- The suite on any platform other than macOS arm64.
- The suite against a binary that was not built on the same machine.
