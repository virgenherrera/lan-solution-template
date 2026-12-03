# Database and vectors

[Home](../../README.md) | [Docs](../README.md) | [Reference](README.md)

**Question.** Can one gateway use SQLite or PostgreSQL and answer exact nearest-vector queries, without a SQLite extension?

**Answer.** YES. SQLite: an exact cosine scan in TypeScript over BLOB columns, no extension. PostgreSQL: `pgvector`. Decision: [ADR-001](../architecture/adr/ADR-001-bun-compile-runtime.md) decision 2. Migrations as TypeScript: [ADR-005](../architecture/adr/ADR-005-migrations-as-code.md).

## Minimal code

SQLite, the scan loop:

[`apps/api-gateway/src/db/sqlite/sqlite.adapter.ts` L70-L85](../../apps/api-gateway/src/db/sqlite/sqlite.adapter.ts#L70-L85)

```ts
    for (const row of rows) {
      const f = new Float32Array(row.e.slice().buffer);
      if (f.length !== query.length)
        throw new Error(`vector ${row.id} has ${f.length} dimensions`);
      let dot = 0;
      for (let i = 0; i < f.length; i++) dot += f[i]! * query[i]!;
      const denom = norm(f) * qNorm;
      const score = denom === 0 ? 0 : dot / denom;
      if (top.length === k && score <= top[k - 1]!.score) continue;
      let i = top.length < k ? top.length : k - 1;
      while (i > 0 && top[i - 1]!.score < score) {
        top[i] = top[i - 1]!;
        i--;
      }
      top[i] = { id: row.id, score };
    }
```

PostgreSQL, the same query through `pgvector`:

[`apps/api-gateway/src/db/pg/pg-queries.ts` L25-L31](../../apps/api-gateway/src/db/pg/pg-queries.ts#L25-L31)

```ts
    nearest: async (query, k): Promise<NearestHit[]> => {
      if (!Number.isInteger(k) || k < 1)
        throw new Error('k must be a positive integer');
      const result = await this.exec.query(
        'SELECT id, 1 - (e <=> $1::vector) AS score FROM vectors ORDER BY e <=> $1::vector, id LIMIT $2',
        [literal(query), k],
      );
```

## Measured

| Fact | Value | Device and OS | Evidence |
|---|---|---|---|
| Scan reading every BLOB from SQLite, p95 | 17.74 ms at 10,000 x 384; 54.84 ms at 10,000 x 1536; 184.73 ms at 100,000 x 384 | macOS arm64, Bun 1.4.5 | [g5-ts-cosine.md](../evidence/g5-ts-cosine.md) |
| Scan p95 at 50,000 x 384, reference profile (linux/arm64, 2 CPU, 1 GB) | scan 185.2 ms, `sqlite-vector` 52.1 ms (flagged NOISY) | Docker on Apple M1 Pro, macOS 27.2.1 | [extension-probes.md](../evidence/extension-probes.md), [p7-vectors-timing.md](../evidence/p7-vectors-timing.md) |
| Same top-k, scan vs `sqlite-vector`, 20 queries | 20/20 on darwin-arm64, linux-arm64, linux-x64 (emulated) | same | [p7-vectors.md](../evidence/p7-vectors.md) |
| `pgvector` and SQLite ordering | same id order, scores within 1e-6 (7 vectors, 3 dimensions, 4 queries) | macOS arm64, Docker `pgvector/pgvector:pg17` | test in [gateway-pg.e2e.test.ts](../../tests/api-gateway/src-pg/gateway-pg.e2e.test.ts); `pnpm run test:e2e:pg` |
| `pg` 8.23.1 against `pgvector` 0.8.7 in `bun run` and in a compiled binary | `failed=0` | macOS 27.2.1 arm64 | [g4-pg-crypto.md](../evidence/g4-pg-crypto.md) |

## Limits

- Bun's default SQLite on macOS cannot `loadExtension`; `sqlite-vector` needs a shipped `libsqlite3` there ([g1-sqlite-vector.md](../evidence/g1-sqlite-vector.md), G1.1-G1.2). This is why the extension was rejected.
- The scan is synchronous and O(n): it blocks the event loop for the whole scan ([ADR-001](../architecture/adr/ADR-001-bun-compile-runtime.md), "Known limits").
- Decision rule: the default moves to the extension if scan p95 exceeds 200 ms at 50,000 x 384 on the reference profile. Measured 185.2 ms, a 7 percent margin.
- `sqlite-vector` at 100,000 x 384, reference profile: 104.3 ms p95; the scan measured 372 ms. On macOS the extension cold start was 316 ms against 53 ms without it (cause not verified).
- The G1, G5 spike code was removed from the tree: `git show d23d2d6:tools/spikes/g5-ts-cosine/bench.ts`. P7 code is in [tools/spikes/p7-vectors](../../tools/spikes/p7-vectors/src/nearest.ts).

## Not verified

Real embeddings, concurrent queries, memory use of the scan; more than about 100,000 vectors per SQLite database; Windows and real Raspberry Pi hardware; `drizzle-kit` under Bun; `pg` over TLS ([ADR-001](../architecture/adr/ADR-001-bun-compile-runtime.md), [extension-probes.md](../evidence/extension-probes.md)).
