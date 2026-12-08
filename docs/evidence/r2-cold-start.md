# E7: cold start (exec to first `/api/health` 200)

Date: 2026-12-05. Spec: `odd/tasks/r2-experiments.md` S3 (E7), S7, S13 (T16). Spike: `tools/spikes/r2-cold-start/` (`build.sh`, `measure.sh`, `run.sh`, `report.sh`; the build recipes are copied from `r1-js-services`, `r2-bytecode` V3 and `r2-nest-supervisor-only` v3, nothing under those dirs, `apps/` or `libs/` was edited). Raw output: `tools/spikes/r2-cold-start/results/` (`runs.txt` one line per run, `raw-<profile>-<variant>-<run>.txt` per container with its log, `report.txt`, `sizes.txt`, `df.txt`, `build.log`, `run-stdout.txt`).

## Question and criterion (S3 E7, S13, same words)

E7 cold start: time from exec to the first /api/health 200 at --cpus=1 and --cpus=0.5 (5 runs each) for the single compiled binary, runtime plus JS bundles, and the bytecode variants; plus the on-disk size of each. S13 adds: the Nest supervisor-only runtime (d), the unthrottled `--cpus=2` and the one-thread PI4 quota profile as a bracket, exec to gateway ready for (b)-(d), S7 controls. There is no pass threshold in S3 for E7: the result is the measurement.

## Variants

- (a) control: single compiled binary, `bun build --compile --target=bun-linux-arm64 apps/api-gateway/src/main.ts` with the flags of `apps/api-gateway/compile.sh` (`--bytecode --format=esm --minify-syntax --minify-whitespace`, ADR-001 externals), but WITHOUT `--asset` (no Angular build exists in the scratch; the web assets are not part of the health path; this makes (a) a little smaller than the real binary). Supervisor, gateway and extension host are the same binary.
- (b) r1: runtime binary (109.3 MB) plus `services/*.js` bundles.
- (c) r2-bytecode V3: runtime `--bytecode` and gateway cjs `--bytecode` (gateway.js + gateway.js.jsc).
- (d) r2-nest-supervisor-only v3: runtime without Nest, Nest supervisor loaded from `services/supervisor.js`.

## Method

Container `docker run --rm --platform linux/arm64 --memory=512m <cpu flags> -v <scratch>:/w debian@sha256:e67eeead...ce0e bash /w/measure.sh <variant> <run>`; one container per run, strictly one at a time, interleaved a b c d a b c d ... per profile, 5 runs per variant and profile (80 containers). `measure.sh` takes `date +%s%N` before launching the binary (with `tail -f /dev/null` as stdin: the single binary stops on stdin EOF), polls `GET /api/health` over bash `/dev/tcp` in a tight loop and stops at the first `HTTP/1.1 200`; `ready_ms` is the first time the supervisor log shows `gateway ready` (b-d) or `"state":"running"` (a). Each run deletes any `*.sqlite*`, `data` and `logs` first, so every run is a first boot that includes the migration. The 50 ms-class resolution is the cost of the bash poll loop (one `date` fork per iteration), the same for every variant.

CPU profiles (all with `--memory=512m`): `cpus2` = `--cpus=2`; `cpus1` = `--cpus=1`; `cpus0.5` = `--cpus=0.5`; `pi4quota` = `--cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000` (the PI4_FLAGS CPU part only: no io throttle, memory 512m not 2g). Per `docs/evidence/r2-device-profile.md` this quota is not a calibrated Pi 4: it is a bracket. Docker Desktop VM, macOS host, Bun 1.4.5.

Host gate (S7): before each container the driver waited for load1 below 2, with a cap of 30 s per run instead of the 5 min of S7 (the 30 minute hard limit; 15 of 80 runs hit the cap and ran with load1 at or above 2). load1 before and after is on each line of `runs.txt`. Highest load1 observed: 3.14. No run exceeded 4, so none is marked NOISY or excluded (`grep -c NOISY runs.txt` = 0).

## Results (ms, all 5 runs in run order, ratio of medians to (a))

Exec to first `/api/health` 200 (`health_ms`, from `results/runs.txt`, summarised by `report.sh` into `results/report.txt`):

| profile | variant | runs | min | median | max | ratio to (a) |
|---|---|---|---|---|---|---|
| cpus2 | a | 275 277 267 283 272 | 267 | 275 | 283 | 1.00 |
| cpus2 | b | 403 417 411 408 413 | 403 | 411 | 417 | 1.49 |
| cpus2 | c | 356 351 347 344 338 | 338 | 347 | 356 | 1.26 |
| cpus2 | d | 484 494 480 482 505 | 480 | 484 | 505 | 1.76 |
| cpus1 | a | 373 411 371 366 401 | 366 | 373 | 411 | 1.00 |
| cpus1 | b | 553 571 573 566 514 | 514 | 566 | 573 | 1.51 |
| cpus1 | c | 433 434 412 454 416 | 412 | 433 | 454 | 1.16 |
| cpus1 | d | 671 699 647 688 634 | 634 | 671 | 699 | 1.79 |
| cpus0.5 | a | 865 899 847 882 859 | 847 | 865 | 899 | 1.00 |
| cpus0.5 | b | 1161 1335 1244 1315 1286 | 1161 | 1286 | 1335 | 1.48 |
| cpus0.5 | c | 1029 978 911 939 898 | 898 | 939 | 1029 | 1.08 |
| cpus0.5 | d | 1449 1509 1442 1476 1544 | 1442 | 1476 | 1544 | 1.70 |
| pi4quota | a | 3528 3388 3554 3566 3544 | 3388 | 3544 | 3566 | 1.00 |
| pi4quota | b | 6002 6073 5870 5002 5888 | 5002 | 5888 | 6073 | 1.66 |
| pi4quota | c | 3783 4147 3761 3961 4118 | 3761 | 3961 | 4147 | 1.11 |
| pi4quota | d | 5542 7255 7305 7047 7277 | 5542 | 7255 | 7305 | 2.04 |

