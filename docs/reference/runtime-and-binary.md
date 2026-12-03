# Runtime and binary

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can Nest on Bun plus the Angular build ship as one executable that runs with no Bun or Node on the target, and run supervised child processes?

**Answer.** YES on macOS arm64. Nothing else was run. Decision and build rules R1-R8: [ADR-001](../architecture/adr/ADR-001-bun-compile-runtime.md).

## Minimal code

The compile step (externals from ADR-001 R1, assets from R6):

[`apps/api-gateway/compile.sh` L19-L26](../../apps/api-gateway/compile.sh#L19-L26)

```bash
(cd "$scratch" && bun build --compile "$here/src/main.ts" \
  --tsconfig-override "$here/tsconfig.json" \
  --outfile "$out" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --bytecode --format=esm \
  --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer \
  --asset="$assets")
```

The declared children of the supervisor (adding a child is one entry plus its `--service <name>` role):

[`apps/api-gateway/src/supervisor/child-registry.ts` L8-L11](../../apps/api-gateway/src/supervisor/child-registry.ts#L8-L11)

```ts
export const CHILD_REGISTRY: readonly ChildSpec[] = [
  { name: 'gateway', ping: false },
  { name: 'extension-host', ping: true },
];
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Nest DI, 39 assertions, 4 build variants | 39/39 each | Apple M1 Pro, macOS 27.2.1 arm64, Bun 1.4.5 | [g2-compile-nest.md](../evidence/g2-compile-nest.md) |
| Binary size, cold start | 90.7-97.9 MB; median 45 ms (bytecode), 101-109 ms (no bytecode) | same | [g2-compile-nest.md](../evidence/g2-compile-nest.md) |
| Self-spawn, IPC, process-group kill, stdin shutdown | same verdicts in 6 compiled and 6 `bun run` runs | macOS 27.2.1, Darwin 27.2.0 arm64 | [g3-spawn-ipc.md](../evidence/g3-spawn-ipc.md) |
| Two first-party children, one killed alone is restarted, the other keeps its pid | test passes | macOS arm64 | `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache`, [gateway.e2e.test.ts](../../tests/api-gateway/src/gateway.e2e.test.ts#L1232-L1247) |
| External `node` as child of a compiled binary, empty environment | exit 0 | Darwin 27.2.0 | [p5-child-process.md](../evidence/p5-child-process.md) |

## Limits

- Optional Nest packages must be `--external` or the build fails (ADR-001 R1).
- The compiled binary acts as its own script runtime only through `BUN_BE_BUN=1`, which `bun --help` does not list (P5, run (b)). Child script path: [p5 parent.ts L34-L38](../../tools/spikes/p5-child-process/parent.ts#L34-L38).
- Self-spawn needs a different argument list under `bun run` than in the binary (ADR-001 R8).
- The stub extension host only answers a ping; no extension runs in it ([ADR-006](../architecture/adr/ADR-006-http-same-origin-on-the-lan.md) decision 6).

## Not verified

Linux glibc or musl, Windows, macOS x64; a clean machine, Gatekeeper quarantine, notarization; the cold start of the product binary (the figures above are from the G2 spike); `taskkill` as the Windows route for the process-group kill ([ADR-001](../architecture/adr/ADR-001-bun-compile-runtime.md), "Not verified"; [roadmap](../roadmap.md)).
