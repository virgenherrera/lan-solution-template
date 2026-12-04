# R2 E6: does the vector scan block the event loop, and does a Worker fix it

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T12, S1-S2, S7, S8). Spike: `tools/spikes/r2-vector-eventloop/` (`e6.ts`, `scan.ts`, `scan-worker.ts`, `build.sh`, `measure.sh`, `drive.ts`, `report.ts`, raw output in `results/`). Nothing under `apps/` or `libs/` changed.

## Question, criterion, verdict (S8, in its own words)

Question: the scan itself lives in `apps/api-gateway/src/db/sqlite/sqlite.adapter.ts` (`nearestNow`, exact cosine over a bun:sqlite BLOB table, synchronous). Moving it into a Worker is the mitigation.

Criterion (S8): "PASS if the Worker variant keeps the health p95 within 2x of the negative control while V0 does not (or the evidence shows with numbers why not); report PSS of the server for both variants."

| profile | V0 (scan on the main thread) | V1 (scan in one Worker) | verdict |
|---|---|---|---|
| unthrottled (`--cpus=2`) | health p95 median 164.6 ms (10k), 942.8 ms (50k): 33x and 189x the negative control's 4.99 ms | 0.74 ms (10k), 0.72 ms (50k): 0.15x, 0.14x of the control (below it, see Findings) | PASS |
| 1-thread bracket (`--cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000`) | 2,698.8 ms (10k), 4,601.5 ms (50k): 550x and 937x the control's 4.91 ms | 77.1 ms (10k), 69.5 ms (50k): 15.7x and 14.2x the control | criterion NOT EVALUABLE with this profile (V1 is 14x to 16x the control, V0 550x to 937x; see "Parent review") |

So the Worker removes the stall when the process has two cores, and does not keep the health p95 within 2x of the control when the whole container shares about 0.26 of one core. S8's "(or the evidence shows with numbers why not)": see Findings 3; the cause is stated as a hypothesis, not measured. The profile is NOT calibrated (`docs/evidence/r2-device-profile.md`), so the 1-thread numbers are a bracket, never "the time on a Raspberry Pi".

## What was run

- `E6_SETUP=1 bun tools/spikes/r2-vector-eventloop/drive.ts /tmp/e6-smoke 0` (setup only, 0 cycles): `build.sh` (`bun build --compile --target=bun-linux-arm64 e6.ts scan-worker.ts`, one binary with the worker as a second entrypoint), `docker volume create r2-e6-data`, and `e6 build-db` inside a container for `/data/v10000.db` and `/data/v50000.db`: 384 dims, random unit vectors, seeded PRNG (mulberry32, seed `1000+id`), table `vectors (id INTEGER PRIMARY KEY, e BLOB)` like the gateway. Built once, in a container, then mounted read-only in every run (the same file for every run).
- `E6_WAIT_MS=0 bun tools/spikes/r2-vector-eventloop/drive.ts results 5 6000` from `tools/spikes/r2-vector-eventloop/`: 5 cycles; in each cycle, for each profile (unthrottled, then 1-thread), the six variants in this order: `nc`, `pc`, `v0` 10k, `v1` 10k, `v0` 50k, `v1` 50k. 60 runs, one container at a time: `docker run --rm --platform linux/arm64 <profile flags> -v <scratch>:/w:ro -v r2-e6-data:/data:ro debian@sha256:e67eeead...49ce0e bash /w/measure.sh <variant> <size> 6000`.
  - unthrottled flags: `--memory=512m --cpus=2`. 1-thread flags: `--memory=512m --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000` (the CPU flags of `PI4_FLAGS`, with the 512 MB memory of S2; the I/O throttle and `--memory=2g` of `PI4_FLAGS` were NOT used, because S7 names only the CPU flags and an io throttle would add a second variable to a CPU experiment).
- `bun report.ts results > results/report-all.md` and `EXCL=1 bun report.ts results > results/report-excl-noisy.md` (the second one drops the runs flagged noisy). Raw per-run output (server log, load client line, health client line, `RUN` line with PSS): `results/run*.txt`; the host gate record: `results/index.jsonl`; the console log: `results.log`.

Roles in `measure.sh` (inside the container): start `e6 server <variant>`, wait for `ready` (the server runs one warm-up scan before listening), read PSS idle from `/proc/<pid>/smaps_rollup`, then start the clients with a common absolute start time 2 s ahead.

