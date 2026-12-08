# R2 E2: extension host as a Nest microservice

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T2, S1-S4, criterion E2 in S3). Spike: `tools/spikes/r2-microservice/`. Nothing under `apps/`, `libs/` or `tools/spikes/r1-js-services/` changed.

## What was run

`bash tools/spikes/r2-microservice/run.sh` (once). It does, in order:

- `build.sh`: the r1 runtime, unchanged (`tools/spikes/r1-js-services/runtime.ts`), compiled with `bun build --compile --target=bun-linux-arm64 --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace` from a scratch cwd. One copy (hard link) per variant directory, because the runtime loads `services/<id>.js` next to its own binary.
- `build.sh`: every service is `bun build --target=bun --format=esm --tsconfig-override apps/api-gateway/tsconfig.json` (no `--compile`, no minify), one JS file:
  - `stub/services/extension-host.js`: `r1-js-services/extension-host.ts` (control, 389 bytes, same file as r1, re-measured here).
  - `ipc/services/extension-host.js` from `host-ipc.ts`, variant (a): `NestFactory.createMicroservice(HostModule, { strategy: new ProcessIpcStrategy() })`. `ProcessIpcStrategy extends Server implements CustomTransportStrategy`: `listen()` subscribes `process.on('message')`, looks up the handler of `message.kind` (`@MessagePattern('ping')` returns `'pong'`) and answers with `process.send({ kind: 'pong' })`; `close()` removes the listener. After `app.listen()` it sends `{ kind: 'ready' }`; `shutdown` and `disconnect` call `app.close()` and `process.exit(0)` (like `extension-host.command.ts`).
  - `tcp/services/extension-host.js` from `host-tcp.ts`, variant (b): `createMicroservice(HostModule, { transport: Transport.TCP, options: { host: '127.0.0.1', port: 4000 } })`, `@MessagePattern('ping')` returns `'pong'`; `ready` over IPC, `shutdown`/`disconnect` as in (a). The ping is sent over TCP (see below), not over IPC.
  - `gateway.js` (171 bytes, `setInterval` keep-alive) and `migrate.js` (8 bytes, `export {};`) are stand-ins so the unchanged r1 supervisor can run; they are not Nest and not measured.
  - `@nestjs/microservices` is bundled in (a) and (b). Only the optional packages it cannot resolve are external, see "What the non-compile bundle needs".
- `measure.sh` inside `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh`. Per variant, 3 runs, each: start `/w/<variant>/runtime` (no argument = r1 supervisor, which spawns migrate, gateway and extension-host and sends IPC `ping` when the host says `ready`), wait for `extension-host ready` in the log, sleep 5 s, ping, read `Pss` and `Rss` from `/proc/<pid>/smaps_rollup` of the process whose cmdline starts with `/w/<variant>/runtime --service extension-host`, SIGTERM the supervisor. Ping per variant: stub and (a) are checked by the supervisor log line `extension-host pong` (IPC); (b) is checked by `measure.sh` over bash `/dev/tcp/127.0.0.1/4000` with the Nest TCP frame `<byte length>#<json>` (body `{"pattern":"ping","data":{},"id":"1"}`), expecting `"response":"pong"` in the reply.

## What the non-compile bundle needs

`bash tools/spikes/r2-microservice/probe-externals.sh` bundles `host-ipc.ts` and `host-tcp.ts` with no `-e` at all. Both fail with bun exit 1 and the same errors (count = number of resolve sites):

```
   1 error: Could not resolve: "@grpc/grpc-js". Maybe you need to "bun install"?
   2 error: Could not resolve: "@nats-io/transport-node". Maybe you need to "bun install"?
   2 error: Could not resolve: "@nestjs/websockets/socket-module.js". Maybe you need to "bun install"?
   2 error: Could not resolve: "amqp-connection-manager". Maybe you need to "bun install"?
   2 error: Could not resolve: "amqplib". Maybe you need to "bun install"?
   2 error: Could not resolve: "class-transformer". Maybe you need to "bun install"?
   1 error: Could not resolve: "class-validator". Maybe you need to "bun install"?
   2 error: Could not resolve: "ioredis". Maybe you need to "bun install"?
   2 error: Could not resolve: "kafkajs". Maybe you need to "bun install"?
   2 error: Could not resolve: "mqtt". Maybe you need to "bun install"?
```

Sample site: `client-rmq.js:215`: `await loadPackage('amqplib', ClientRMQ.name, () => import('amqplib'))`. These are optional peers of `@nestjs/microservices` (and `@nestjs/websockets`, `class-validator`, `class-transformer` that `@nestjs/common`/`@nestjs/core` load lazily); bun resolves lazy `import()` statically, so each needs `-e`. The ten externals used (in `externals.sh`): `@grpc/grpc-js`, `@nats-io/transport-node`, `@nestjs/websockets/*`, `amqp-connection-manager`, `amqplib`, `class-transformer`, `class-validator`, `ioredis`, `kafkajs`, `mqtt`. The ADR-001 R1 list has `@nestjs/microservices` and `@nestjs/microservices/*` external; here they are bundled and instead seven transport-client packages (`@grpc/grpc-js`, `@nats-io/transport-node`, `amqp-connection-manager`, `amqplib`, `ioredis`, `kafkajs`, `mqtt`) are external, plus the same `@nestjs/websockets/*`, `class-validator`, `class-transformer`. With the ten externals, `@nestjs/microservices` is inside the bundle (891 modules) and nothing else is needed to load it: no `@nestjs/microservices` package exists next to the bundle at runtime in the container (only `/w/<variant>/runtime` and `services/`). Those lazy imports are never executed by the custom-strategy and TCP server paths (the runs reached `ready`), but a service that used e.g. the RMQ client would fail at that call (not exercised).

