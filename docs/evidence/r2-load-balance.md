# E4: load balance over two instances and SQLite from two processes

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` S1-S3 (E4), S7 (quality controls), S9 (E4), T13. Spike: `tools/spikes/r2-load-balance/`. Nothing under `apps/`, `libs/` or `tools/spikes/r1-js-services/` changed. Raw outputs: `tools/spikes/r2-load-balance/results/run01..run10-*.txt`, `index.jsonl`, `report-all.md`, `report-excl-noisy.md`.

## Question and criterion (S3, E4, in its own words)

"E4 load balance: two gateway instances on one port through (a) node:http `reusePort`, (b) node:cluster, (c) a TCP proxy in the runtime; plus two processes writing one SQLite file (1000 inserts each) with and without WAL and busy_timeout 5000; PASS if a variant spreads 1000 requests within +-20% per instance with 0 errors; report the SQLite error count."

Read as: both instances between 400 and 600 of the 1000 requests and 0 errors. S9 adds variant (d) `Bun.serve({reusePort: true})` (S9 wording is behavior only: split, errors, SQLITE_BUSY, final row count, a read check).

## What was run

- `bun tools/spikes/r2-load-balance/drive.ts tools/spikes/r2-load-balance/results 1 1` (cycle 1, inspected, see "Check of the first container"), then `... drive.ts ... 2 5` (cycles 2-5), then `bun tools/spikes/r2-load-balance/report.ts tools/spikes/r2-load-balance/results`.
- `build.sh` compiles `tools/spikes/r1-js-services/runtime.ts` (unchanged) with the same command as r1's `build.sh`: `bun build --compile --target=bun-linux-arm64 ... --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace` (Bun 1.4.5, 109,300,728 bytes), and bundles `e4.ts` to `services/extension-host.js`. The r1 runtime only knows the roles `gateway|extension-host|migrate` and takes no other argument, so the E4 program is loaded through the `extension-host` role (`runtime --service extension-host`) and its mode comes from the environment (`E4_MODE`).
- One container per cycle and profile, strictly one at a time (10 containers): `docker run --rm --platform linux/arm64 <flags> -v <scratch>:/w:ro debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh <variants in rotated order>`. Flags: `unthrottled` = `--memory=512m --cpus=2`; `onethread` = `--memory=512m --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000` (the CPU flags of PI4_FLAGS with the S2 memory limit, no I/O throttle; the profile is not calibrated, see `r2-device-profile.md`). Container: kernel 7.0.14-linuxkit, aarch64, nproc 8, `cpu.max` `200000 100000` (unthrottled), `memory.max` 536870912.
- Every container runs all 8 variants once, in an order rotated by one position per cycle (cycle 1 `ctl a b0 b c d sql-del sql-wal`, cycle 2 starts at `a`, ... cycle 5 starts at `c`): variants are interleaved across runs; the two profiles alternate within each cycle.
- Part 1 client (`E4_MODE=client`, a runtime process in the same container): 1000 requests, concurrency 8, one new TCP connection per request (`Connection: close`) to `127.0.0.1:3000`; every response body is `{"id":<instance>,"pid":<pid>}`. After the load the client reads PSS from `/proc/<pid>/smaps_rollup` of every runtime process in the container (not itself).
- Variants: `ctl` one `node:http` instance (control); `a` two runtime processes each `http.createServer().listen({port: 3000, reusePort: true})`; `b0` `node:cluster` with 2 workers started through the runtime role as is; `b` `node:cluster` with 2 workers, runtime binary started with `BUN_BE_BUN=1` and the bundle path (see finding); `c` TCP proxy (`node:net`, written in the runtime role, round-robin per accepted connection) on 3000 to two `node:http` backends on 3101 and 3102; `d` two runtime processes each `Bun.serve({port: 3000, reusePort: true})`.
- Negative control per variant (`*-negctl`): after the balanced phase one of the two instances is killed with SIGKILL (for `b`/`b0` worker id 2; for `c` backend 2) and the same 1000 requests are sent.
- Part 2 (`sql-del`, `sql-wal`): `E4_MODE=sqlite-setup` creates `/tmp/<name>.db` in the container filesystem (not a volume), opens it like the gateway, optionally `PRAGMA journal_mode = WAL`, creates `t(id, proc, seq, payload)`. Two writer processes start at the same epoch millisecond (barrier 1.5 s ahead) and each run 1000 times `BEGIN IMMEDIATE; INSERT; COMMIT` (ROLLBACK on error). Then `sqlite-check` runs `PRAGMA integrity_check`, `count(*)`, per-process counts, and a read check (scan of all rows, count of distinct `(proc, seq)`).
- Gateway behavior copied (`apps/api-gateway/src/db/sqlite/sqlite.adapter.ts`): `new Database(file, { create, strict: true })` line 18; `PRAGMA busy_timeout = 5000` line 19; `PRAGMA foreign_keys = ON` line 20; writes in `BEGIN IMMEDIATE` (line 110), then `COMMIT` (line 113) or `ROLLBACK` (line 116) on error (`transaction`, lines 97-119). The gateway serializes its own writes in one process (`serial`, lines 23-27); two writer processes are the cross-process case this experiment adds. The gateway does not set `journal_mode`: variant `sql-del` is what it does today (the default is `delete`, confirmed by the `SETUP` line `journal_mode: delete`), `sql-wal` is the change under test.

## Controls and host gate (S7)

- Control (current behavior, same script and session): `ctl` single instance: 1000 of 1000 to it, 0 errors in all 10 containers.
- Negative control (condition removed, one of two instances alive): `a`, `b`, `d` send 1000 of 1000 to the survivor and fail the criterion in all 10 containers, as they must; `c` keeps 500 successes on the survivor and 500 errors (the proxy does not fail over). The metric sees imbalance, so the PASS rows below are not an artifact of the client. The experiment is valid.
- Host gate: the host is macOS, `uptime` load1 read before and after every container. The driver waits for load1 below 2 up to 15 s (the spec says 5 minutes; deviation, below) and then runs. Runs with load1 above 4 would be noisy and excluded: there were none, load1 stayed between 1.07 and 2.58, so the second summary (excluding noisy runs) is identical to the first (`diff` of the two reports: no difference).

| run | profile | load1 before | load1 after | waited ms | noisy | container wall s |
|---|---|---|---|---|---|---|
| run01-c1-unthrottled | unthrottled | 2.06 | 1.91 | 16016 | false | 16.1 |
| run02-c1-onethread | onethread | 1.91 | 1.4 | 0 | false | 42 |
| run03-c2-unthrottled | unthrottled | 1.36 | 1.19 | 0 | false | 16.2 |
| run04-c2-onethread | onethread | 1.19 | 1.07 | 0 | false | 43.4 |
| run05-c3-unthrottled | unthrottled | 1.07 | 1.68 | 0 | false | 16.7 |
| run06-c3-onethread | onethread | 1.68 | 1.44 | 0 | false | 43.7 |
| run07-c4-unthrottled | unthrottled | 1.44 | 1.62 | 0 | false | 16.6 |
| run08-c4-onethread | onethread | 1.62 | 2.49 | 0 | false | 44.3 |
| run09-c5-unthrottled | unthrottled | 2.58 | 2.33 | 16017 | false | 15.9 |
| run10-c5-onethread | onethread | 2.36 | 1.39 | 16014 | false | 45.7 |

Container wall seconds are shown only to document run length; no timing comparison between variants is drawn from them. Only the SQLite total wall time is compared, relatively and within the same container.

## Check of the first container (S7)

`results/run01-c1-unthrottled.txt` was read in full (118 lines) before cycles 2-5 ran: 11 `RESULT` lines (1 control + 5 variants x 2), 2 `WRITER`, 2 `SETUP`, 2 `CHECK`, all with numbers. The driver also stops if the first container prints no `RESULT`. Raw outputs were not filtered or tailed before the numbers were confirmed. Four earlier development containers (to debug `measure.sh`, not part of any table) produced two findings: the cluster workers exiting with the runtime usage text (b0) and that `setupPrimary({exec, args})` did not fix it (removed, not included).

## Findings by variant

- (a) `node:http` `listen({port, reusePort: true})` in two processes: the first process listens (`listening a1 pid=... port=3000 reusePort=true`); the second prints exactly `error a2 EADDRINUSE: Failed to start server. Is port 3000 in use?` (an `error` event on the server, `code` EADDRINUSE) and exits (alive=no). So under Bun 1.4.5 `reusePort` is not honored by `node:http` (consistent with oven-sh/bun#43690, not checked against the issue text beyond this behavior). All 1000 requests go to instance 1. Same in 10 of 10 containers.
- (b0) `node:cluster` through the runtime role: both workers print `usage: runtime [--service gateway|extension-host|migrate]` and exit with code 2 (`worker id=N exit code=2`); the primary never gets `listening`; 1000 of 1000 requests fail with `ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000`. Cause (inferred from the output, not traced in Bun's source): `cluster.fork()` re-executes the compiled binary with an argv that the r1 `runtime.ts` rejects (it accepts only none or `--service <id>`). 10 of 10.
- (b) `node:cluster`, 2 workers, started as `BUN_BE_BUN=1 runtime /w/services/extension-host.js` (the compiled binary acts as the `bun` CLI, so `fork()` of `process.execPath` plus the script works): workers listen on the same port without `reusePort` (`reusePort=false` in the log), kernel/Bun distributes the connections. Split 480-520 per worker.
- (c) TCP proxy in the runtime role: exactly 500 / 500 in 10 of 10 (round-robin per connection); 0 errors. With one backend dead: 500 successes and 500 errors (`bad reply: ""` and `ECONNRESET`), no failover.
- (d) `Bun.serve({reusePort: true})` in two processes: both listen; split 468-532 per instance; 0 errors.

## Verdict per variant against S3 E4

"PASS if a variant spreads 1000 requests within +-20% per instance with 0 errors":

| variant | verdict | evidence (both profiles, 5 containers each) |
|---|---|---|
| (a) node:http `reusePort` | NO | 1000 / 0 in 10 of 10; second process fails with `EADDRINUSE: Failed to start server. Is port 3000 in use?` |
| (b) node:cluster | NO as the runtime launches roles today (b0); YES with `BUN_BE_BUN=1` (b) | b0: 1000 `ECONNREFUSED`, workers exit 2 with the runtime usage text, 10 of 10. b: busiest worker 505 / 510 / 520 (unthrottled) and 500 / 507 / 512 (onethread), 0 errors, 10 of 10 pass |
| (c) TCP proxy in the runtime | YES | 500 / 500 in 10 of 10, 0 errors; costs a third process (see PSS) and no failover when a backend dies |
| (d) `Bun.serve` reusePort (extra, S9) | YES | busiest instance 500 / 512 / 514 (unthrottled), 502 / 512 / 532 (onethread): at most 6.4% from 500; 0 errors |

SQLite (S3: "report the SQLite error count"): 0 `SQLITE_BUSY` (and 0 other errors) per process in 20 of 20 runs (both variants, both profiles), every writer inserted 1000 rows, final row count 2000 (distinct `(proc, seq)` 2000, per-process 1000 with seq 1..1000), `PRAGMA integrity_check` = `ok`, journal mode as intended (`delete` / `wal`). busy_timeout 5000 absorbed all lock waits at this load; whether `SQLITE_BUSY` appears without the timeout was not run. No criterion applies to SQLite besides reporting the count.

## Memory (PSS per process, kB, from the tables below)

Medians over 5 containers, unthrottled / onethread. Processes that run at the same time share pages of the 109 MB binary, so PSS per process drops when two instances run (compare the totals and the single-instance rows, not one process against another):

| variant | per process | total |
|---|---|---|
| control, one `node:http` instance | 38.8 MB / 31.2 MB (ctl) | 38.8 / 31.2 MB |
| (a) | only one instance alive, same as control | 38.7 / 31.5 MB (not a balanced pair) |
| (b) cluster | primary 7.7 MB, workers about 24.5 MB each / primary 8.4, workers about 21 | 57.0 / 50.3 MB |
| (c) proxy | proxy 33.4 MB, backends about 23.5 MB each / proxy 23.9, backends about 20 | 80.3 / 63.7 MB |
| (d) `Bun.serve` x2 | about 13.5 MB each | 27.0 / 26.9 MB |

Single-instance values after the other instance was killed (negative control rows): `Bun.serve` 13.4 MB alone against `node:http` 38.8 MB alone (control, unthrottled). So `Bun.serve` is about 25 MB lighter than `node:http` in a bare runtime process in these runs; this says nothing about the Nest gateway, which was not used here (not verified).

## Part 2 summary

Total wall time is relative only (comparison inside the same container run, never "the time on a Raspberry Pi"): the window from the common start instant to the last writer's end.

- unthrottled: journal_mode delete 1796 / 2380 / 2775 ms (min / median / max, n=5); WAL 650 / 685 / 993 ms; median ratio WAL / delete 0.29.
- onethread: delete 1727 / 2243 / 2511 ms; WAL 651 / 812 / 1046 ms; median ratio 0.36.
- In delete mode one of the two writers finished in about half the time of the other in 10 of 10 runs (e.g. 898 ms vs 1833 ms, run01): the lock was handed to one process for long stretches. The slower writer took 1.8 to 2.2 times the faster one in delete mode (all 10 runs) and 1.15 to 1.54 times in WAL mode (e.g. 991 / 840 ms). Not investigated further (not verified why).

## Full tables (every run)


### Profile unthrottled (5 runs)

#### Part 1: split of 1000 requests (concurrency 8, new connection per request)

| variant | phase | run | split | errors | PSS kB per process | PSS total kB | within +-20% and 0 errors |
|---|---|---|---|---|---|---|---|
| ctl | ctl-single | run01 | ctl1:1000 | 0 | http:ctl1=38754 | 38754 | n/a |
| ctl | ctl-single | run03 | ctl1:1000 | 0 | http:ctl1=38784 | 38784 | n/a |
| ctl | ctl-single | run05 | ctl1:1000 | 0 | http:ctl1=39090 | 39090 | n/a |
| ctl | ctl-single | run07 | ctl1:1000 | 0 | http:ctl1=38766 | 38766 | n/a |
| ctl | ctl-single | run09 | ctl1:1000 | 0 | http:ctl1=38786 | 38786 | n/a |
| a | a-balanced | run01 | a1:1000 a2:0 | 0 | http:a1=38692 | 38692 | NO |
| a | a-balanced | run03 | a1:1000 a2:0 | 0 | http:a1=38524 | 38524 | NO |
| a | a-balanced | run05 | a1:1000 a2:0 | 0 | http:a1=38832 | 38832 | NO |
| a | a-balanced | run07 | a1:1000 a2:0 | 0 | http:a1=38542 | 38542 | NO |
| a | a-balanced | run09 | a1:1000 a2:0 | 0 | http:a1=38720 | 38720 | NO |
| a | a-negctl | run01 | a1:1000 a2:0 | 0 | http:a1=38181 | 38181 | NO |
| a | a-negctl | run03 | a1:1000 a2:0 | 0 | http:a1=36994 | 36994 | NO |
| a | a-negctl | run05 | a1:1000 a2:0 | 0 | http:a1=36508 | 36508 | NO |
| a | a-negctl | run07 | a1:1000 a2:0 | 0 | http:a1=37498 | 37498 | NO |
| a | a-negctl | run09 | a1:1000 a2:0 | 0 | http:a1=37602 | 37602 | NO |
| b0 | b0-balanced | run01 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run03 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run05 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run07 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run09 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run01 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run03 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run05 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run07 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run09 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b | b-balanced | run01 | w1:509 w2:491 | 0 | cluster=7711, cluster=24828, cluster=24452 | 56991 | yes |
| b | b-balanced | run03 | w1:486 w2:514 | 0 | cluster=7677, cluster=24454, cluster=24608 | 56739 | yes |
| b | b-balanced | run05 | w1:495 w2:505 | 0 | cluster=7700, cluster=24643, cluster=26039 | 58382 | yes |
| b | b-balanced | run07 | w1:490 w2:510 | 0 | cluster=7676, cluster=24499, cluster=24458 | 56633 | yes |
| b | b-balanced | run09 | w1:520 w2:480 | 0 | cluster=7691, cluster=26154, cluster=24448 | 58293 | yes |
| b | b-negctl | run01 | w1:1000 w2:0 | 0 | cluster=7857, cluster=35797 | 43654 | NO |
| b | b-negctl | run03 | w1:1000 w2:0 | 0 | cluster=7823, cluster=35837 | 43660 | NO |
| b | b-negctl | run05 | w1:1000 w2:0 | 0 | cluster=7846, cluster=35586 | 43432 | NO |
| b | b-negctl | run07 | w1:1000 w2:0 | 0 | cluster=7814, cluster=35482 | 43296 | NO |
| b | b-negctl | run09 | w1:1000 w2:0 | 0 | cluster=7837, cluster=35493 | 43330 | NO |
| c | c-balanced | run01 | c-b1:500 c-b2:500 | 0 | http:c-b1=23606, http:c-b2=23576, proxy:proxy=31953 | 79135 | yes |
| c | c-balanced | run03 | c-b1:500 c-b2:500 | 0 | http:c-b1=23653, http:c-b2=23573, proxy:proxy=32516 | 79742 | yes |
| c | c-balanced | run05 | c-b1:500 c-b2:500 | 0 | http:c-b1=23391, http:c-b2=23487, proxy:proxy=34212 | 81090 | yes |
| c | c-balanced | run07 | c-b1:500 c-b2:500 | 0 | http:c-b1=23479, http:c-b2=23697, proxy:proxy=33620 | 80796 | yes |
| c | c-balanced | run09 | c-b1:500 c-b2:500 | 0 | http:c-b1=23406, http:c-b2=23532, proxy:proxy=33404 | 80342 | yes |
| c | c-negctl | run01 | c-b1:500 c-b2:0 | 301x bad reply: ""; 199x ECONNRESET: read ECONNRESET | http:c-b1=27413, proxy:proxy=35437 | 62850 | NO |
| c | c-negctl | run03 | c-b1:500 c-b2:0 | 269x bad reply: ""; 231x ECONNRESET: read ECONNRESET | http:c-b1=27860, proxy:proxy=37293 | 65153 | NO |
| c | c-negctl | run05 | c-b1:500 c-b2:0 | 250x bad reply: ""; 250x ECONNRESET: read ECONNRESET | http:c-b1=27809, proxy:proxy=37739 | 65548 | NO |
| c | c-negctl | run07 | c-b1:500 c-b2:0 | 284x bad reply: ""; 216x ECONNRESET: read ECONNRESET | http:c-b1=27257, proxy:proxy=38007 | 65264 | NO |
| c | c-negctl | run09 | c-b1:500 c-b2:0 | 258x bad reply: ""; 242x ECONNRESET: read ECONNRESET | http:c-b1=28071, proxy:proxy=36499 | 64570 | NO |
| d | d-balanced | run01 | d1:512 d2:488 | 0 | bun:d1=13484, bun:d2=13522 | 27006 | yes |
| d | d-balanced | run03 | d1:486 d2:514 | 0 | bun:d1=13487, bun:d2=13523 | 27010 | yes |
| d | d-balanced | run05 | d1:488 d2:512 | 0 | bun:d1=13483, bun:d2=13507 | 26990 | yes |
| d | d-balanced | run07 | d1:513 d2:487 | 0 | bun:d1=13493, bun:d2=13471 | 26964 | yes |
| d | d-balanced | run09 | d1:500 d2:500 | 0 | bun:d1=13492, bun:d2=13479 | 26971 | yes |
| d | d-negctl | run01 | d1:1000 d2:0 | 0 | bun:d1=13420 | 13420 | NO |
| d | d-negctl | run03 | d1:1000 d2:0 | 0 | bun:d1=13638 | 13638 | NO |
| d | d-negctl | run05 | d1:1000 d2:0 | 0 | bun:d1=13430 | 13430 | NO |
| d | d-negctl | run07 | d1:1000 d2:0 | 0 | bun:d1=13644 | 13644 | NO |
| d | d-negctl | run09 | d1:1000 d2:0 | 0 | bun:d1=13426 | 13426 | NO |

Summary (balanced phases): min / median / max of the busiest instance count, errors, PSS total kB

| variant | runs | busiest instance (of 1000) | errors | PSS total kB | runs passing S3 E4 |
|---|---|---|---|---|---|
| control (1 instance) | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 38754 / 38784 / 39090 | n/a (control) |
| (a) node:http reusePort x2 | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 38524 / 38692 / 38832 | 0/5 |
| (b0) node:cluster via runtime role | 5 | 0 / 0 / 0 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 0/5 |
| (b) node:cluster, BUN_BE_BUN=1 | 5 | 505 / 510 / 520 | 0 / 0 / 0 | 56633 / 56991 / 58382 | 5/5 |
| (c) TCP proxy + 2 backends | 5 | 500 / 500 / 500 | 0 / 0 / 0 | 79135 / 80342 / 81090 | 5/5 |
| (d) Bun.serve reusePort x2 | 5 | 500 / 512 / 514 | 0 / 0 / 0 | 26964 / 26990 / 27010 | 5/5 |

#### Part 2: two processes, 1000 inserts each, BEGIN IMMEDIATE, busy_timeout 5000

| variant | run | SQLITE_BUSY / errors w1 | errors w2 | rows ok w1 / w2 | final count | distinct (proc,seq) | integrity | total wall ms | writer wall ms w1 / w2 |
|---|---|---|---|---|---|---|---|---|---|
| sql-del (delete) | run01 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1833 | 898 / 1833 |
| sql-del (delete) | run03 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2380 | 2379 / 1198 |
| sql-del (delete) | run05 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2775 | 1523 / 2775 |
| sql-del (delete) | run07 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2385 | 2385 / 1167 |
| sql-del (delete) | run09 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1796 | 877 / 1796 |
| sql-wal (wal) | run01 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 993 | 991 / 840 |
| sql-wal (wal) | run03 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 651 | 489 / 650 |
| sql-wal (wal) | run05 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 685 | 516 / 685 |
| sql-wal (wal) | run07 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 701 | 701 / 456 |
| sql-wal (wal) | run09 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 650 | 650 / 494 |

Summary: total wall ms min / median / max, ratio to journal_mode delete (median)

- sql-del: 1796 / 2380 / 2775 (n=5), ratio 1.00
- sql-wal: 650 / 685 / 993 (n=5), ratio 0.29

### Profile onethread (5 runs)

#### Part 1: split of 1000 requests (concurrency 8, new connection per request)

| variant | phase | run | split | errors | PSS kB per process | PSS total kB | within +-20% and 0 errors |
|---|---|---|---|---|---|---|---|
| ctl | ctl-single | run02 | ctl1:1000 | 0 | http:ctl1=31790 | 31790 | n/a |
| ctl | ctl-single | run04 | ctl1:1000 | 0 | http:ctl1=31200 | 31200 | n/a |
| ctl | ctl-single | run06 | ctl1:1000 | 0 | http:ctl1=29366 | 29366 | n/a |
| ctl | ctl-single | run08 | ctl1:1000 | 0 | http:ctl1=31708 | 31708 | n/a |
| ctl | ctl-single | run10 | ctl1:1000 | 0 | http:ctl1=31134 | 31134 | n/a |
| a | a-balanced | run02 | a1:1000 a2:0 | 0 | http:a1=31542 | 31542 | NO |
| a | a-balanced | run04 | a1:1000 a2:0 | 0 | http:a1=32940 | 32940 | NO |
| a | a-balanced | run06 | a1:1000 a2:0 | 0 | http:a1=32216 | 32216 | NO |
| a | a-balanced | run08 | a1:1000 a2:0 | 0 | http:a1=31036 | 31036 | NO |
| a | a-balanced | run10 | a1:1000 a2:0 | 0 | http:a1=30235 | 30235 | NO |
| a | a-negctl | run02 | a1:1000 a2:0 | 0 | http:a1=32140 | 32140 | NO |
| a | a-negctl | run04 | a1:1000 a2:0 | 0 | http:a1=33114 | 33114 | NO |
| a | a-negctl | run06 | a1:1000 a2:0 | 0 | http:a1=33704 | 33704 | NO |
| a | a-negctl | run08 | a1:1000 a2:0 | 0 | http:a1=31916 | 31916 | NO |
| a | a-negctl | run10 | a1:1000 a2:0 | 0 | http:a1=32029 | 32029 | NO |
| b0 | b0-balanced | run02 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run04 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run06 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run08 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-balanced | run10 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run02 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run04 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run06 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run08 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b0 | b0-negctl | run10 | w1:0 w2:0 | 1000x ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000 |  | 0 | NO |
| b | b-balanced | run02 | w1:512 w2:488 | 0 | cluster=8292, cluster=21086, cluster=20917 | 50295 | yes |
| b | b-balanced | run04 | w1:500 w2:500 | 0 | cluster=8378, cluster=21304, cluster=21071 | 50753 | yes |
| b | b-balanced | run06 | w1:509 w2:491 | 0 | cluster=8442, cluster=20949, cluster=20933 | 50324 | yes |
| b | b-balanced | run08 | w1:494 w2:506 | 0 | cluster=8429, cluster=20945, cluster=20959 | 50333 | yes |
| b | b-balanced | run10 | w1:507 w2:493 | 0 | cluster=8507, cluster=21295, cluster=21279 | 51081 | yes |
| b | b-negctl | run02 | w1:1000 w2:0 | 0 | cluster=8820, cluster=28420 | 37240 | NO |
| b | b-negctl | run04 | w1:1000 w2:0 | 0 | cluster=8675, cluster=29625 | 38300 | NO |
| b | b-negctl | run06 | w1:1000 w2:0 | 0 | cluster=8642, cluster=28771 | 37413 | NO |
| b | b-negctl | run08 | w1:1000 w2:0 | 0 | cluster=8774, cluster=28922 | 37696 | NO |
| b | b-negctl | run10 | w1:1000 w2:0 | 0 | cluster=8675, cluster=27777 | 36452 | NO |
| c | c-balanced | run02 | c-b1:500 c-b2:500 | 0 | http:c-b1=20108, http:c-b2=19894, proxy:proxy=25350 | 65352 | yes |
| c | c-balanced | run04 | c-b1:500 c-b2:500 | 0 | http:c-b1=19645, http:c-b2=20174, proxy:proxy=23868 | 63687 | yes |
| c | c-balanced | run06 | c-b1:500 c-b2:500 | 0 | http:c-b1=20049, http:c-b2=19657, proxy:proxy=24938 | 64644 | yes |
| c | c-balanced | run08 | c-b1:500 c-b2:500 | 0 | http:c-b1=19903, http:c-b2=19942, proxy:proxy=23560 | 63405 | yes |
| c | c-balanced | run10 | c-b1:500 c-b2:500 | 0 | http:c-b1=19523, http:c-b2=19819, proxy:proxy=23836 | 63178 | yes |
| c | c-negctl | run02 | c-b1:500 c-b2:0 | 140x ECONNRESET: read ECONNRESET; 360x bad reply: "" | http:c-b1=21369, proxy:proxy=29558 | 50927 | NO |
| c | c-negctl | run04 | c-b1:500 c-b2:0 | 132x ECONNRESET: read ECONNRESET; 368x bad reply: "" | http:c-b1=22037, proxy:proxy=28845 | 50882 | NO |
| c | c-negctl | run06 | c-b1:500 c-b2:0 | 166x ECONNRESET: read ECONNRESET; 334x bad reply: "" | http:c-b1=22842, proxy:proxy=27568 | 50410 | NO |
| c | c-negctl | run08 | c-b1:500 c-b2:0 | 157x ECONNRESET: read ECONNRESET; 343x bad reply: "" | http:c-b1=22067, proxy:proxy=27800 | 49867 | NO |
| c | c-negctl | run10 | c-b1:500 c-b2:0 | 156x ECONNRESET: read ECONNRESET; 344x bad reply: "" | http:c-b1=20341, proxy:proxy=24882 | 45223 | NO |
| d | d-balanced | run02 | d1:502 d2:498 | 0 | bun:d1=13379, bun:d2=13367 | 26746 | yes |
| d | d-balanced | run04 | d1:488 d2:512 | 0 | bun:d1=13496, bun:d2=13516 | 27012 | yes |
| d | d-balanced | run06 | d1:512 d2:488 | 0 | bun:d1=13411, bun:d2=13539 | 26950 | yes |
| d | d-balanced | run08 | d1:532 d2:468 | 0 | bun:d1=13492, bun:d2=13290 | 26782 | yes |
| d | d-balanced | run10 | d1:475 d2:525 | 0 | bun:d1=13409, bun:d2=13465 | 26874 | yes |
| d | d-negctl | run02 | d1:1000 d2:0 | 0 | bun:d1=13610 | 13610 | NO |
| d | d-negctl | run04 | d1:1000 d2:0 | 0 | bun:d1=13582 | 13582 | NO |
| d | d-negctl | run06 | d1:1000 d2:0 | 0 | bun:d1=13406 | 13406 | NO |
| d | d-negctl | run08 | d1:1000 d2:0 | 0 | bun:d1=12898 | 12898 | NO |
| d | d-negctl | run10 | d1:1000 d2:0 | 0 | bun:d1=12999 | 12999 | NO |

Summary (balanced phases): min / median / max of the busiest instance count, errors, PSS total kB

| variant | runs | busiest instance (of 1000) | errors | PSS total kB | runs passing S3 E4 |
|---|---|---|---|---|---|
| control (1 instance) | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 29366 / 31200 / 31790 | n/a (control) |
| (a) node:http reusePort x2 | 5 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 30235 / 31542 / 32940 | 0/5 |
| (b0) node:cluster via runtime role | 5 | 0 / 0 / 0 | 1000 / 1000 / 1000 | 0 / 0 / 0 | 0/5 |
| (b) node:cluster, BUN_BE_BUN=1 | 5 | 500 / 507 / 512 | 0 / 0 / 0 | 50295 / 50333 / 51081 | 5/5 |
| (c) TCP proxy + 2 backends | 5 | 500 / 500 / 500 | 0 / 0 / 0 | 63178 / 63687 / 65352 | 5/5 |
| (d) Bun.serve reusePort x2 | 5 | 502 / 512 / 532 | 0 / 0 / 0 | 26746 / 26874 / 27012 | 5/5 |

#### Part 2: two processes, 1000 inserts each, BEGIN IMMEDIATE, busy_timeout 5000

| variant | run | SQLITE_BUSY / errors w1 | errors w2 | rows ok w1 / w2 | final count | distinct (proc,seq) | integrity | total wall ms | writer wall ms w1 / w2 |
|---|---|---|---|---|---|---|---|---|---|
| sql-del (delete) | run02 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2243 | 1035 / 2243 |
| sql-del (delete) | run04 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2447 | 2447 / 1181 |
| sql-del (delete) | run06 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 2511 | 2511 / 1224 |
| sql-del (delete) | run08 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1727 | 1726 / 881 |
| sql-del (delete) | run10 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1827 | 1825 / 824 |
| sql-wal (wal) | run02 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 702 | 481 / 702 |
| sql-wal (wal) | run04 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 651 | 651 / 520 |
| sql-wal (wal) | run06 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 1046 | 1046 / 910 |
| sql-wal (wal) | run08 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 812 | 544 / 812 |
| sql-wal (wal) | run10 | 0 | 0 | 1000 / 1000 | 2000 | 2000 | ok | 874 | 727 / 874 |

Summary: total wall ms min / median / max, ratio to journal_mode delete (median)

- sql-del: 1727 / 2243 / 2511 (n=5), ratio 1.00
- sql-wal: 651 / 812 / 1046 (n=5), ratio 0.36

The second summary (excluding noisy runs) is identical because no run was noisy: `results/report-excl-noisy.md`.

## Deviations from the spec

1. Load gate waits at most 15 s for load1 below 2, not 5 minutes (30-minute hard limit). Three containers started after the wait with load1 2.06, 2.58, 2.36 (above 2, below 4; not noisy).
2. One container runs all 8 variants once, not one container per variant run, so load1 before and after is per container, not per variant. The variants inside a container are rotated (interleaved across runs), not interleaved inside it.
3. The runtime is compiled from r1's `runtime.ts` with r1's exact flags by this spike's `build.sh`, not by running r1's `build.sh` (that one also bundles the Nest gateway). The E4 program runs as the `extension-host` role because the runtime accepts no other role.
4. Variant (b) is reported twice: `b0` through the runtime role (fails) and `b` with `BUN_BE_BUN=1` (works). The `BUN_BE_BUN=1` launch is not how the r1 runtime starts a service.
5. The instances are minimal servers (`node:http`, `Bun.serve`, `node:net`), not the Nest gateway: "two gateway instances" is not reproduced (not verified with the gateway).
6. The client opens a new connection per request. With keep-alive connections, every balancer here (reusePort, cluster, proxy) balances connections, not requests; the split with 8 persistent connections was not run.
7. The onethread profile uses only the CPU quota of PI4_FLAGS plus `--memory=512m`; no I/O throttle and no `--memory-swap`; the profile is not calibrated (r2-device-profile.md).
8. The SQLite file lives in the container writable layer (`/tmp`), not in a named volume; no volume was created.
9. Part 2 uses 5 containers per profile (5 runs per variant, as S7), Part 1 also 5 (S7 asks 3 for behavior).
10. Four development containers (to fix `measure.sh`) ran before the recorded ones; their numbers are not used.
11. A first cleanup command with `rm -rf` was blocked by the harness and did not run; the scratch (see "Cleanup") was removed with `rm -f` on the three known files and `rmdir`.

## Not verified

- The Nest gateway behind any of these (PSS, per-request cost, startup), TLS, keep-alive clients, WebSockets, request bodies, a second process hitting the same port from a different host.
- `SQLITE_BUSY` without busy_timeout, longer transactions, more than two writers, a bun:sqlite `Database` shared by several gateway instances with its own `serial` queue (the gateway serializes in-process; two gateway processes were simulated by two bare writers), WAL on a real SD card or an NFS/virtiofs path (the file was on the container layer).
- Why `reusePort` is ignored (read of Bun's source) and whether other Bun versions honor it; only 1.4.5 was run.
- Why `cluster.fork()` fails through the runtime role (inferred from the output).
- Real Raspberry Pi hardware, thermal throttling, SD latency; CPU quota throttling gives throughput, not the latency of a slow core.
- Failover of the proxy (it has none; a health-checking proxy was not written) and what the LAN clients (browsers, the companion apps) see when an instance dies.

## Cleanup and disk

- No containers left (`--rm`); `docker ps -a` empty. The debian image was pulled by this run and removed with `docker rmi` (digest above); `docker images` lists only `pgvector/pgvector`, which pre-existed. No volumes were created (the 15 listed by `docker volume ls` pre-existed). Docker was left running.
- Scratch: two build dirs under `$TMPDIR/.../r2-e4.*` (109 MB each, the files removed with `rm -f`; empty directories removed with `rmdir`). Results in `tools/spikes/r2-load-balance/results/` are 116 KB.
- `df -h /` before (cycle 1 start): `460Gi 13Gi used, 30Gi avail, 30%, 487k iused, 320M ifree`. After: `460Gi 13Gi used, 30Gi avail, 30%, 487k iused, 315M ifree`.

## Parent review (2026-12-04)

- One full cycle (two containers, unthrottled and 1-thread) was re-run by the parent with `bun drive.ts <dir> 1 1`: both exit 0 and the results reproduce the worker's. (a) sends 1000 of 1000 to the first instance (the second fails with `EADDRINUSE`, while the first logs `reusePort=true`, the symptom of oven-sh/bun#43690); (b0) gets 1000 `ECONNREFUSED` (the runtime accepts only its three roles); (b) splits 498/502 and 499/501; (c) 500/500, and with one backend dead 500 successes and 500 errors; (d) 499/501 and 483/517; SQLite delete and WAL: 2000 rows, `integrity_check` ok, no error. Wall times in the 1-thread container are not comparable between variants (the quota stalls every thread).
- What the distribution figures do not say: the client opens a new connection for every request, and with `SO_REUSEPORT` or `node:cluster` the balancing is per connection, not per request. A client that keeps its connection alive (a browser, a companion app) stays on one instance. Not measured: keep-alive clients, and the Nest gateway, which listens through `node:http`: only (b) and (c) apply to it unchanged, (d) would need the gateway on `Bun.serve`, and Nest has no official adapter for it.
- The SQLite result covers 2 processes inserting 1000 small rows each: a light load. Behavior with long transactions, reads during writes and more than 2 writers: not verified.