- Server: `node:http` on bun:sqlite, `GET /health` -> `ok`, `GET /search?q=<seed>` -> top 10 of `nearestNow` over a query vector generated from the seed. V0 (`v0`): the scan runs on the main thread. V1 (`v1`): the scan runs in one Worker (`scan-worker.ts`, own read-only connection) with a `postMessage` round trip per search. `nc` = V0 server with no search load (negative control). `pc` = V0 server with no search load plus a synchronous 200 ms busy loop every 1 s (positive control).
- Scan: `scan.ts` is a copy of `nearestNow` (`sqlite.adapter.ts` lines 59-87) and `norm` (`sqlite-value.ts` lines 1-5). The loop is unchanged, including `row.e.slice().buffer` per row and the sorted insertion into `top`. Edits: the database and the query are arguments (the original reads `this.db`), and the `NearestHit` type is local.
- Load: a separate `e6 load` process in the same container runs 4 concurrent search loops (keep-alive HTTP) and counts the searches completed inside the window. A second process `e6 health` sends `GET /health` every 50 ms on a fixed schedule, overlapping requests allowed so a stall is not hidden by waiting for the reply (no coordinated omission); latency is send to end of response. The window is 6 s, so each run has 120 health samples.

## Environment

- Docker Desktop on macOS, the VM and image as in `r2-device-profile.md`; native arm64 containers (no emulation). Bun 1.4.5 on the host, binary `bun-linux-aarch64-v1.4.5`.
- df before: `/dev/disk3s1s1 460Gi 13Gi 32Gi 29% 487k 333M 0%`; df after (volume and image removed): `/dev/disk3s1s1 460Gi 13Gi 31Gi 30% 487k 327M 0%`. Scratch: three build directories of 118 MB each plus 352 KB of results (under 1 GB; the build directories are listed in the report to the parent because `rm -rf` is blocked).
- Cleanup: `docker volume rm r2-e6-data` and `docker rmi debian@sha256:e67eeead...` (the image was pulled by this run); `docker ps -a` is empty and `docker images` lists only `pgvector/pgvector:pg17`, which pre-existed. Docker was left running.

## Controls (S7)

- Negative control `nc` (no searches): health p95 4.44 / 4.99 / 8.35 ms (min / median / max, unthrottled) and 4.50 / 4.91 / 7.36 ms (1-thread). No stall: the largest health latency was 29.8 ms unthrottled and 118.5 ms at 1-thread (one run with p99 104 ms), so it shows no effect of a search. PASSES as a control. Its p95 (about 5 ms, p50 about 2.4 ms) is higher than the p95 of V1 (0.7 ms), see Finding 2.
- Positive control `pc` (known 200 ms busy loop every 1 s): health p95 148.6 / 151.8 / 157.2 ms unthrottled, 185.8 / 196.3 / 198.8 ms 1-thread; max 198-208 ms unthrottled and 225-248 ms 1-thread. The measurement sees an event-loop stall of the injected size (health max equals the 200 ms block, 1-thread a little above because of the throttle). PASSES as a control.
- Interleaving: V0/V1 and the controls alternate inside every cycle (nc, pc, v0-10k, v1-10k, v0-50k, v1-50k, per profile), 5 runs per cell, every run listed below.
- Host-noise gate: see Deviations 2. The gate was not honoured as written; load1 before and after is recorded for every run.
- No output was filtered before checking that numbers were printed: `report.ts` prints `NO NUMBERS in <file>` for a run without a health line and a `RUN` line; none printed. All 60 runs have 120 health samples and 0 search errors. Exit code of every container is 143: it is the exit status of `measure.sh`'s final `wait` after its own `kill -TERM` of the server (a script artifact, not a crash); the numbers are printed before it.

## Numbers

### Summary, all 60 runs (noisy ones included)