Exec to gateway ready (`ready_ms`, the supervisor log line): 10-12 ms after the health 200 in every cpus2/cpus1 run, up to about 100 ms under pi4quota; medians: cpus2 285 / 420 / 355 / 495 (a/b/c/d), cpus1 384 / 575 / 443 / 680, cpus0.5 895 / 1297 / 1015 / 1554, pi4quota 3531 / 6011 / 4060 / 7352; ratios to (a) 1.47/1.24/1.73, 1.49/1.15/1.77, 1.44/1.13/1.73, 1.70/1.14/2.08 (all 20 runs per row are in `report.txt`). The health 200 always came before the log line, so health 200 is the earlier signal.

On-disk size (bytes, `results/sizes.txt`; total = binary + `services/` + `config/config.json` 317):

| variant | binary | bundles | total |
|---|---|---|---|
| a | 117,754,872 (`api-gateway`) | none | 117,755,189 |
| b | 109,300,728 | gateway.js 2,661,824; migrate.js 2,142,530; extension-host.js 389 | 114,105,788 |
| c | 109,562,872 | gateway.js 2,668,087 + gateway.js.jsc 4,435,120; migrate.js 2,142,530; extension-host.js 389 | 118,809,315 |
| d | 109,300,728 | gateway.js 2,661,824; migrate.js 2,142,530; extension-host.js 389; supervisor.js 1,911,158 | 116,016,946 |

## Controls (S7)

- Control variant: (a), the current behavior, measured in the same script and session, interleaved with the others.
- Negative control: not run. The condition under test (the startup path) cannot be removed. The spread of (a) itself bounds the noise: min-max within 6% (cpus2: 267-283), 12% (cpus1), 6% (cpus0.5), 5% (pi4quota). Every ratio difference found below is larger than that spread except (c) vs (a) at cpus0.5 (1.08, medians 939 vs 865, ranges 898-1029 vs 847-899, which overlap).
- Positive control: not run (there is nothing known to inject for a start-up time).
- Outlier: pi4quota (d) run 1 (5542 ms) against 7047-7305 for runs 2-5, load1 1.98 before and after; not excluded (rule: only load1 above 4 is excluded), it moves no ratio materially (median 7255 is the unaffected one).

## Verdict (S3 E7 / S13)

Measured, no threshold to fail. In the same session the single compiled binary (a) starts first in every profile: (b) takes 1.48-1.66 times as long, (d) 1.70-2.04 times, (c) 1.08-1.26 times. At `--cpus=1` the median exec to health 200 is 373 ms (a), 566 (b), 433 (c), 671 (d); at `--cpus=0.5` 865, 1286, 939, 1476; unthrottled (`--cpus=2`) 275, 411, 347, 484. The bytecode variant (c) recovers most of the gap between (b) and (a) (a plausible reason is that bytecode skips parsing the gateway source; not isolated here). (d) is slower than (b) by about 70-80 ms at cpus2 and 1.15 times at cpus0.5 (1.23 times at pi4quota): loading Nest for the supervisor from a bundle costs start time as well as the 17 MB PSS of E3b. (b)-(d) sit between 1.08 and 2.04 times the single binary, in absolute terms 0.1-0.2 s at `--cpus=2` and 3.7 s more at the 26% quota for (d); the cost of preferring bundles over the single binary is a start-time cost, not a failure.

Not shown by this experiment, so do not read it as a cause: why (a) is faster. (a) bundles main.ts, the supervisor and the migration into one binary with bytecode; (b) spawns three processes that each re-open a 109 MB runtime and parse JS. The measurement does not separate those factors.

## Not verified

- Quota throttling is not a Raspberry Pi: the CFS quota gives a throughput bracket, not the latency distribution, caches, memory bandwidth or thermal behavior of a slow core (see `r2-device-profile.md`: its CPU calibration is not reproducible). Never read any figure here as "the start time on a Pi" or a Pi Zero.
- Disk cold start: the files were already in the Docker VM page cache after the first run of each variant, so these are process-cold, not disk-cold starts; a microSD read of 100+ MB would add to every variant and more to (a), (b) and (d) alike (binary size is within 8%). The very first container run of each variant (cpus2 run 1) is not different from the rest in the data, but I did not run a cache-dropped control.
- (a) lacks `--asset` (the Angular build): the real binary is larger and its embedded assets might change start time; not measured.
- The 30 s gate cap (S7 says 5 min): 15 of 80 runs ran with load1 at or above 2 (max 3.14); the effect on timings is not measured (no repeated A/B with a quiet host).
- Each run starts with a fresh database (migration included); a restart on an existing, migrated database is not measured.
- Resolution of the poll loop (a tight bash `/dev/tcp` loop), about 10 ms at `--cpus=2`, coarser under quota; the loop itself competes for the same CPU quota as the service.
- One host, one VM, one Bun version (1.4.5), one sample of 5 per cell; no confidence intervals. Memory at start (PSS) was not measured here (see the memory evidence).
- The run.sh scratch directory is not removed by the script (see the hand-off), and `docker rmi` of the debian image was done by hand because the trial pulled it.

## Reproduce

`bash tools/spikes/r2-cold-start/run.sh <results dir> 5` (needs Docker running, Bun 1.4.5, `jq`, `bc`; about 10 minutes). df before: 33 GiB free (`/` at 28%), after: 33 GiB free (29%): `results/df.txt`.
