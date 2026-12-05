# ADR-001: Bun `build --compile` as runtime and single-binary target

- Status: accepted
- Date: 2026-11-28
- Amended 2026-12-03: PostgreSQL was removed from the tree by the owner's decision (it works with this stack, measured in `docs/evidence/g4-pg-crypto.md` and by 9 of 9 gateway tests on `pgvector/pgvector:pg17`; it is out of scope because a database server is overhead for thin, low-resource LAN PCs; overhead: not measured in this repository). SQLite is the only engine. Where this ADR mentions PostgreSQL, `pg` or `pgvector`, it records the state and the measurements at acceptance; the code, the suite and the Nx targets are readable at commit `436bd44` (`git show 436bd44:<path>`).
- Supersedes: the Node SEA design of the pre-reset tree (tag `archive/pre-bun-reset`).

## Decision

1. The runtime and the single-binary target are Bun `build --compile` (Bun 1.4.5). Node SEA is not used.
2. The SQLite side does not load any SQLite extension. Vector search on SQLite is an exact top-k cosine scan written in TypeScript over BLOB columns, behind one vector-search interface. PostgreSQL kept `pgvector` until it was removed on 2026-12-03 (see the amendment above); the scan is now the only vector search.
3. The product ships no `libsqlite3` and no `sqlite-vector` library.

## Why

The gate rule was written before any result: Bun is accepted only if gates G1-G4 pass, or a failed check has a workaround that keeps one self-contained binary with no Homebrew, Node or Bun on the target.

| Gate | Verdict | Evidence |
|---|---|---|
| G1 `sqlite-vector` under `bun:sqlite` | pass with a workaround that costs a shipped `libsqlite3` on macOS | `docs/evidence/g1-sqlite-vector.md` |
| G2 compile Nest with embedded assets | pass | `docs/evidence/g2-compile-nest.md` |
| G3 self-spawn, IPC, process group | pass | `docs/evidence/g3-spawn-ipc.md` |
| G4 `node:crypto` X.509, Nest HTTPS, `pg` with `pgvector` | pass (the `pg` part: removed from the tree on 2026-12-03, readable at commit `436bd44`) | `docs/evidence/g4-pg-crypto.md` |
| G5 exact top-k cosine in TypeScript | measured | `docs/evidence/g5-ts-cosine.md` |

G1 is the only cost Bun brought: on macOS `bun:sqlite` uses Apple's SQLite, which cannot load extensions, so `sqlite-vector` needs a `libsqlite3` we would ship and maintain. Decision 2 removes that cost instead of paying it:

- The old query was `vector_full_scan`, an exact brute-force scan with no index. A TypeScript scan has the same semantics.
- G5 measured p95 per query, reading every BLOB from SQLite: 17.74 ms at 10,000 x 384, 54.84 ms at 10,000 x 1536, 184.73 ms at 100,000 x 384.
- Two native dependencies and their per-platform pin tables disappear.

## Options rejected

| Option | Reason |
|---|---|
| Bun + `@effect-native/libsqlite` on macOS | Single maintainer, described as early development, bundles SQLite 3.50.2, no Windows or musl build. Works in G1 on one Mac only. |
| Bun + our own build of the SQLite amalgamation | Needs a C compiler, which is outside the tool whitelist, plus a build and signing matrix per platform. |
| Node SEA with `node:sqlite` `loadExtension` | Nothing G2-G4 proved for Bun is verified for SEA on Node 26. The old SEA tree needed a build before every run and could not spawn services in dev mode (the old tree, git tag `archive/pre-bun-reset`). |
| Bun + libSQL | Replaces the database driver. Compile compatibility is not verified. |

## Rules the product build must follow

Each rule comes from a spike result.

- R1 Pass `-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer` until those packages are installed (G2, G4).
- R2 `bun run` reads `tsconfig.json` only from the exact cwd. Run with the cwd at a tsconfig or pass `--tsconfig-override`, otherwise Nest decorators break (G4).
- R3 `bun build --compile` leaves an 88 MB `.*.bun-build` file in the build cwd. Build from a scratch directory; the pattern is git-ignored (G2, G4).
- R4 `--bytecode` needs `--format=esm` because the entrypoint uses top-level `await` (G2).
- R5 Use `--minify-syntax --minify-whitespace`, not `--minify`: full minification keeps dependency injection working but renames classes (G2).
- R6 Embed assets with `--asset=<dir>`. Single-file `--asset` flattens to the basename and collides (G2).
- R7 The ad-hoc signature Bun writes is required. Re-sign after any step that modifies the binary (G2).
- R8 Self-spawn: under `bun run`, prepend the script path to the arguments; in the compiled binary (`Bun.main` starts with `/$bunfs/`), do not (G3).

## When to revisit decision 2

Decision 2 holds only while the evidence supports it. Revisit if a consumer needs more than about 100,000 vectors per SQLite database, a query p95 below what G5 measured at its size, or if any item under "Not verified" for the TypeScript scan fails when measured.

Fallback rule, in force since 2026-11-28: if vector search on SQLite turns out not to be viable under Bun, record the failing evidence in a new ADR and return to Node SEA, whose `node:sqlite` has `loadExtension` built in. Shipping a `libsqlite3` with the Bun binary (the G1 route) is not the fallback; it stays a rejected option.

## Known limits

Found by the code review of 2026-11-30 (findings A15 and A22 are documented, not changed).

- The SQLite nearest scan (`nearestNow` in `apps/api-gateway/src/db/sqlite/sqlite.adapter.ts`) is synchronous and O(n): it reads every BLOB of the table in one tick and blocks the event loop for the whole scan. Its cost grows with the row count; no measurement exists for the review fixes, and the G5 figures above are the only timings. The limit is the same one as decision 2 and its revisit condition.
- Stdin EOF on the supervisor is a shutdown (sidecar contract, `docs/architecture/overview.md`). A supervisor started with stdin closed stops at once.

## Not verified

- Any platform other than macOS arm64 (Linux glibc and musl, Windows, macOS x64).
- A clean machine without Bun and Node, Gatekeeper with the quarantine attribute, notarization.
- The G5 scan with real embeddings, under concurrent queries, and its memory use. (Inside a compiled binary it was measured: SQLite-read p95 18.28 ms at 10,000 x 384 and 179.9 ms at 100,000 x 384, see the G5 result.)
- Result parity between the TypeScript scan and `sqlite-vector`. Parity with `pgvector` was measured before the removal (7 vectors, 3 dimensions, 4 queries: same id order, scores within 1e-6); that suite is removed from the tree and readable at commit `436bd44` (`git show 436bd44:tests/api-gateway/src-pg/gateway-pg.e2e.test.ts`). Larger data sets and real embeddings: not verified.
- `drizzle-kit` under Bun, `pg` over TLS, HTTP/2, a real Angular build as the embedded assets.