| profile | variant | size | runs | health p50 ms | health p95 ms min / median / max | p95 ratio to NC median | health p99 median ms | health max median ms | searches/s median | PSS idle kB median | PSS end kB median |
|---|---|---|---|---|---|---|---|---|---|---|---|
| unthrottled | nc | - | 5 | 2.48 | 4.44 / 4.99 / 8.35 | 1 | 10.94 | 28.49 | - | 46801 | 34469 |
| unthrottled | pc | - | 5 | 2.37 | 148.59 / 151.79 / 157.16 | 30.42 | 199.57 | 201.04 | - | 47186 | 34949 |
| unthrottled | v0 | 10000 | 5 | 122.66 | 162.58 / 164.55 / 176.01 | 32.98 | 198.63 | 210.93 | 38.67 | 46509 | 39349 |
| unthrottled | v1 | 10000 | 5 | 0.43 | 0.67 / 0.74 / 0.81 | 0.15 | 1.19 | 6.84 | 38 | 56650 | 52232 |
| unthrottled | v0 | 50000 | 5 | 672.87 | 941.88 / 942.75 / 984.95 | 188.93 | 981.63 | 982.7 | 8.17 | 46860 | 39147 |
| unthrottled | v1 | 50000 | 5 | 0.47 | 0.66 / 0.72 / 1.05 | 0.14 | 1.03 | 6.81 | 8.17 | 55718 | 50235 |
| onethread | nc | - | 5 | 2.31 | 4.5 / 4.91 / 7.36 | 1 | 16.98 | 64.39 | - | 46774 | 35610 |
| onethread | pc | - | 5 | 2.7 | 185.75 / 196.29 / 198.76 | 39.98 | 244.18 | 246.7 | - | 46881 | 25356 |
| onethread | v0 | 10000 | 5 | 1676.01 | 2387.63 / 2698.76 / 3070.22 | 549.65 | 2903.31 | 2903.33 | 2.67 | 46357 | 36254 |
| onethread | v1 | 10000 | 5 | 3.85 | 62.64 / 77.1 / 91.89 | 15.7 | 198.71 | 272.19 | 2 | 55070 | 46370 |
| onethread | v0 | 50000 | 5 | 3204.65 | 4467.96 / 4601.52 / 4978.62 | 937.17 | 4800.15 | 4903.31 | 0.5 | 46572 | 36354 |
| onethread | v1 | 50000 | 5 | 4.39 | 67.63 / 69.52 / 302.47 | 14.16 | 197.28 | 261.71 | 0.33 | 55363 | 47370 |

Runs: 60, flagged noisy (load1 before or after above 4): 11, exit codes: 143

### Summary without the runs flagged noisy (11 runs removed: load1 before or after above 4)


| profile | variant | size | runs | health p50 ms | health p95 ms min / median / max | p95 ratio to NC median | health p99 median ms | health max median ms | searches/s median | PSS idle kB median | PSS end kB median |
|---|---|---|---|---|---|---|---|---|---|---|---|
| unthrottled | nc | - | 3 | 2.49 | 4.44 / 4.78 / 6.58 | 1 | 10.94 | 28.02 | - | 46672 | 34364 |
| unthrottled | pc | - | 3 | 2.37 | 148.59 / 151.79 / 157.16 | 31.76 | 199.57 | 201.7 | - | 47110 | 34949 |
| unthrottled | v0 | 10000 | 4 | 123.84 | 162.58 / 164.5 / 176.01 | 34.42 | 196.73 | 206.5 | 38.67 | 46499 | 39339.5 |
| unthrottled | v1 | 10000 | 5 | 0.43 | 0.67 / 0.74 / 0.81 | 0.15 | 1.19 | 6.84 | 38 | 56650 | 52232 |
| unthrottled | v0 | 50000 | 4 | 672.52 | 941.88 / 942.42 / 966.5 | 197.16 | 980.64 | 982.64 | 8.17 | 46860.5 | 39126.5 |
| unthrottled | v1 | 50000 | 4 | 0.46 | 0.66 / 0.72 / 1.05 | 0.15 | 1.06 | 6.78 | 8.17 | 55655.5 | 50101.5 |
| onethread | nc | - | 4 | 2.3 | 4.5 / 4.83 / 7.36 | 1 | 15.91 | 68.55 | - | 46717 | 35563.5 |
| onethread | pc | - | 4 | 2.67 | 185.75 / 197.45 / 198.76 | 40.84 | 245.44 | 247.33 | - | 46886 | 25382.5 |
| onethread | v0 | 10000 | 5 | 1676.01 | 2387.63 / 2698.76 / 3070.22 | 558.17 | 2903.31 | 2903.33 | 2.67 | 46357 | 36254 |
| onethread | v1 | 10000 | 5 | 3.85 | 62.64 / 77.1 / 91.89 | 15.95 | 198.71 | 272.19 | 2 | 55070 | 46370 |
| onethread | v0 | 50000 | 4 | 3169.44 | 4467.96 / 4555.83 / 4978.62 | 942.26 | 4748.55 | 4856.11 | 0.5 | 46581 | 36382 |
| onethread | v1 | 50000 | 4 | 4.37 | 68.99 / 88.17 / 302.47 | 18.24 | 197.74 | 263.09 | 0.33 | 55329.5 | 47410 |

Runs: 49, flagged noisy (load1 before or after above 4): 0, exit codes: 143

