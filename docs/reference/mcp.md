# MCP

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can the Nest gateway expose MCP tools behind a device token, and does that survive `bun build --compile`?

**Answer.** YES with two packages, in spikes on loopback: `@nestjs/mcp` (official, maintained by the Nest core team) and `@rekog/mcp-nest` (community). The compiled binary needs extra `--external` packages. Not merged into the gateway.

## Minimal code

`@nestjs/mcp` 0.0.5, a tool on a normal provider:

[`tools/spikes/m2-nestjs-mcp/server.ts` L10-L25](../../tools/spikes/m2-nestjs-mcp/server.ts#L10-L25)

```ts
@Injectable()
class Tools {
  @Tool({
    description: 'Adds two integers',
    inputSchema: z.object({ a: z.number().int(), b: z.number().int() }),
  })
  add({ a, b }: { a: number; b: number }): string {
    return String(a + b);
  }
}

@Module({
  imports: [McpModule.forRoot({ name: 'm2', version: '0.0.0' })],
  providers: [Tools],
})
class AppModule {}
```

The token check is an Express middleware on `/mcp`:

[`tools/spikes/m2-nestjs-mcp/server.ts` L28-L38](../../tools/spikes/m2-nestjs-mcp/server.ts#L28-L38)

```ts
app.use(
  '/mcp',
  (
    req: { headers: Record<string, string | undefined> },
    res: { status(c: number): { end(): void } },
    next: () => void,
  ) => {
    if (req.headers.authorization === `Bearer ${token}`) next();
    else res.status(401).end();
  },
);
```

`@rekog/mcp-nest` 2.2.0 guards the route with a Nest guard instead: [server.ts L19-L27](../../tools/spikes/m1-mcp-nest/server.ts#L19-L27), [L48-L50](../../tools/spikes/m1-mcp-nest/server.ts#L48-L50).

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| `bun tools/spikes/m1-mcp-nest/probe.ts` | exit 0, `M1 RESULT PASS fail=0`: no token 403, tool listed, `add` returns 42, bad arguments rejected | macOS arm64, loopback | [m1-mcp-nest.md](../evidence/m1-mcp-nest.md) |
| `bun tools/spikes/m2-nestjs-mcp/probe.ts` | exit 0, `M2 RESULT PASS fail=0`: no token 401, same rows | same | same (M2 section) |
| Compiled binaries | 94,361,346 bytes (M1) and 93,089,922 bytes (M2) answered 403 or 401 without a token and `initialize` with it | same | same |
| Package identity | `@nestjs/mcp` 0.0.5, maintainers `nestjscore`, `kamilmysliwiec`; `@rekog/mcp-nest` 2.2.0, `rinormaloku` | `pnpm view`, 2026-12-03 | same |

## Limits

- `bun build --compile` fails by default (`Could not resolve: "class-transformer"`); both packages build once optional packages are external (13 listed for M1, 10 for M2). The gateway's [compile.sh L25](../../apps/api-gateway/compile.sh#L25) externalizes `@nestjs/microservices`, which M1 needs bundled, so that rule would change.
- `@nestjs/mcp` is 0.0.x; the effect on stability is not verified.
- A static token only; no per-device revoke on `/mcp`.

## Not verified

A real AI client (only the SDK client ran); calls over the LAN from another device; stdio transport, resources, prompts, long-running tools; Linux and Windows; fastify; guards reading `McpExecutionContext` in `@nestjs/mcp`; the effect of the extra externals and binary size on the existing PostgreSQL E2E tests.