## Numbers (container linux/arm64, 512 MB, 2 CPUs; extension host process only)

Raw output of `measure.sh`:

| variant | run | PSS kB | RSS kB | ready | ping/pong |
|---|---|---|---|---|---|
| stub | 1 | 12,801 | 26,792 | yes | yes (IPC) |
| stub | 2 | 13,029 | 26,872 | yes | yes (IPC) |
| stub | 3 | 13,077 | 26,816 | yes | yes (IPC) |
| (a) ipc | 1 | 43,065 | 57,040 | yes | yes (IPC) |
| (a) ipc | 2 | 43,060 | 57,060 | yes | yes (IPC) |
| (a) ipc | 3 | 43,109 | 57,064 | yes | yes (IPC) |
| (b) tcp | 1 | 44,549 | 58,692 | yes | yes (TCP: `46#{"response":"pong","isDisposed":true,"id":"1"}`) |
| (b) tcp | 2 | 44,497 | 58,676 | yes | yes (same reply) |
| (b) tcp | 3 | 44,436 | 58,536 | yes | yes (same reply) |

Medians and sizes:

| variant | PSS median | RSS median | bundle bytes | vs stub PSS |
|---|---|---|---|---|
| stub (control, r1 file) | 13,029 kB (12.7 MB) | 26,816 kB | 389 | 0 |
| (a) Nest + custom IPC strategy | 43,065 kB (42.1 MB) | 57,060 kB | 2,965,008 | +30,036 kB (+29.3 MB) |
| (b) Nest + TCP transport | 44,497 kB (43.5 MB) | 58,676 kB | 2,964,348 | +31,468 kB (+30.7 MB) |

Supervisor log of each variant: `migrate exit=0`, `extension-host ready`, `extension-host exited code=0` after SIGTERM (supervisor exit 0 in all 9 runs). For (a) and the stub also `extension-host pong`; for (b) no IPC pong (the supervisor's IPC `ping` is not a TCP message; the ping that counts there is the TCP one). The stub measured 12.8-13.1 MB here against 12.4 MB in r1 (different run, 3 runs).

## Verdict per S3 (E2)

- PASS for (a) and (b): each is bundled to ONE JS file with `@nestjs/microservices` bundled (not external), loaded by the unchanged r1 runtime through `import()` of `services/extension-host.js`, answers ping with pong in 3 of 3 runs.
- Cost: about +30 MB PSS (a) and +31.5 MB (b) over the 12.7 MB stub, about 3.3x, and a 2.96 MB bundle instead of 389 bytes. TCP adds a socket and `net` machinery: +1.4 MB median over (a). Since the supervisor and gateway are separate processes, this cost is paid once per extension host process.
- The 10 externals above are required to bundle at all; this is the exact answer to what the non-compile bundle needs.

## Not verified

- Real Raspberry hardware, only a linux/arm64 container on a Mac.
- Startup time, CPU, any latency or throughput of ping/pong, and behavior under load (only idle PSS 5 s after `ready`, one ping).
- `--minify-syntax --minify-whitespace` or `--bytecode` on these bundles (would change size and probably PSS; E1 covers the gateway only).
- Where the 30 MB goes (JS heap of Nest's module graph vs code pages); not profiled.
- The fault paths of `extension-host.command.ts` (`no-pong`, `never-ready`), restart/readiness policy, and `shutdown` over IPC (only SIGTERM of the supervisor, which sends `shutdown`, was exercised; exit code 0 observed).
- The other `@nestjs/microservices` transports (RMQ, Kafka, NATS, MQTT, Redis, gRPC) and their lazy-loaded packages.
- Whether a TCP port is acceptable on the target LAN device (it listens on 127.0.0.1 only; nothing probed from other hosts).
- The real extension host with real Nest providers (`ProcessEvents`, config): the hosts here are minimal.

## Cleanup (S2)

- Docker was running and was left running. `docker run --rm` containers vanish; `run.sh` removes the debian image (`docker rmi -f <digest>`) in its trap, as r1 does. After my run `docker image ls` lists only `pgvector/pgvector:pg17` (pre-existing). Another container (`debian` digest, up) was alive at that moment; it is not mine and was left alone. The image was "not found locally" at my `docker run` (pulled then), and `rmi -f` by the trap can untag an image another concurrent run is using (risk, see the report).
- Scratch: `mktemp -d` under `$TMPDIR` (about 124 MB: three hard-linked copies of a 109 MB runtime count once in `du`), removed by the `run.sh` trap. Leftovers from my own exploration under `/tmp` (`r2-try`, `r2s`) were not removed: the agent shell refused `rm -r`; they are a few MB and listed for the parent.
- `df -h /` before: `460Gi 13Gi used, 34Gi avail, 28%`, free inodes 359M. After: `460Gi 13Gi used, 34Gi avail, 28%`, free inodes 358M. Same at that granularity.