The ratio column is the median health p95 of the cell divided by the median health p95 of the `nc` cell of the same profile and table. PSS idle = after `ready` and one warm-up scan, before the clients; PSS end = at the end of the window; PSS is the server process (main thread plus Worker threads) from `/proc/<pid>/smaps_rollup`. The medians in "searches/s" are over the runs in the window of 6 s: at 1-thread and 50k the load client completes 2-4 searches per window, so that figure is coarse.

### Every run

| run | profile | variant | size | exit | load1 before | load1 after | noisy | health n | p50 ms | p95 ms | p99 ms | max ms | searches/s | search p95 ms | search errors | PSS idle kB | PSS end kB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| run01-c1-unthrottled-nc-50000 | unthrottled | nc | - | 143 | 4.4 | 4.18 | yes | 120 | 2.17 | 4.99 | 9.62 | 29.75 | - | - | - | 46801 | 34477 |
| run02-c1-unthrottled-pc-50000 | unthrottled | pc | - | 143 | 4.18 | 3.61 | yes | 120 | 2.36 | 149.8 | 200.4 | 201.04 | - | - | - | 47378 | 24717 |
| run03-c1-unthrottled-v0-10000 | unthrottled | v0 | 10000 | 143 | 3.61 | 3.38 | no | 120 | 125.03 | 162.58 | 176.76 | 197.54 | 38.83 | 176.6 | 0 | 46543 | 39314 |
| run04-c1-unthrottled-v1-10000 | unthrottled | v1 | 10000 | 143 | 3.38 | 3.08 | no | 120 | 0.42 | 0.81 | 1.36 | 6.97 | 37.17 | 124.3 | 0 | 56650 | 52052 |
| run05-c1-unthrottled-v0-50000 | unthrottled | v0 | 50000 | 143 | 3.08 | 2.84 | no | 120 | 697.34 | 966.5 | 998.01 | 999.65 | 8 | 732.4 | 0 | 46802 | 39373 |
| run06-c1-unthrottled-v1-50000 | unthrottled | v1 | 50000 | 143 | 2.84 | 2.94 | no | 120 | 0.46 | 0.73 | 1.03 | 6.75 | 7.67 | 597.2 | 0 | 55582 | 49954 |
| run07-c1-onethread-nc-50000 | onethread | nc | - | 143 | 2.94 | 2.78 | no | 120 | 2.34 | 7.36 | 104.4 | 118.47 | - | - | - | 46454 | 35610 |
| run08-c1-onethread-pc-50000 | onethread | pc | - | 143 | 2.78 | 2.74 | no | 120 | 2.81 | 198.62 | 248.73 | 248.78 | - | - | - | 46881 | 25279 |
| run09-c1-onethread-v0-10000 | onethread | v0 | 10000 | 143 | 2.74 | 2.54 | no | 120 | 1832.25 | 2901.04 | 2993.82 | 2995.04 | 2.67 | 1798 | 0 | 46513 | 36306 |
| run10-c1-onethread-v1-10000 | onethread | v1 | 10000 | 143 | 2.54 | 2.23 | no | 120 | 4.8 | 91.89 | 198.71 | 284.2 | 2 | 2193 | 0 | 55102 | 46370 |
| run11-c1-onethread-v0-50000 | onethread | v0 | 50000 | 143 | 2.23 | 2.51 | no | 120 | 3215.61 | 4467.96 | 4595.72 | 4670.72 | 0.5 | 6407.1 | 0 | 46590 | 36410 |
| run12-c1-onethread-v1-50000 | onethread | v1 | 50000 | 143 | 2.51 | 2.39 | no | 120 | 4.35 | 68.99 | 194.82 | 261.71 | 0.33 | 6008.4 | 0 | 55374 | 47370 |
| run13-c2-unthrottled-nc-50000 | unthrottled | nc | - | 143 | 2.39 | 2.47 | no | 120 | 3.44 | 6.58 | 12.05 | 18.09 | - | - | - | 46672 | 34364 |
| run14-c2-unthrottled-pc-50000 | unthrottled | pc | - | 143 | 2.47 | 2.25 | no | 120 | 2.57 | 148.59 | 156.94 | 201.7 | - | - | - | 46872 | 35006 |
| run15-c2-unthrottled-v0-10000 | unthrottled | v0 | 10000 | 143 | 2.25 | 2.05 | no | 120 | 119.98 | 164.55 | 199.11 | 223.76 | 38.67 | 176.3 | 0 | 46489 | 39324 |
| run16-c2-unthrottled-v1-10000 | unthrottled | v1 | 10000 | 143 | 2.05 | 2.5 | no | 120 | 0.43 | 0.77 | 0.94 | 6.84 | 39 | 121 | 0 | 56653 | 52374 |
| run17-c2-unthrottled-v0-50000 | unthrottled | v0 | 50000 | 143 | 2.5 | 2.27 | no | 120 | 672.87 | 942.09 | 973.75 | 979.8 | 8.17 | 852 | 0 | 46860 | 38961 |
| run18-c2-unthrottled-v1-50000 | unthrottled | v1 | 50000 | 143 | 2.27 | 2.31 | no | 120 | 0.46 | 1.05 | 6.79 | 8.45 | 8.17 | 558.4 | 0 | 55402 | 49687 |
| run19-c2-onethread-nc-50000 | onethread | nc | - | 143 | 2.31 | 2.27 | no | 120 | 2.31 | 4.76 | 8.77 | 76.73 | - | - | - | 46993 | 35517 |
| run20-c2-onethread-pc-50000 | onethread | pc | - | 143 | 2.27 | 2.63 | no | 120 | 2.72 | 198.76 | 246.69 | 246.7 | - | - | - | 46891 | 25356 |
| run21-c2-onethread-v0-10000 | onethread | v0 | 10000 | 143 | 2.63 | 2.39 | no | 120 | 1676.01 | 3070.22 | 3195.01 | 3272.39 | 2.5 | 1793.8 | 0 | 46218 | 36254 |
| run22-c2-onethread-v1-10000 | onethread | v1 | 10000 | 143 | 2.39 | 2.24 | no | 120 | 2.99 | 62.64 | 100.5 | 164.97 | 2.5 | 1994.4 | 0 | 55329 | 46481 |
| run23-c2-onethread-v0-50000 | onethread | v0 | 50000 | 143 | 2.24 | 3.14 | no | 120 | 3123.27 | 4601.52 | 4800.15 | 4903.31 | 0.5 | 6101.8 | 0 | 46572 | 36354 |
| run24-c2-onethread-v1-50000 | onethread | v1 | 50000 | 143 | 3.14 | 2.8 | no | 120 | 4.24 | 69.52 | 197.28 | 259.03 | 0.5 | 7401.3 | 0 | 55072 | 47305 |
| run25-c3-unthrottled-nc-50000 | unthrottled | nc | - | 143 | 2.8 | 2.81 | no | 120 | 2.27 | 4.78 | 8.24 | 28.02 | - | - | - | 46610 | 34298 |
| run26-c3-unthrottled-pc-50000 | unthrottled | pc | - | 143 | 2.81 | 2.68 | no | 120 | 2.36 | 157.16 | 200.57 | 208.19 | - | - | - | 47110 | 24610 |
| run27-c3-unthrottled-v0-10000 | unthrottled | v0 | 10000 | 143 | 2.68 | 2.42 | no | 120 | 122.66 | 164.46 | 198.63 | 210.93 | 38.67 | 165.7 | 0 | 46458 | 39373 |
| run28-c3-unthrottled-v1-10000 | unthrottled | v1 | 10000 | 143 | 2.42 | 2.36 | no | 120 | 0.43 | 0.67 | 1.19 | 6.79 | 39.17 | 115.1 | 0 | 55358 | 52245 |
| run29-c3-unthrottled-v0-50000 | unthrottled | v0 | 50000 | 143 | 2.36 | 2.86 | no | 120 | 663.84 | 941.88 | 979.66 | 982.7 | 8.17 | 851.8 | 0 | 46861 | 39106 |
| run30-c3-unthrottled-v1-50000 | unthrottled | v1 | 50000 | 143 | 2.86 | 2.74 | no | 120 | 0.47 | 0.71 | 1 | 6.81 | 8.17 | 493.9 | 0 | 55729 | 50249 |
| run31-c3-onethread-nc-50000 | onethread | nc | - | 143 | 2.74 | 2.4 | no | 120 | 2.28 | 4.91 | 16.98 | 59.63 | - | - | - | 46512 | 35304 |
| run32-c3-onethread-pc-50000 | onethread | pc | - | 143 | 2.4 | 2.11 | no | 120 | 2.52 | 185.75 | 223.27 | 225.58 | - | - | - | 46794 | 25423 |
| run33-c3-onethread-v0-10000 | onethread | v0 | 10000 | 143 | 2.11 | 1.86 | no | 120 | 1379.28 | 2387.63 | 2705.83 | 2782.39 | 3 | 2403.2 | 0 | 46356 | 36167 |
| run34-c3-onethread-v1-10000 | onethread | v1 | 10000 | 143 | 1.86 | 1.57 | no | 120 | 3.85 | 90.57 | 200.7 | 212.56 | 2 | 2281.5 | 0 | 54469 | 45664 |
| run35-c3-onethread-v0-50000 | onethread | v0 | 50000 | 143 | 1.57 | 2.39 | no | 120 | 3280.97 | 4978.62 | 5171.35 | 5193.71 | 0.5 | 6695 | 0 | 46562 | 36219 |
| run36-c3-onethread-v1-50000 | onethread | v1 | 50000 | 143 | 2.39 | 3.29 | no | 120 | 10.8 | 302.47 | 494.24 | 504.9 | 0.33 | 6690 | 0 | 55490 | 47450 |
| run37-c4-unthrottled-nc-50000 | unthrottled | nc | - | 143 | 3.29 | 3.23 | no | 120 | 2.49 | 4.44 | 10.94 | 31.5 | - | - | - | 46857 | 34485 |
| run38-c4-unthrottled-pc-50000 | unthrottled | pc | - | 143 | 3.23 | 2.96 | no | 120 | 2.37 | 151.79 | 199.57 | 200.47 | - | - | - | 47189 | 34949 |
| run39-c4-unthrottled-v0-10000 | unthrottled | v0 | 10000 | 143 | 2.96 | 3.45 | no | 120 | 129.34 | 176.01 | 194.83 | 202.07 | 36.33 | 176.7 | 0 | 46509 | 39355 |
| run40-c4-unthrottled-v1-10000 | unthrottled | v1 | 10000 | 143 | 3.45 | 3.6 | no | 120 | 0.45 | 0.72 | 1.35 | 6.97 | 36.83 | 115 | 0 | 55046 | 52232 |
| run41-c4-unthrottled-v0-50000 | unthrottled | v0 | 50000 | 143 | 3.6 | 4.1 | yes | 120 | 730.46 | 984.95 | 1008.56 | 1013.32 | 7.83 | 530.8 | 0 | 46704 | 39385 |
| run42-c4-unthrottled-v1-50000 | unthrottled | v1 | 50000 | 143 | 4.1 | 4.56 | yes | 120 | 0.47 | 0.72 | 0.99 | 6.86 | 7.67 | 536 | 0 | 55718 | 50235 |
| run43-c4-onethread-nc-50000 | onethread | nc | - | 143 | 4.56 | 4.31 | yes | 120 | 2.58 | 5.92 | 23.85 | 64.39 | - | - | - | 46774 | 36132 |
| run44-c4-onethread-pc-50000 | onethread | pc | - | 143 | 4.31 | 3.96 | yes | 120 | 2.7 | 186.44 | 230.95 | 231.95 | - | - | - | 46773 | 25305 |
| run45-c4-onethread-v0-10000 | onethread | v0 | 10000 | 143 | 3.96 | 3.66 | no | 120 | 1610.42 | 2498.02 | 2510.82 | 2511.27 | 2.67 | 2707.5 | 0 | 46357 | 36241 |
| run46-c4-onethread-v1-10000 | onethread | v1 | 10000 | 143 | 3.66 | 3.62 | no | 120 | 4.11 | 75.71 | 198.35 | 272.19 | 2 | 2205.9 | 0 | 55070 | 46560 |
| run47-c4-onethread-v0-50000 | onethread | v0 | 50000 | 143 | 3.62 | 3.41 | no | 120 | 3089.32 | 4510.14 | 4696.95 | 4808.92 | 0.67 | 6588.1 | 0 | 46734 | 36613 |
| run48-c4-onethread-v1-50000 | onethread | v1 | 50000 | 143 | 3.41 | 3.73 | no | 120 | 4.39 | 106.83 | 198.19 | 264.47 | 0.33 | 6899.2 | 0 | 55285 | 47507 |
| run49-c5-unthrottled-nc-50000 | unthrottled | nc | - | 143 | 3.73 | 4.13 | yes | 120 | 2.48 | 8.35 | 12.25 | 28.49 | - | - | - | 46825 | 34469 |
| run50-c5-unthrottled-pc-50000 | unthrottled | pc | - | 143 | 4.13 | 4.06 | yes | 120 | 2.5 | 153.51 | 195.87 | 198.64 | - | - | - | 47186 | 35188 |
| run51-c5-unthrottled-v0-10000 | unthrottled | v0 | 10000 | 143 | 4.06 | 3.89 | yes | 120 | 120.6 | 167 | 204.69 | 214.12 | 38.83 | 158.7 | 0 | 46530 | 39349 |
| run52-c5-unthrottled-v1-10000 | unthrottled | v1 | 10000 | 143 | 3.89 | 3.45 | no | 120 | 0.44 | 0.74 | 1.1 | 6.22 | 38 | 122.6 | 0 | 56757 | 52183 |
| run53-c5-unthrottled-v0-50000 | unthrottled | v0 | 50000 | 143 | 3.45 | 3.16 | no | 120 | 672.17 | 942.75 | 981.63 | 982.58 | 8.17 | 857.9 | 0 | 46874 | 39147 |
| run54-c5-unthrottled-v1-50000 | unthrottled | v1 | 50000 | 143 | 3.16 | 3.12 | no | 120 | 0.48 | 0.66 | 1.08 | 6.74 | 8.17 | 493.7 | 0 | 55867 | 51757 |
| run55-c5-onethread-nc-50000 | onethread | nc | - | 143 | 3.12 | 2.8 | no | 120 | 2.3 | 4.5 | 14.85 | 60.36 | - | - | - | 46922 | 35980 |
| run56-c5-onethread-pc-50000 | onethread | pc | - | 143 | 2.8 | 2.45 | no | 120 | 2.63 | 196.29 | 244.18 | 247.97 | - | - | - | 46928 | 25409 |
| run57-c5-onethread-v0-10000 | onethread | v0 | 10000 | 143 | 2.45 | 2.82 | no | 120 | 1794.28 | 2698.76 | 2903.31 | 2903.33 | 2.5 | 2702.5 | 0 | 47333 | 37634 |
| run58-c5-onethread-v1-10000 | onethread | v1 | 10000 | 143 | 2.82 | 3.95 | no | 120 | 2.63 | 77.1 | 205.84 | 290.11 | 2.33 | 2114.7 | 0 | 54874 | 46145 |
| run59-c5-onethread-v0-50000 | onethread | v0 | 50000 | 143 | 3.95 | 4.09 | yes | 120 | 3204.65 | 4968.33 | 5196.95 | 5263.06 | 0.5 | 6907.1 | 0 | 46461 | 35994 |
| run60-c5-onethread-v1-50000 | onethread | v1 | 50000 | 143 | 4.09 | 3.64 | yes | 120 | 10.6 | 67.63 | 196.4 | 261.14 | 0.33 | 5801.6 | 0 | 55363 | 46869 |


