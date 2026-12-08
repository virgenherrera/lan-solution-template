# P7 timing and resource matrix (SQLite vectors, compiled Bun binary)

Date: 2026-12-01 (local, host clock 19:20 to 19:59 for the timed runs). Spec: `odd/tasks/extension-probes.md`, T6 timing part, S4, S5, S6 (P7), S8. Code: `tools/spikes/p7-vectors/`. Nothing committed.

## Status

- Calibration gate: **PASS**, on the `g5-dot` implementation (G5's own loop). p95 18.638 ms on P0 against the G5 figure 17.74 ms; band 13.305 to 22.175 ms.
- Matrix: complete. 7 implementations x 5 cells x 3 profiles (P0 macOS arm64 native, P1 docker linux/arm64 `--cpus=2 --memory=1g`, P2 docker linux/arm64 `--cpus=4 --memory=4g`) = 105 timed cells, all exit 0, all with a JSON result. Cold start on P0 and P1 (10 runs each, two variants). Int8 recall@10 on every cell. linux/amd64 not timed (correctness only, as in the earlier run).
- Every timed process ran from an empty directory under `/usr/bin/env -i` (P0) or `docker exec -w /srv/p7-empty ... /usr/bin/env -i` (P1, P2). The directory was empty before and after all 105 runs.
- Two profiles were flagged NOISY (see the NOISY rule below). The numbers are reported as measured.

## Calibration history (honest account)

1. **First attempt, FAILED.** The gate used `ts-sqlite`, the repo's exact-scan algorithm, with `norm()` written as `for (const x of v)`, and it ran per row. Result: p50 56.416 ms, **p95 58.886 ms**, p99 59.476 ms on P0 (10k x 384). The band was 13.31 to 22.17 ms. The cause, reproduced by the parent: the `for...of` iterator on `Float32Array` made the per-row norm about 2.4 x slower than an indexed loop. G5 had omitted the per-row norm because it assumed unit-length vectors. The gate was stopped as required; nothing else was run in that attempt.
2. **Fix.** The product `norm()` became an indexed loop (`apps/api-gateway/src/db/sqlite/sqlite-value.ts`, committed by the parent). The harness mirrors it: `ts-sqlite`, `ts-mem` and the int8 variants use the indexed norm. The pre-fix algorithm is kept as `ts-sqlite-forof` so the difference stays measured.
3. **Second attempt, PASS, on a different implementation.** The gate was switched to `g5-dot` (G5's own loop: prepared `SELECT ... FROM documents` per query, `new Float32Array(row.embedding.slice().buffer)`, dot product with the dimension as a parameter, no per-row norm, same top-k insertion). p95 18.638 ms, inside the band.
4. **What the pass does and does not show.** The gate measures G5's loop, not the product algorithm. The fixed product algorithm (`ts-sqlite`, indexed norm) measured p95 29.66 ms on P0 in this run, 1.67 x the G5 figure and outside the +-25 % band. The parent's diagnosis reported 23.5 ms for the same algorithm; this run was 29.66 ms on the same machine class. The difference was not investigated.

## Method (as implemented)

- Dataset: `gen` writes `documents (id TEXT PRIMARY KEY, tenant_id, text, embedding BLOB float32, embedding_i8 BLOB int8)` with the same deterministic generator as the correctness run (seed 42, unit vectors). Generated once on the host (not timed) and copied into each container with `docker cp`. Container working directory stays empty; datasets live in `/srv/p7-data`.
- Queries: 20 warmup then 200 timed, `k = 10`, `queryVector(j, d)` for `j` 0 to 219. Latency is `performance.now()` around each search call, with the query already built. p50, p95, p99 are nearest-rank over the 200 timed samples.
- Implementations (each one fresh process per cell and profile):
  - `ts-sqlite`: `nearestTs`, `ORDER BY id`, per-row `new Float32Array(blob.slice().buffer)`, per-row norm with the indexed loop (fixed product algorithm). Binary `p7-vectors-ts-only`.
  - `ts-sqlite-forof`: same scan, per-row norm with `for...of` (pre-fix algorithm).
  - `g5-dot`: G5's loop, see above. Binary `p7-vectors-ts-only`.
  - `ts-mem`: one contiguous `Float32Array` loaded at process start (load time included); same per-row norm as `ts-sqlite`.
  - `ts-sqlite-int8`, `ts-mem-int8`: the same scans on an int8 copy. Quantization per vector: scale 127 / max|x|, rounded; the query stays float32. Recall reported separately.
  - `sqlite-vector`: `loadExtension` of sqlite-vector 1.1.2 (pinned, same as correctness), `vector_init` per connection, `vector_full_scan` exact. Binary `p7-vectors` (with-extension). Opened read-write because `vector_init` fails on a read-only connection (observed).
- Peak RSS: P0 from `/usr/bin/time -l` (maximum resident set size, bytes). P1 and P2 from `VmHWM` read inside the process (`/proc/self/status`). Both in MiB in the tables.
- Load time: open, extension load, `vector_init`, and (for `ts-mem*`) the matrix fill, all inside the process before the first query.
- Cold start (P0, P1): exec to the first answered query, p50 over 10 runs on the 10k x 384 cell. The clock starts before the spawn (P0) or the `docker exec` (P1), so P1 includes the docker exec overhead. Variants: `ts-only binary` runs `ts-sqlite`; `with-extension binary` runs `sqlite-vector`, including the extraction and SHA-256 check of the embedded libsqlite and vector libraries.
- Binary sizes: in the binary table below, from the build.
- Docker: `debian@sha256:e67eeead...` (the same base digest as the correctness run). Container configuration confirmed by `docker inspect`: `NanoCpus` 2000000000 and memory 1073741824 (P1); 4000000000 and 4294967296 (P2). `--memory-swap` was not set, so Docker's default applied: swap total 2 GiB (P1) and 8 GiB (P2). Not verified whether swap was used during the runs.
- Recall: `recall` runs once per cell on the host after all timed runs, over the 200 timed queries; not a timing.

## NOISY rule (applied)

- Start: 1-minute load average read before each profile. If above 2.0, the driver waited up to 5 minutes (polling every 15 s). Waits: P0 0 s (load 1.56 at start); P1 45 s (start 1.76); P2 60 s (start 1.96). No profile started above 2.0 after the wait.
- A profile is marked NOISY if any of its measurements started with a 1-minute load above 2.0, or if its end snapshot was above 2.0. The flag is conservative: a single-threaded timed process adds about 1 to the 1-minute load, so self-induced load is included. Counts (measurements starting above 2.0): P0 3 of 35; P1 9 of 35; P2 10 of 35. The three profiles are therefore all NOISY under this rule. Per-measurement load values are in the matrix table below.

## Key measured facts

Fixed vs pre-fix scan (`ts-sqlite` vs `ts-sqlite-forof`, same machine and profile, p50 and p95 in ms):

| cell | profile | ts-sqlite p50 | forof p50 | ratio | ts-sqlite p95 | forof p95 | ratio |
|---|---|---|---|---|---|---|---|
| 10000x384 | P0 | 27.876 | 55.685 | 2.00 | 29.66 | 58.487 | 1.97 |
| 10000x384 | P1 | 29.836 | 54.848 | 1.84 | 32.534 | 59.616 | 1.83 |
| 10000x384 | P2 | 34.338 | 61.169 | 1.78 | 36.381 | 64.093 | 1.76 |
| 50000x384 | P0 | 168.968 | 307.22 | 1.82 | 173.341 | 313.41 | 1.81 |
| 50000x384 | P1 | 168.138 | 295.855 | 1.76 | 185.239 | 308.02 | 1.66 |
| 50000x384 | P2 | 190.799 | 323.932 | 1.70 | 197.808 | 333.482 | 1.69 |

Other facts from the same tables: all f32 implementations (`g5-dot`, `ts-sqlite`, `ts-mem`, `sqlite-vector`, `ts-sqlite-forof`) return identical top-k lists on each cell (same top-k hash per cell in the matrix). The int8 implementations return different hashes (expected). `ts-mem` is the fastest TS scan at every cell (p95 3.6 ms at 10k x 384 on P0); at 100k x 384 `sqlite-vector` is the fastest SQLite-backed scan (p95 47 ms on P0, 104 ms on P1 and P2), slower than `ts-mem` (p95 36 ms on P0), and it has the lowest RSS of all implementations (about 43 to 53 MiB). Cold start: P0 52.9 ms (ts-only) and 316.0 ms (with-extension); P1 87.7 ms and 58.3 ms. The P0 and P1 with-extension gap is not explained (not verified).

## Matrix, recall, cold start, profiles, binaries (generated from `results.json`)

## Matrix

| cell | impl | profile | p50 ms | p95 ms | p99 ms | peak RSS MB | db bytes | load ms | exit | load1 before | notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10000x384 | g5-dot | P0 | 17.429 | 18.638 | 19.24 | 59.1 | 20914176 | 1.752 | 0 | 1.56 | topk ac5059930e4e |
| 10000x384 | ts-sqlite | P0 | 27.876 | 29.66 | 30.403 | 67.5 | 20914176 | 2.001 | 0 | 1.60 | topk ac5059930e4e |
| 10000x384 | ts-mem | P0 | 3.52 | 3.561 | 3.64 | 85.3 | 20914176 | 26.942 | 0 | 1.55 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-int8 | P0 | 20.165 | 21.42 | 21.861 | 58.3 | 20914176 | 1.736 | 0 | 1.55 | topk 37ae245b6ba7 |
| 10000x384 | ts-mem-int8 | P0 | 3.54 | 3.674 | 3.839 | 57.2 | 20914176 | 22.794 | 0 | 1.51 | topk 37ae245b6ba7 |
| 10000x384 | sqlite-vector | P0 | 4.284 | 4.814 | 4.999 | 42.7 | 20914176 | 265.638 | 0 | 1.51 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-forof | P0 | 55.685 | 58.487 | 58.899 | 72.1 | 20914176 | 1.761 | 0 | 1.51 | topk ac5059930e4e |
| 50000x384 | g5-dot | P0 | 86.204 | 89.104 | 90.898 | 68.0 | 104587264 | 1.815 | 0 | 2.13 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite | P0 | 168.968 | 173.341 | 175.193 | 69.5 | 104587264 | 1.812 | 0 | 2.12 | topk 3c9d420c879d |
| 50000x384 | ts-mem | P0 | 17.584 | 17.766 | 17.997 | 229.6 | 104587264 | 140.535 | 0 | 1.94 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-int8 | P0 | 129.376 | 134.711 | 137.345 | 59.0 | 104587264 | 1.695 | 0 | 1.86 | topk 33f55b7672bf |
| 50000x384 | ts-mem-int8 | P0 | 17.705 | 18.004 | 18.083 | 103.9 | 104587264 | 113.644 | 0 | 1.78 | topk 33f55b7672bf |
| 50000x384 | sqlite-vector | P0 | 22.586 | 23.827 | 25.773 | 43.2 | 104587264 | 433.607 | 0 | 1.78 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-forof | P0 | 307.22 | 313.41 | 319.763 | 72.9 | 104587264 | 1.759 | 0 | 1.71 | topk 3c9d420c879d |
| 100000x384 | g5-dot | P0 | 177.437 | 183.707 | 185.547 | 68.4 | 209186816 | 1.946 | 0 | 1.92 | topk d50d55b51184 |
| 100000x384 | ts-sqlite | P0 | 355.791 | 364.218 | 365.52 | 69.4 | 209186816 | 1.958 | 0 | 1.94 | topk d50d55b51184 |
| 100000x384 | ts-mem | P0 | 35.1 | 35.604 | 36.034 | 487.3 | 209186816 | 287.432 | 0 | 1.90 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-int8 | P0 | 273.827 | 282.049 | 286.165 | 58.1 | 209186816 | 1.761 | 0 | 1.76 | topk 160ab942dfd3 |
| 100000x384 | ts-mem-int8 | P0 | 35.377 | 36.353 | 36.816 | 161.2 | 209186816 | 235.655 | 0 | 2.07 | topk 160ab942dfd3 |
| 100000x384 | sqlite-vector | P0 | 45.541 | 47.409 | 49.716 | 43.1 | 209186816 | 763.828 | 0 | 1.99 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-forof | P0 | 627.485 | 635.366 | 677.348 | 76.6 | 209186816 | 1.804 | 0 | 1.84 | topk d50d55b51184 |
| 10000x768 | g5-dot | P0 | 30.266 | 31.92 | 32.475 | 68.5 | 41439232 | 1.744 | 0 | 1.39 | topk d3538fabba32 |
| 10000x768 | ts-sqlite | P0 | 43.42 | 45.228 | 46.204 | 71.5 | 41439232 | 1.762 | 0 | 1.35 | topk d3538fabba32 |
| 10000x768 | ts-mem | P0 | 7.102 | 7.301 | 7.636 | 129.2 | 41439232 | 35.784 | 0 | 1.46 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-int8 | P0 | 29.819 | 31.372 | 31.855 | 60.5 | 41439232 | 1.714 | 0 | 1.50 | topk 0d3adeccd075 |
| 10000x768 | ts-mem-int8 | P0 | 7.145 | 7.371 | 7.385 | 66.8 | 41439232 | 27.177 | 0 | 1.46 | topk 0d3adeccd075 |
| 10000x768 | sqlite-vector | P0 | 8.749 | 9.4 | 9.531 | 43.3 | 41439232 | 491.038 | 0 | 1.46 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-forof | P0 | 97.441 | 99.814 | 100.34 | 73.4 | 41439232 | 1.715 | 0 | 1.50 | topk d3538fabba32 |
| 10000x1536 | g5-dot | P0 | 52.734 | 54.521 | 54.862 | 71.8 | 82399232 | 1.83 | 0 | 1.80 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite | P0 | 74.423 | 75.948 | 76.818 | 73.6 | 82399232 | 1.819 | 0 | 1.83 | topk d7f83c58c7fb |
| 10000x1536 | ts-mem | P0 | 14.271 | 14.552 | 14.657 | 229.5 | 82399232 | 59.244 | 0 | 1.81 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-int8 | P0 | 53.835 | 55.833 | 56.681 | 62.0 | 82399232 | 1.735 | 0 | 1.81 | topk 3ce0278b50c7 |
| 10000x1536 | ts-mem-int8 | P0 | 14.3 | 14.537 | 14.7 | 93.1 | 82399232 | 42.491 | 0 | 1.70 | topk 3ce0278b50c7 |
| 10000x1536 | sqlite-vector | P0 | 16.781 | 18.157 | 19.128 | 46.1 | 82399232 | 408.99 | 0 | 1.70 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-forof | P0 | 185.009 | 187.398 | 189.044 | 78.1 | 82399232 | 1.806 | 0 | 1.65 | topk d7f83c58c7fb |
| 10000x384 | g5-dot | P1 | 21.122 | 23.14 | 24.814 | 61.2 | 20914176 | 0.717 | 0 | 1.76 | topk ac5059930e4e |
| 10000x384 | ts-sqlite | P1 | 29.836 | 32.534 | 37.327 | 62.8 | 20914176 | 0.26 | 0 | 1.94 | topk ac5059930e4e |
| 10000x384 | ts-mem | P1 | 3.522 | 3.626 | 3.742 | 91.0 | 20914176 | 61.584 | 0 | 2.02 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-int8 | P1 | 18.701 | 20.532 | 22.258 | 60.0 | 20914176 | 0.24 | 0 | 2.02 | topk 37ae245b6ba7 |
| 10000x384 | ts-mem-int8 | P1 | 3.551 | 3.747 | 3.796 | 60.3 | 20914176 | 29.001 | 0 | 2.10 | topk 37ae245b6ba7 |
| 10000x384 | sqlite-vector | P1 | 10.078 | 11.368 | 11.875 | 48.7 | 20914176 | 2.539 | 0 | 2.10 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-forof | P1 | 54.848 | 59.616 | 61.989 | 69.2 | 20914176 | 0.216 | 0 | 2.17 | topk ac5059930e4e |
| 50000x384 | g5-dot | P1 | 103.664 | 111.011 | 120.845 | 64.9 | 104587264 | 0.247 | 0 | 2.07 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite | P1 | 168.138 | 185.239 | 199.906 | 71.9 | 104587264 | 0.266 | 0 | 1.83 | topk 3c9d420c879d |
| 50000x384 | ts-mem | P1 | 17.64 | 18.62 | 19.283 | 203.7 | 104587264 | 245.252 | 0 | 1.64 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-int8 | P1 | 111.26 | 119.396 | 122.413 | 61.8 | 104587264 | 0.239 | 0 | 1.64 | topk 33f55b7672bf |
| 50000x384 | ts-mem-int8 | P1 | 17.727 | 18.065 | 18.325 | 104.8 | 104587264 | 123.09 | 0 | 2.76 | topk 33f55b7672bf |
| 50000x384 | sqlite-vector | P1 | 49.938 | 52.137 | 54.319 | 48.2 | 104587264 | 1.26 | 0 | 2.62 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-forof | P1 | 295.855 | 308.02 | 324.115 | 74.4 | 104587264 | 0.247 | 0 | 2.44 | topk 3c9d420c879d |
| 100000x384 | g5-dot | P1 | 210.971 | 219.183 | 239.256 | 71.2 | 209186816 | 0.26 | 0 | 1.79 | topk d50d55b51184 |
| 100000x384 | ts-sqlite | P1 | 359.358 | 372.414 | 400.727 | 69.6 | 209186816 | 0.234 | 0 | 1.94 | topk d50d55b51184 |
| 100000x384 | ts-mem | P1 | 35.233 | 36.462 | 37.311 | 349.9 | 209186816 | 416.076 | 0 | 1.49 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-int8 | P1 | 236.791 | 249.283 | 277.93 | 62.1 | 209186816 | 0.234 | 0 | 1.45 | topk 160ab942dfd3 |
| 100000x384 | ts-mem-int8 | P1 | 35.433 | 36.324 | 37.766 | 156.0 | 209186816 | 257.437 | 0 | 1.35 | topk 160ab942dfd3 |
| 100000x384 | sqlite-vector | P1 | 99.777 | 104.336 | 109.802 | 48.2 | 209186816 | 1.349 | 0 | 1.48 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-forof | P1 | 614.593 | 636.373 | 672.09 | 74.9 | 209186816 | 0.235 | 0 | 1.81 | topk d50d55b51184 |
| 10000x768 | g5-dot | P1 | 38.252 | 41.298 | 42.4 | 67.8 | 41439232 | 0.323 | 0 | 1.91 | topk d3538fabba32 |
| 10000x768 | ts-sqlite | P1 | 49.716 | 56.056 | 60.873 | 69.6 | 41439232 | 0.251 | 0 | 1.77 | topk d3538fabba32 |
| 10000x768 | ts-mem | P1 | 7.124 | 7.306 | 7.463 | 135.1 | 41439232 | 67.124 | 0 | 1.65 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-int8 | P1 | 27.949 | 32.297 | 35.135 | 61.5 | 41439232 | 0.239 | 0 | 1.65 | topk 0d3adeccd075 |
| 10000x768 | ts-mem-int8 | P1 | 7.142 | 7.249 | 7.377 | 70.2 | 41439232 | 33.454 | 0 | 1.71 | topk 0d3adeccd075 |
| 10000x768 | sqlite-vector | P1 | 19.5 | 20.647 | 21.989 | 50.4 | 41439232 | 1.521 | 0 | 1.71 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-forof | P1 | 98.81 | 104.394 | 106.771 | 73.6 | 41439232 | 0.259 | 0 | 1.65 | topk d3538fabba32 |
| 10000x1536 | g5-dot | P1 | 68.199 | 71.819 | 74.637 | 71.5 | 82399232 | 0.252 | 0 | 1.53 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite | P1 | 88.337 | 94.176 | 98.178 | 73.8 | 82399232 | 0.25 | 0 | 1.79 | topk d7f83c58c7fb |
| 10000x1536 | ts-mem | P1 | 14.326 | 14.539 | 14.717 | 220.9 | 82399232 | 116.543 | 0 | 1.86 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-int8 | P1 | 48.921 | 55.968 | 57.679 | 64.5 | 82399232 | 0.243 | 0 | 1.87 | topk 3ce0278b50c7 |
| 10000x1536 | ts-mem-int8 | P1 | 14.309 | 14.49 | 14.646 | 89.9 | 82399232 | 55.858 | 0 | 1.81 | topk 3ce0278b50c7 |
| 10000x1536 | sqlite-vector | P1 | 33.643 | 35.338 | 36.114 | 52.7 | 82399232 | 1.056 | 0 | 1.75 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-forof | P1 | 187.424 | 194.679 | 204.652 | 74.9 | 82399232 | 0.244 | 0 | 1.85 | topk d7f83c58c7fb |
| 10000x384 | g5-dot | P2 | 24.735 | 26.021 | 27.024 | 61.2 | 20914176 | 0.553 | 0 | 1.96 | topk ac5059930e4e |
| 10000x384 | ts-sqlite | P2 | 34.338 | 36.381 | 36.96 | 68.7 | 20914176 | 0.412 | 0 | 1.89 | topk ac5059930e4e |
| 10000x384 | ts-mem | P2 | 3.525 | 3.641 | 3.763 | 91.9 | 20914176 | 54.132 | 0 | 1.89 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-int8 | P2 | 21.037 | 22.33 | 23.674 | 60.9 | 20914176 | 0.245 | 0 | 1.82 | topk 37ae245b6ba7 |
| 10000x384 | ts-mem-int8 | P2 | 3.536 | 3.574 | 3.677 | 61.2 | 20914176 | 26.522 | 0 | 1.82 | topk 37ae245b6ba7 |
| 10000x384 | sqlite-vector | P2 | 10.066 | 11.912 | 12.329 | 47.8 | 20914176 | 1.76 | 0 | 2.16 | topk ac5059930e4e |
| 10000x384 | ts-sqlite-forof | P2 | 61.169 | 64.093 | 65.261 | 73.6 | 20914176 | 0.226 | 0 | 2.16 | topk ac5059930e4e |
| 50000x384 | g5-dot | P2 | 120.196 | 124.447 | 125.746 | 71.1 | 104587264 | 0.236 | 0 | 1.90 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite | P2 | 190.799 | 197.808 | 203.897 | 72.7 | 104587264 | 0.252 | 0 | 1.99 | topk 3c9d420c879d |
| 50000x384 | ts-mem | P2 | 17.627 | 17.998 | 18.188 | 204.1 | 104587264 | 220.785 | 0 | 1.59 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-int8 | P2 | 123.987 | 130.806 | 133.222 | 61.3 | 104587264 | 0.254 | 0 | 1.59 | topk 33f55b7672bf |
| 50000x384 | ts-mem-int8 | P2 | 17.723 | 18 | 18.252 | 106.2 | 104587264 | 129.955 | 0 | 1.58 | topk 33f55b7672bf |
| 50000x384 | sqlite-vector | P2 | 50.074 | 54.142 | 55.986 | 49.2 | 104587264 | 0.998 | 0 | 1.53 | topk 3c9d420c879d |
| 50000x384 | ts-sqlite-forof | P2 | 323.932 | 333.482 | 342.092 | 75.1 | 104587264 | 0.247 | 0 | 1.45 | topk 3c9d420c879d |
| 100000x384 | g5-dot | P2 | 246.594 | 258.738 | 269.631 | 70.3 | 209186816 | 0.26 | 0 | 1.24 | topk d50d55b51184 |
| 100000x384 | ts-sqlite | P2 | 408.167 | 419.202 | 423.292 | 70.7 | 209186816 | 0.38 | 0 | 1.67 | topk d50d55b51184 |
| 100000x384 | ts-mem | P2 | 35.194 | 35.872 | 36.381 | 351.3 | 209186816 | 429.239 | 0 | 1.41 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-int8 | P2 | 262.981 | 272.686 | 278.394 | 62.5 | 209186816 | 0.27 | 0 | 1.35 | topk 160ab942dfd3 |
| 100000x384 | ts-mem-int8 | P2 | 35.501 | 37.178 | 37.956 | 151.5 | 209186816 | 275.982 | 0 | 1.41 | topk 160ab942dfd3 |
| 100000x384 | sqlite-vector | P2 | 99.747 | 104.02 | 106.03 | 48.3 | 209186816 | 1.251 | 0 | 1.35 | topk d50d55b51184 |
| 100000x384 | ts-sqlite-forof | P2 | 673.386 | 686.783 | 728.551 | 75.6 | 209186816 | 0.27 | 0 | 4.21 | topk d50d55b51184 |
| 10000x768 | g5-dot | P2 | 43.915 | 47.088 | 48.11 | 68.7 | 41439232 | 0.244 | 0 | 2.04 | topk d3538fabba32 |
| 10000x768 | ts-sqlite | P2 | 56.779 | 59.578 | 61.335 | 70.4 | 41439232 | 0.266 | 0 | 2.11 | topk d3538fabba32 |
| 10000x768 | ts-mem | P2 | 7.123 | 7.264 | 7.369 | 135.7 | 41439232 | 74.485 | 0 | 2.40 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-int8 | P2 | 30.416 | 32.117 | 32.518 | 62.0 | 41439232 | 0.232 | 0 | 2.45 | topk 0d3adeccd075 |
| 10000x768 | ts-mem-int8 | P2 | 7.147 | 7.323 | 7.434 | 71.6 | 41439232 | 35.822 | 0 | 2.33 | topk 0d3adeccd075 |
| 10000x768 | sqlite-vector | P2 | 19.442 | 20.326 | 21.593 | 50.7 | 41439232 | 1.383 | 0 | 2.33 | topk d3538fabba32 |
| 10000x768 | ts-sqlite-forof | P2 | 108.367 | 112.994 | 113.94 | 74.3 | 41439232 | 0.233 | 0 | 2.23 | topk d3538fabba32 |
| 10000x1536 | g5-dot | P2 | 79.186 | 83.091 | 86.09 | 71.9 | 82399232 | 0.233 | 0 | 1.97 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite | P2 | 100.962 | 104.426 | 105.903 | 75.0 | 82399232 | 0.26 | 0 | 1.69 | topk d7f83c58c7fb |
| 10000x1536 | ts-mem | P2 | 14.32 | 14.52 | 14.707 | 221.6 | 82399232 | 121.779 | 0 | 1.82 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-int8 | P2 | 54.841 | 57.94 | 59.75 | 65.2 | 82399232 | 0.255 | 0 | 1.76 | topk 3ce0278b50c7 |
| 10000x1536 | ts-mem-int8 | P2 | 14.308 | 14.429 | 14.728 | 90.3 | 82399232 | 54.358 | 0 | 1.64 | topk 3ce0278b50c7 |
| 10000x1536 | sqlite-vector | P2 | 33.938 | 35.577 | 38.375 | 53.0 | 82399232 | 1.082 | 0 | 1.67 | topk d7f83c58c7fb |
| 10000x1536 | ts-sqlite-forof | P2 | 207.21 | 214.33 | 215.49 | 76.4 | 82399232 | 0.395 | 0 | 1.69 | topk d7f83c58c7fb |

## Reference profile P1 thresholds (listed only)

| cell | impl | p95 <= 200 ms | RSS <= 400 MB |
|---|---|---|---|
| 10000x384 | g5-dot | true | true |
| 10000x384 | ts-sqlite | true | true |
| 10000x384 | ts-mem | true | true |
| 10000x384 | ts-sqlite-int8 | true | true |
| 10000x384 | ts-mem-int8 | true | true |
| 10000x384 | sqlite-vector | true | true |
| 10000x384 | ts-sqlite-forof | true | true |
| 50000x384 | g5-dot | true | true |
| 50000x384 | ts-sqlite | true | true |
| 50000x384 | ts-mem | true | true |
| 50000x384 | ts-sqlite-int8 | true | true |
| 50000x384 | ts-mem-int8 | true | true |
| 50000x384 | sqlite-vector | true | true |
| 50000x384 | ts-sqlite-forof | false | true |
| 100000x384 | g5-dot | false | true |
| 100000x384 | ts-sqlite | false | true |
| 100000x384 | ts-mem | true | true |
| 100000x384 | ts-sqlite-int8 | false | true |
| 100000x384 | ts-mem-int8 | true | true |
| 100000x384 | sqlite-vector | true | true |
| 100000x384 | ts-sqlite-forof | false | true |
| 10000x768 | g5-dot | true | true |
| 10000x768 | ts-sqlite | true | true |
| 10000x768 | ts-mem | true | true |
| 10000x768 | ts-sqlite-int8 | true | true |
| 10000x768 | ts-mem-int8 | true | true |
| 10000x768 | sqlite-vector | true | true |
| 10000x768 | ts-sqlite-forof | true | true |
| 10000x1536 | g5-dot | true | true |
| 10000x1536 | ts-sqlite | true | true |
| 10000x1536 | ts-mem | true | true |
| 10000x1536 | ts-sqlite-int8 | true | true |
| 10000x1536 | ts-mem-int8 | true | true |
| 10000x1536 | sqlite-vector | true | true |
| 10000x1536 | ts-sqlite-forof | true | true |

## Cold start (exec to first answer, 10k x 384)

| profile | variant | impl | p50 ms | runs ms | exits |
|---|---|---|---|---|---|
| P0 | ts-only binary | ts-sqlite | 52.9 | 53.1 54.2 52.0 51.3 50.5 52.9 53.8 52.8 53.9 55.4 | 0 0 0 0 0 0 0 0 0 0 |
| P0 | with-extension binary | sqlite-vector | 316.0 | 308.3 316.0 372.4 312.2 351.9 379.1 308.6 352.0 398.1 314.4 | 0 0 0 0 0 0 0 0 0 0 |
| P1 | ts-only binary | ts-sqlite | 87.7 | 97.9 86.4 87.7 88.7 96.6 87.6 87.3 89.0 85.5 87.8 | 0 0 0 0 0 0 0 0 0 0 |
| P1 | with-extension binary | sqlite-vector | 58.3 | 65.9 59.4 59.8 58.3 58.1 58.3 59.2 57.5 61.2 57.7 | 0 0 0 0 0 0 0 0 0 0 |

## Recall@10 int8 vs f32 (host, 200 queries)

| cell | recall mean | recall min | identical lists | exit |
|---|---|---|---|---|
| 10000x384 | 0.975 | 0.8 | 47 | 0 |
| 50000x384 | 0.972 | 0.8 | 34 | 0 |
| 100000x384 | 0.967 | 0.8 | 31 | 0 |
| 10000x768 | 0.979 | 0.9 | 51 | 0 |
| 10000x1536 | 0.977 | 0.8 | 43 | 0 |

## Profiles and power/load snapshots

| profile | waited s | load1 at start | NOISY | power before | uptime before | uptime after | power after |
|---|---|---|---|---|---|---|---|
| P0 | 0 | 1.56 | true | Now drawing from 'AC Power' | 19:20  up 10:24, 1 user, load averages: 1.56 2.17 2.31 | 19:32  up 10:36, 1 user, load averages: 1.46 1.71 1.98 | Now drawing from 'AC Power' |
| P1 | 45 | 1.76 | true | Now drawing from 'AC Power' | 19:33  up 10:37, 1 user, load averages: 1.76 1.79 1.99 | 19:45  up 10:49, 1 user, load averages: 1.53 1.67 1.80 | Now drawing from 'AC Power' |
| P2 | 60 | 1.96 | true | Now drawing from 'AC Power' | 19:46  up 10:50, 1 user, load averages: 1.96 1.90 1.88 | 19:59  up 11:03, 1 user, load averages: 1.85 1.98 1.90 | Now drawing from 'AC Power' |

## Binaries

| target | file | bytes | sha256 |
|---|---|---|---|
| darwin-arm64 | p7-vectors | 91191042 | 55eb7bc3ee9400829dd0ea08fcfb68cc65ea2c16db8a13642cfe51678ba19427 |
| darwin-arm64 | p7-vectors-ts-only | 89176578 | 7a1a9817c19febbb7bde7a7f99bf554f6cfff6466f7d80f2a331eaa93d7b9b79 |
| linux-arm64 | p7-vectors | 109431800 | 1dd220735b25fae31d9a32850c95ec8b5e8ae0f147a90d02b941d05dc54c9594 |
| linux-arm64 | p7-vectors-ts-only | 109300728 | 910cd8640a6f88c122877eadd8260afee5a7f48add4041ca70c253fb03e5d0e0 |

## Generated datasets

| cell | exit | db bytes |
|---|---|---|
| 10000x384 | 0 | 20914176 |
| 50000x384 | 0 | 104587264 |
| 100000x384 | 0 | 209186816 |
| 10000x768 | 0 | 41439232 |
| 10000x1536 | 0 | 82399232 |

## Gate

```json
{
  "cell": "10000x384",
  "impl": "g5-dot",
  "profile": "P0",
  "p95_ms": 18.638,
  "g5_p95_ms": 17.74,
  "band_ms": [
    13.305,
    22.174999999999997
  ],
  "pass": true,
  "exit": 0,
  "load1_before": 1.564453125
}
```

## Host

```json
{
  "cpu": "Apple M1 Pro",
  "memsize_bytes": "17179869184",
  "ncpu": "8",
  "macos": "27.2.1",
  "uname": "Darwin 192.168.1.9 27.2.0 Darwin Kernel Version 27.2.0: Thu Oct 15 00:02:46 PDT 2026; root:xnu-13432.41.4~25/RELEASE_ARM64_T6000 arm64",
  "bun": "1.4.5",
  "docker": "29.10.1",
  "docker_info": "ncpu=8 mem_total=8319705088 arch=aarch64 os=Docker Desktop",
  "df_h": "Filesystem        Size    Used   Avail Capacity iused ifree %iused  Mounted on\n/dev/disk3s1s1   460Gi    13Gi    36Gi    27%    487k  374M    0%   /",
  "df_k": "Filesystem     1024-blocks      Used Available Capacity iused     ifree %iused  Mounted on\n/dev/disk3s1s1   482797652  13441604  37363992    27%  486811 373639920    0%   /",
  "df_before": "Filesystem        Size    Used   Avail Capacity iused ifree %iused  Mounted on\n/dev/disk3s1s1   460Gi    13Gi    36Gi    27%    487k  374M    0%   /",
  "df_after": "Filesystem        Size    Used   Avail Capacity iused ifree %iused  Mounted on\n/dev/disk3s1s1   460Gi    13Gi    34Gi    28%    487k  357M    0%   /"
}
```

## Commands and exit codes

| Command (from repo root) | Exit | Observed |
|---|---|---|
| `tools/spikes/node_modules/.bin/tsc --noEmit -p tools/spikes/tsconfig.json`, output filtered to `p7-vectors` | n/a | no diagnostics in `p7-vectors` |
| `bun tools/spikes/p7-vectors/drive-timing.ts init` | 0 | scratch created, host facts and `df` before recorded |
| `... build <scratch>` | 0 | darwin-arm64 and linux-arm64, both variants each |
| `... gen <scratch>` | 0 | five datasets (host, not timed) |
| Smoke, 1000 x 384, host (`env -i`) | 0 | `g5-dot`, `ts-sqlite`, `ts-sqlite-forof`, `ts-mem`: identical top-k sha256 prefix `7eb5dbaa6ace` |
| `... p0 <scratch>` | 0 | gate PASS (`g5-dot`, p95 18.638 ms); cold start P0 done |
| `... p1 <scratch>` | 0 | 35 of 35 measures exit 0; cold start P1 done; image and container removed |
| `... p2 <scratch>` | 0 | 35 of 35 measures exit 0; image and container removed |
| `... recall <scratch>` | 0 | five cells, host, after all timed runs |
| `... report <scratch>` | 0 | `results.md` written |
| `bash tools/spikes/p7-vectors/run.sh darwin-arm64` (correctness, after the `nearest.ts` change) | 0 | pinned hash yes; `(b)` 20/20 PASS |
| `bash tools/spikes/p7-vectors/run.sh linux-arm64` (correctness, docker `linux/arm64`) | 0 | `loadExtension ok`; pinned hash yes; `(b)` 20/20 PASS |

## Versions

- Bun 1.4.5 (host and every binary).
- macOS 27.2.1, Darwin 27.2.0 (`uname -a`).
- Docker 29.10.1, Docker Desktop VM (8 CPUs, 8319705088 bytes).
- SQLite: ts-only darwin binary 3.54.0 (Apple build bundled with Bun); with-extension darwin binary 3.50.2 (embedded `libsqlite3.dylib` from `@effect-native/libsqlite@3.51.0`, as G1); linux-arm64 containers 3.54.1.
- sqlite-vector 1.1.2 (pinned, same SHA-512 and library SHA-256 as the correctness run).
- Debian base `debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` (containers).

## Host state

- Apple M1 Pro, 8 logical CPUs, 17179869184 bytes memory, AC power throughout (`pmset -g batt`).
- Profile snapshots (`uptime`, power) are in the profiles table above. Load before and after each profile is recorded there.

## Not verified

- Repeatability: each cell is one process of 200 timed queries; no second run of any cell.
- The P0 cold start with the extension (316.0 ms) against P1 (58.3 ms): the cause is not verified.
- The gap between this run's `ts-sqlite` p95 (29.66 ms) and the parent's diagnosis (23.5 ms) on the same algorithm: not investigated.
- How much of each NOISY flag is self-induced load: not separated (the flag counts any start above 2.0).
- Docker cgroup behavior under `--memory=1g`: no OOM or kill occurred in any cell; whether swap was used (Docker default swap 2 GiB total for P1) is not verified.
- Docker cold-start timing includes `docker exec` overhead; not separated from the process time.
- linux/amd64 timing: not run (by design).
- Code signing, notarization, Gatekeeper behavior of the extracted darwin libraries: not verified (as G1).
- Whether `g5-dot` returns the same top-k as the cosine scans on real (non-unit) embeddings: not verified; the dataset is unit-length, and the hashes match only on this dataset.
- Recall: measured per cell on 200 queries (mean 0.967 to 0.979, min 0.8 to 0.9); no statement of the S5 recall rule is made here.

## Temporary paths

- Scratch NOT removed: `rm -rf` was blocked by the safety hook (attempted twice). Remaining, all mine: `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/gpRjZLLL/ga3bpRbB/p7-timing-jRKjyJ/` (889 MB: `bin/`, `cells/`, `results.json`, `results.md`, `header.md`, `footer.md`, `p0.log`, `p1.log`, `p2.log`, `smoke.db`) and `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/gpRjZLLL/ga3bpRbB/corr-darwin.log` and `corr-linux.log`. The parent's directory `ga3bpRbB` itself remains. Delete by hand.
- No container and no pulled image from this task remains: `docker ps -a` is empty; `docker image ls -a` lists only the pre-existing `pgvector/pgvector:pg17`.
