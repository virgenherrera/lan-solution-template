# M1 MCP server inside a NestJS app under Bun: evidence

Question: can the gateway expose MCP tools to AI clients, guarded by a device token, and does it survive `bun build --compile`?

Scope: spike in `tools/spikes/m1-mcp-nest/` (`server.ts`, `probe.ts`). macOS arm64, loopback only, Streamable HTTP. Stack: `@rekog/mcp-nest@2.2.0` with `@modelcontextprotocol/{core@2.4.0,server@2.4.0,node@2.1.2,client@2.4.0}`, `@nestjs/*@12.6.3`, Bun. The library's v2 is a Nest microservice strategy plus `@McpController`; its own docs mark the v2 line as recent.

## Results

`bun tools/spikes/m1-mcp-nest/probe.ts`: exit `0`, `M1 RESULT PASS fail=0`.

```
M1.1 no token is refused                 403  PASS
M1.2 tool is listed                      add  PASS
M1.3 tool call returns 42                42   PASS
M1.4 invalid arguments are rejected      true PASS
```

The `/mcp` route is a normal Nest controller with `@UseGuards`, so the same device-token guard as Q1 can protect it. An MCP client (`@modelcontextprotocol/client`) connected, listed the tool, called it and got a validated result.

Compiled binary: `bun build --compile` fails by default (`Could not resolve: "class-transformer"`). It builds once these are external: `class-transformer`, `class-validator`, `@nestjs/websockets`, `@nestjs/websockets/socket-module`, `@nestjs/platform-socket.io`, `@nestjs/platform-fastify`, `kafkajs`, `mqtt`, `@nats-io/transport-node`, `amqplib`, `ioredis`, `amqp-connection-manager`, `@grpc/grpc-js`. The 94,361,346-byte binary started; a POST to `/mcp` without token returned `403`, and `initialize` with the token returned the server capabilities. The gateway's `compile.sh` externalizes `@nestjs/microservices`; MCP needs it bundled, so that rule would have to change.

## Not verified

- A real AI client (Claude, an IDE) connecting; only the SDK client was used.
- Calls over the LAN from another device; authorization beyond a static token; per-device revoke on `/mcp`.
- stdio transport, resources, prompts, long-running tools, SSE streaming under load.
- Linux and Windows; fastify instead of express.
- Merging this into the gateway build (extra externals and binary size effect on the existing 9 PG e2e tests).

## M2: the official package, `@nestjs/mcp` (added 2026-12-03)

The owner pointed out that `@rekog/mcp-nest` is not the official one. `pnpm view` shows three different packages, none of them the same project:

| Package              | Maintainer (npm)               | Repository                                      | Nest peer  | Version            |
| -------------------- | ------------------------------ | ----------------------------------------------- | ---------- | ------------------ |
| `@nestjs/mcp`        | `nestjscore`, `kamilmysliwiec` | `github.com/nestjs/mcp`                         | `^12.0.0`  | 0.0.5 (2026-11-26) |
| `@rekog/mcp-nest`    | `rinormaloku`                  | `github.com/rekog-labs/MCP-Nest`                | `>=9.0.0`  | 2.2.0 (2026-12-01) |
| `@nestjs-mcp/server` | `adrian.hidalgo`               | `github.com/adrian-d-hidalgo/nestjs-mcp-server` | `^11.1.28` | 2.0.0 (2026-10-01) |

Popularity from the owner's npm-compare screenshot (2026-12-03), not re-measured: `@rekog/mcp-nest` 354,306 weekly downloads and 735 stars; `@nestjs-mcp/server` 6,489 and 40. The repository uses Nest `12.6.3`, so `@nestjs-mcp/server` (peer `^11`) does not match and `@nestjs/mcp` does.

`tools/spikes/m2-nestjs-mcp/` repeats the probe with `@nestjs/mcp@0.0.5` (`McpModule.forRoot`, a `@Tool` method on a normal provider, an Express middleware for the Bearer token on `/mcp`): `bun tools/spikes/m2-nestjs-mcp/probe.ts` exit `0`, `M2 RESULT PASS fail=0` (no token `401`, tool listed, `add(2,40)` returns `42`, invalid arguments rejected). `bun build --compile` also needs externals (`class-transformer`, `class-validator`, `@nestjs/websockets/socket-module.js`, `@nats-io/transport-node`, `kafkajs`, `amqplib`, `@grpc/grpc-js`, `ioredis`, `mqtt`, `amqp-connection-manager`); the 93,089,922-byte binary answered `401` without token and the `initialize` result with it.

Not verified for `@nestjs/mcp`: a real AI client, the LAN, per-device revocation, stdio, resources and prompts, guards that read `McpExecutionContext`, the effect of a 0.0.x version on stability. Its README says guards, interceptors, pipes and filters run around every call; only a middleware was exercised.