## Findings

1. V0 blocks the loop in proportion to the scan: unthrottled, `/health` p50 is 123 ms at 10k and 673 ms at 50k. The scans are serial, so one scan costs about 1/throughput = 26 ms at 10k (38.7 searches/s) and 122 ms at 50k (8.17 searches/s) of loop time; a health request waits about 4.7 and 5.5 scans. Why that is more than the 4 queued searches is not investigated. At the 1-thread bracket the same scans take about 0.37 s (10k, 2.67 /s) and 2 s (50k, 0.5 /s), and `/health` waits 1.7 s (10k) and 3.2 s (50k) at p50.
2. V1 keeps `/health` at sub-millisecond p95 unthrottled (0.66-1.05 ms over 10 runs). That is below the negative control (4.4-8.4 ms p95, p50 2.2-3.4 ms). My explanation, not verified: with nothing running the idle vCPU takes a few ms to wake, while with a Worker busy the CPUs are awake. The ratio below 1 is therefore not a speed-up of the server by the Worker, it is a property of the control, and the Worker passes by a wide margin either way (even against the 4.4 ms control the criterion is 2x = about 10 ms).
3. V1 at the 1-thread bracket: health p95 62.6-91.9 ms at 10k and 67.6-302.5 ms at 50k (median 77.1 and 69.5 ms; one run with 302 ms), p99 about 200 ms, max 213-290 ms, with p50 only 2.6-10.8 ms. The control has p95 4.9 ms. Hypothesis, not tested here: the container quota is 26 ms per 100 ms for ALL threads; the Worker burns it, and the kernel then throttles the main thread too until the next period, so a health request that arrives in the throttled part waits up to the rest of the 100 ms period (the p99 of about 200 ms is two periods). `r2-device-profile.md` already states this stall (up to 74 ms) as a cost of the 100 ms period. A different period or cpuset was not tried (no parameter sweeps).
4. Throughput: the Worker does not change searches/s (unthrottled 38-39 /s at 10k and 8.17 /s at 50k for both variants; 1-thread 2-2.7 /s at 10k and 0.33-0.5 /s at 50k): the Worker is a latency mitigation, not a throughput one, as expected with a single Worker.
5. PSS (server process): idle 46.5-46.9 MB for V0, 55.1-56.7 MB for V1 (+9 MB, the Worker and its connection). At the end of the window V0 was 36.2-39.3 MB and V1 46.4-52.2 MB; PSS went DOWN between the idle read and the end of the window in every run (also in `nc` and `pc`, 34-36 MB), so there is no measured PSS growth from the scans (the drop was not investigated). The scan streams rows with `iterate()`, so the 50k table (77 MB) is not held in memory.
6. Search errors: 0 in all 60 runs (a first smoke run, before `e6.ts` counted errors, had an `ECONNRESET` of a keep-alive socket during a 6 s stall in V0; the load client now counts and retries it).

