# G5 result: exact top-k cosine in plain TypeScript (no SQLite extension)

> M1 note: the spike code (`tools/spikes/g5-ts-cosine`) was removed in M1. Every `tools/spikes/...` path and command in this file refers to commit `d23d2d6`: `git show d23d2d6:tools/spikes/g5-ts-cosine/<file>`.

Question: can the SQLite side drop the `sqlite-vector` loadable extension (and with it the macOS `libsqlite3` that G1 requires) by scoring BLOB columns in TypeScript? The old query was `vector_full_scan`, an exact brute-force scan, so the semantics are the same.

## Environment

Bun 1.4.5, macOS arm64, 2026-11-28. `uptime` after the run: load averages 2.03 2.62 3.51.

## Command

```
T=$(mktemp -d /tmp/g5-bench.XXXXXX); cd "$T" && bun <repo>/tools/spikes/g5-ts-cosine/bench.ts "$T"
```

Random unit vectors, `k` = 10, 30 runs per case, one process, runs back to back (the first runs include JIT warm-up). `mem` scans one contiguous `Float32Array`. `sqlite` runs `SELECT id, e FROM v` with `bun:sqlite` on every query, copies each BLOB into a `Float32Array` and scores it.

## Raw output

```
{"n":1000,"d":384,"k":10,"runs":30,"mem_ms":{"median":0.38,"p95":2.06},"mem_nearest_is_self":true,"sqlite_ms":{"median":1.06,"p95":2.29},"sqlite_nearest_is_self":true}
{"n":10000,"d":384,"k":10,"runs":30,"mem_ms":{"median":3.61,"p95":13.58},"mem_nearest_is_self":true,"sqlite_ms":{"median":16.92,"p95":17.74},"sqlite_nearest_is_self":true}
{"n":100000,"d":384,"k":10,"runs":30,"mem_ms":{"median":35.81,"p95":132.9},"mem_nearest_is_self":true,"sqlite_ms":{"median":173.56,"p95":184.73},"sqlite_nearest_is_self":true}
{"n":10000,"d":1536,"k":10,"runs":30,"mem_ms":{"median":14.36,"p95":14.67},"mem_nearest_is_self":true,"sqlite_ms":{"median":50.4,"p95":54.84},"sqlite_nearest_is_self":true}
{"n":100000,"d":1536,"k":10,"runs":30,"mem_ms":{"median":527.77,"p95":541.58},"mem_nearest_is_self":true}
```

## Reading

| Rows x dims | In memory p95 | Read from SQLite per query p95 |
|---|---|---|
| 1,000 x 384 | 2.06 ms | 2.29 ms |
| 10,000 x 384 | 13.58 ms | 17.74 ms |
| 100,000 x 384 | 132.9 ms | 184.73 ms |
| 10,000 x 1536 | 14.67 ms | 54.84 ms |
| 100,000 x 1536 | 541.58 ms | not measured |

- Correctness check in every case: the query vector's own row is the nearest neighbour.
- Scratch size for the four SQLite files: 296 MB, deleted after the run.

## Same benchmark inside a compiled binary

```
T=$(mktemp -d /tmp/g5c.XXXXXX); mkdir "$T/run"; cd "$T" && bun build --compile <repo>/tools/spikes/g5-ts-cosine/bench.ts --outfile "$T/bench"
cd "$T/run" && env -i "$T/bench" "$T/run"
```

Exit 0, run with an empty environment from an empty directory:

```
{"n":1000,"d":384,"k":10,"runs":30,"mem_ms":{"median":0.53,"p95":1.75},"mem_nearest_is_self":true,"sqlite_ms":{"median":1.12,"p95":1.81},"sqlite_nearest_is_self":true}
{"n":10000,"d":384,"k":10,"runs":30,"mem_ms":{"median":13.31,"p95":13.5},"mem_nearest_is_self":true,"sqlite_ms":{"median":16.75,"p95":18.28},"sqlite_nearest_is_self":true}
{"n":100000,"d":384,"k":10,"runs":30,"mem_ms":{"median":131.83,"p95":132.89},"mem_nearest_is_self":true,"sqlite_ms":{"median":171.26,"p95":179.9},"sqlite_nearest_is_self":true}
{"n":10000,"d":1536,"k":10,"runs":30,"mem_ms":{"median":14.56,"p95":14.72},"mem_nearest_is_self":true,"sqlite_ms":{"median":49.95,"p95":54.41},"sqlite_nearest_is_self":true}
{"n":100000,"d":1536,"k":10,"runs":30,"mem_ms":{"median":530.67,"p95":531.63},"mem_nearest_is_self":true}
```

The SQLite-read p95 matches `bun run` within 5 ms at every size. The in-memory median is higher in the compiled binary at 384 dimensions (13.31 ms against 3.61 ms at 10,000 rows; 131.83 ms against 35.81 ms at 100,000 rows) and equal at 1536 dimensions; the cause is not verified.

## Not verified

- Latency of `sqlite-vector` `vector_full_scan` at the same sizes (no side-by-side comparison).
- Result parity against `sqlite-vector` on real embeddings, and distance metrics other than cosine.
- Memory use, concurrent queries, filtered queries (a `WHERE` before scoring), Linux, Windows, x64.
- The product's real row count, dimensions and latency target: nobody consumes the template yet.
