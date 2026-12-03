# Quality and tests

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** How does this repository keep its claims reproducible, and what do its tests cover?

**Answer.** Every doc fact must be reproduced by a command or a test ([engineering-rules.md](../engineering-rules.md)). The only tests are app-level black-box E2E against the assembled app ([e2e-strategy.md](../testing/e2e-strategy.md)); there are no unit or integration suites. Spikes under `tools/spikes/` are throwaway probes whose results live in [../evidence/](../evidence/).

## Minimal code

A black-box test: boot the real binary with no `tls` block, call a public route, assert:

[`tests/api-gateway/src/gateway.e2e.test.ts` L354-L368](../../tests/api-gateway/src/gateway.e2e.test.ts#L354-L368)

```ts
test('without a tls block the gateway serves plain http on net.port', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const outcome = await runGateway(dir, port, async (base) => ({
      base,
      res: await fetch(`${base}/api/health`),
    }));
    expect(outcome.base).toBe(`http://127.0.0.1:${port}`);
    expect(outcome.res.status).toBe(200);
    expect(await outcome.res.json()).toEqual({ status: 'ok' });
    expect(await exists(join(dir, 'certs'))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
```

The root gates (names only; each project defines the same target name, see [quality-gates.md](../quality-gates.md)):

[`package.json` L9-L15](../../package.json#L9-L15)

```json
    "test:static": "nx run-many -t test:static",
    "test:types": "nx run-many -t test:types",
    "test:e2e": "nx run-many -t test:e2e --skip-nx-cache",
    "test:e2e:pg": "nx run api-gateway-e2e:e2e-pg --skip-nx-cache",
    "test:doctor": "pnpm run cleanup && pnpm run test:static && pnpm run test:types && pnpm run test:e2e",
    "test": "pnpm run cleanup && pnpm run test:static && pnpm run test:types && pnpm run test:e2e",
    "securityCheck": "pnpm audit --audit-level high && nx run-many -t securityCheck",
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Gateway suite against the compiled binary, SQLite | `pnpm nx run api-gateway-e2e:test:e2e --skip-nx-cache` | macOS arm64 | counts and dates per run: [quality-gates.md](../quality-gates.md), [e2e-strategy.md](../testing/e2e-strategy.md) |
| PostgreSQL suite, same binary, `pgvector/pgvector:pg17` | `pnpm run test:e2e:pg`; Docker must run | macOS arm64 | same |
| Desktop suite (3 tests) | `pnpm nx run desktop-e2e:test:e2e --skip-nx-cache` | macOS arm64, real window server | [ADR-002](../architecture/adr/ADR-002-desktop-csp-and-sidecar.md) |
| Static and type gates | `pnpm run test:static`, `pnpm run test:types` | macOS arm64 | [quality-gates.md](../quality-gates.md) |
| Dependency and Rust advisories | `pnpm run securityCheck` | macOS arm64, cargo-deny 0.19.4 | [engineering-rules.md](../engineering-rules.md) |

## Limits

- Counts in the evidence files are per run and date; re-count with the commands above before quoting them.
- The PostgreSQL suite fails loudly when Docker is down; it was not run in every slice.
- A rule without a command is written "not built" or "not verified" (the roadmap lists them).

## Not verified

A CI pipeline (none is shipped; [ci-guide.md](../ci-guide.md) lists what one can call); GUI automation of the desktop shell; `cargo deny` licenses, bans and sources checks; a minimum release age for Rust crates ([roadmap](../roadmap.md)).