## Deviations from the spec (S8, S7) and what they cost

1. Window 6 s instead of 20 s per run (120 health samples instead of 400), because 60 runs plus setup had to fit in the 30-minute hard limit. p99 and max come from 120 samples: coarse. Duration was not varied (no sweep).
2. Host-noise gate: S7 asks to wait up to 5 minutes for load1 below 2. The host load1 never was below 2 before the run started (4.58 and 6.05 when idle, before any container of this task), and the first attempt that waited 10 s per run (4 runs, left in `tools/spikes/r2-vector-eventloop/aborted/`, not used) never got below 4.3 and took 20 s per run, which would not fit the 30-minute limit. The final run used `E6_WAIT_MS=0` (no wait). load1 before and after is recorded for each run; 11 of 60 runs are flagged noisy (above 4) and the second summary excludes them; the conclusions are the same in both summaries. Part of the load1 is the container of the run itself (a 1-minute average that includes the previous runs), so the gate cannot separate host noise from the experiment's own load: not verified.
3. The 1-thread profile uses only the CPU flags of `PI4_FLAGS` and 512 MB of memory (no io throttle, no `--memory=2g`); the profile is not calibrated.
4. The dataset was built once in a container into a named volume and mounted read-only in every run, instead of inside each run's container; the file is the same for every run.
5. `nc` and `pc` ran once per cycle with the 50k database mounted (they do not read it for searching; the server opens it and does the warm-up scan).

## Not verified

- Real Raspberry hardware: CPU speed and the latency distribution of a slow core, thermal throttling, SD card I/O (the dataset was in the page cache after the first run; a cold 77 MB file from a throttled card was not read).
- More than one Worker, a Worker pool, or a scan that yields to the loop in slices (chunking on the main thread); a smaller quota period; more than 4 concurrent searches.
- Gateway code around the scan (Nest, the `serial()` queue of the adapter: in the real adapter `serial()` also serialises other queries behind a scan; this spike has no other queries).
- The effect of writes while a scan runs (WAL, `BEGIN IMMEDIATE`).
- Runs longer than 6 s: whether the 1-thread stalls of V1 grow over time.
- Why PSS drops during the window, and why the idle control has a higher p95 than V1 (hypotheses above are not tested).

## Parent review (2026-12-04)

- The medians of the table above were recomputed from the 60 raw `results/run*.txt` files (health `p95_ms` per run, median of 5 per cell) and match the table: for example unthrottled V0 10k 164.55 ms, V1 10k 0.74 ms, 1-thread V0 50k 4601.52 ms. All 60 files contain a health line.
- The 1-thread verdict is not a finding about the Worker. A CFS quota of 26 ms per 100 ms period stops every thread of the container once the budget is spent, for up to about 74 ms ([r2-device-profile](r2-device-profile.md) found the same figure). V1's p95 of 70 to 77 ms equals that stall, so it measures the profile and not the architecture. A real single core time-slices its threads in milliseconds and does not freeze for 74 ms. What survives the artifact is the ratio: with the same throttle V0 is 35 to 65 times worse than V1 (2,699 and 4,602 ms against 77 and 70 ms).
- The unthrottled result (V0 33x and 189x the idle control, V1 below it) is not affected by that artifact.
- Window of 6 s instead of 20 s: 120 health samples per run, enough for the p95, thin for the p99. The host was never quiet (load1 4.6 to 6 before any container): the noise gate of S7 could not be honoured on this machine; the summary without the 11 noisy runs gives the same conclusions.
- Independent reproduction (parent, one run per cell, 6 s windows, host load1 4.3 to 5.3): unthrottled negative control 7.4 ms, positive control 153.5 ms, V0 198 ms (10k) and 1040 ms (50k), V1 0.9 and 0.7 ms; 1-thread V0 3300 and 5474 ms, V1 197 and 207 ms. The orders of magnitude and the controls reproduce; the 1-thread V1 value is about 2.5 times the worker's median (70 to 77 ms), which agrees with the reading above that this profile is unstable and not a measure of the Worker.
