# R2 E10: plugin hosting (in-process, Worker, child process, inside the gateway)

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (S1-S4, E10 with variant (d), L2). Spike: `tools/spikes/r2-plugin-hosting/`. Baseline: `docs/evidence/r1-js-services.md`. Nothing under `apps/`, `libs/` or `tools/spikes/r1-js-services/` changed. Memory and behavior only: no timing claims (sleeps and `read -t` limits are liveness limits, not measurements).

## What was run

`bash tools/spikes/r2-plugin-hosting/run.sh <results dir>`, twice (see "Method corrections"): `SEQ=1 PHASE=mem` for the PSS tables, default (four containers at once) for the fault tests. The script:

- `build.sh`: runs the unedited `tools/spikes/r1-js-services/build.sh` (same runtime binary, `gateway.js` bundle, `migrate.js`, config), renames its `gateway.js` to `services/gateway-r1.js`, and builds from this directory: `services/extension-host.js` (plugin host), `services/gateway.js` (a 5 KB wrapper that `import()`s `gateway-r1.js`; with MODE=d it also starts the plugin control port in the gateway process), `services/worker-entry.js`; `gen-plugins.ts` writes `plugins/p0..p19.js` and `fault-{throw,async,loop,mem}.js`.
- Reuse of r1: variant (d) reuses the r1 gateway bundle plus an extra hook (the wrapper); no small Nest app was needed. The r1 runtime binary (`/w/runtime`, no argument = supervisor, `--service gateway|extension-host`) is unchanged; child plugins are `/w/runtime --service extension-host` with env `PLUGIN_ROLE=child` (same binary, a role, as asked).
- Plugins: 49,816 bytes each (about 50 KB): a 650-entry string table, `lookup`, `checksum`, `transform`, and `export function handle(input)` returning `{id, y: 2x+1}`. Faults (about 49 KB each): sync `throw`; `setTimeout(async () => { throw }, 100)` (unhandled rejection); `for (;;) {}`; `Buffer.alloc(300 MB, 1)` kept referenced (touched memory).
- Host: plain (non-Nest) Bun code, control port 127.0.0.1:4000 (`load N`, `loadfault k`, `call i`, `fault k`, `ping`). (a) `await import(path)`; (b) `node:worker_threads` Worker per plugin (the host has an `error` and `exit` listener and logs them); (c) `Bun.spawn` of the runtime with `ipc`, per plugin (host logs the child exit). The host wraps `handle` in try/catch (a sync throw is an error reply) and has no `unhandledRejection` or `uncaughtException` handler. Mode d: the r1 `extension-host` service exits 0 at once; the plugins are `import()`ed in the gateway process.
- Container: `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` (S2 flags, no swap flag, so Docker's default swap allowance applies). Supervisor (r1 runtime) starts gateway and extension-host; `measure.sh` drives the control port over bash `/dev/tcp` and reads `Pss` from `/proc/<pid>/smaps_rollup` of every `/w/runtime` process.
- Memory scenario (per mode, 3 runs, fresh supervisor each): K=0, then `load 1`, `load 5`, `load 20` in one session (plugins are added to the ones loaded, they are not 3 separate boots), 2 s settle before each snapshot; `/api/health` 200 at every step (48 of 48 polls).
- Fault scenario (per mode and fault, 3 runs, fresh supervisor): 20 healthy plugins plus the faulty one loaded, then `fault <kind>`, 2 s, then 20 `call i` (3 s limit), host pid alive (`/proc`, not zombie), `ping`, `GET /api/health`, process roles before/after, `oom_kill` delta from `/sys/fs/cgroup/memory.events`, and the supervisor/host log lines.

## Method corrections (first run)

The first run launched the four mode containers at once on hard-linked copies of one runtime binary. PSS divides shared file pages among every process that maps them, across containers in the same VM, so the gateway read 34-41 MB instead of 61 MB (r1: 63.9 MB). Those memory numbers were discarded; the memory tables below come from a second, sequential run (`SEQ=1 PHASE=mem`, one container at a time). The fault tests do not read PSS, so the concurrent run is kept for them (any other agent's container could still have run in parallel: not controlled).

## PSS (second run, sequential, 3 runs per cell, median)

Total = supervisor + gateway + host + every child (smaps_rollup Pss, kB). Workers are threads: they are inside the host column. The r1 baseline here is the K=0 row: total 86 MB (r1: 82-84 MB; the host here also has the control server).

### mode a
| K | total PSS kB run1 / run2 / run3 | median total | median gateway | median host | median children (sum) | growth per plugin vs K=0 (kB) | marginal per plugin vs previous K (kB) |
|---|---|---|---|---|---|---|---|
| 0 | 86242 / 86364 / 86939 | 86364 | 61253 | 17149 | 0 | - | - |
| 1 | 90032 / 88678 / 89323 | 89323 | 61120 | 19624 | 0 | 2959 | 2959 |
| 5 | 90718 / 89401 / 89969 | 89969 | 61037 | 20441 | 0 | 721 | 162 |
| 20 | 93037 / 91789 / 92345 | 92345 | 60984 | 22858 | 0 | 299 | 158 |

### mode b
| K | total PSS kB run1 / run2 / run3 | median total | median gateway | median host | median children (sum) | growth per plugin vs K=0 (kB) | marginal per plugin vs previous K (kB) |
|---|---|---|---|---|---|---|---|
| 0 | 86600 / 86440 / 86215 | 86440 | 61272 | 17182 | 0 | - | - |
| 1 | 96644 / 94876 / 95173 | 95173 | 60588 | 26688 | 0 | 8733 | 8733 |
| 5 | 122652 / 121024 / 121121 | 121121 | 60416 | 52868 | 0 | 6936 | 6487 |
| 20 | 219165 / 216949 / 217273 | 217273 | 59241 | 150139 | 0 | 6542 | 6410 |

### mode c
| K | total PSS kB run1 / run2 / run3 | median total | median gateway | median host | median children (sum) | growth per plugin vs K=0 (kB) | marginal per plugin vs previous K (kB) |
|---|---|---|---|---|---|---|---|
| 0 | 86361 / 86340 / 86322 | 86340 | 61186 | 17205 | 0 | - | - |
| 1 | 77132 / 75632 / 75577 | 75632 | 35964 | 12874 | 22786 | -10708 | -10708 |
| 5 | 94807 / 92880 / 92758 | 92880 | 35205 | 11789 | 42442 | 1308 | 4312 |
| 20 | 160027 / 156314 / 156305 | 156314 | 34707 | 10565 | 107952 | 3499 | 4229 |

### mode d
| K | total PSS kB run1 / run2 / run3 | median total | median gateway | median host | median children (sum) | growth per plugin vs K=0 (kB) | marginal per plugin vs previous K (kB) |
|---|---|---|---|---|---|---|---|
| 0 | 80269 / 80284 / 80236 | 80269 | 71090 | 0 | 0 | - | - |
| 1 | 81949 / 80485 / 80431 | 80485 | 71331 | 0 | 0 | 216 | 216 |
| 5 | 83921 / 82441 / 82417 | 82441 | 73287 | 0 | 0 | 434 | 489 |
| 20 | 86154 / 84685 / 84647 | 84685 | 75531 | 0 | 0 | 221 | 150 |

Mode d has no separate host process, so its K=0 total (80 MB) is below modes a-c (86 MB). Its gateway process is 71.1 MB at K=0 against 61.2 MB in modes a-c: about 10 MB more, which is the plugin host code and control port living in the gateway (not isolated further), and 75.5 MB at K=20.

Anomaly, not explained: in mode c the gateway and host PSS fall at K=1 (gateway 61.2 to 36.0 MB, host 17.2 to 12.9 MB) and the total falls 10.7 MB although a process was added. It repeats in 3 of 3 runs. Hypothesis (not tested): file-backed pages of the 109 MB runtime mapped by the supervisor, gateway and host are charged 1/3 each at K=0 and 1/(3+K) afterwards, but the total of PSS must not fall by that; the cause could also be reclaim or swap of the gateway's anonymous pages under the container's memory accounting. Therefore the "growth vs K=0" column of mode c is not usable; use the "marginal per plugin" column (K=1 to 5 and 5 to 20: 4.3 and 4.2 MB per child; the children's own PSS sums are 22.8 MB for 1, 42.4 MB for 5, 108 MB for 20, that is 5.4 MB per child at K=20 because the shared runtime pages are split among them).

Summary of growth per plugin (median total, kB): (a) about 300 (K=20) to 2,960 (K=1); (b) about 6,500 to 8,700; (c) about 4,200 marginal (see anomaly); (d) about 220 to 490. At K=20: total 92 MB (a), 217 MB (b), 156 MB (c), 85 MB (d).

## Fault tests (K=20 healthy plus the faulty plugin, 3 runs each)

Pass = 20 of 20 other plugins answer correctly AND the host process is alive AND `/api/health` returns `HTTP/1.1 200 OK`. In (a)-(c) the gateway runs next to the host in the same container; in (d) the "host" is the gateway process.

| fault | (a) in-process | (b) Worker | (c) child process | (d) in the gateway |
|---|---|---|---|---|
| sync throw | 3/3 pass | 3/3 pass | 3/3 pass | 3/3 pass |
| async throw (unhandled rejection) | 0/3: host exits code 1 | 3/3 pass (worker dies, host gets error event) | 3/3 pass (child exits code 1) | 3/3 pass for the plugins and `/api/health` (see note) |
| infinite loop | 0/3: host alive but not answering, others 0/20; gateway health 200 | 3/3 pass (loop worker stays, others answer) | 3/3 pass | 0/3: gateway alive, no answer on control port and `/api/health` (no reply) |
| 300 MB allocation | 3/3 pass, no OOM kill | 3/3 pass, no OOM kill | 3/3 pass, no OOM kill | 3/3 pass, no OOM kill |

Observed details (all 3 runs agreed in every cell; raw rows in the first run's `results-<mode>.tsv`, not committed):

- (a) async: supervisor log `extension-host exited code=1`; host stderr `error: plugin fault: asynchronous throw after 100 ms` with a code frame at `/w/plugins/fault-async.js:667:15` and `Bun v1.4.5 (Linux arm64)`. Roles after: gateway and supervisor only; health 200. All 20 healthy plugins lost with the host.
- (a) loop: host process stays (no exit code, no stderr), `ping` gets no answer within 3 s, so every plugin is unreachable; gateway health 200.
- (b) async: host stderr `worker fault-async error event: Error: plugin fault: asynchronous throw after 100 ms` then `worker fault-async exit event code=0`; host and 20 other workers unaffected. (b) loop: the looping worker keeps spinning; the others answer; roles unchanged.
- (c) async: child stderr `error: plugin fault: asynchronous throw after 100 ms`, host log `child fault-async pid=<n> exited code=1 signal=null`; roles after: 20 children (was 21). (c) loop: 21 children still alive, the looping one spinning.
- (d) loop: process roles unchanged (gateway alive, never exits), but `/api/health` gives no reply (3 s limit) and plugins give no reply. (d) async: the rejection printed the same `error:` text on the gateway stderr and the gateway kept running (code 0 for the removed host service only: `supervisor: extension-host exited code=0` is the idle service exiting, not the fault). Why Bun's unhandled rejection exits the extension-host (a) with code 1 but not the gateway (d): the Nest gateway installs its own process handlers; not verified.
- 300 MB: reply `ok 314572800` in every mode; `oom_kill` delta 0 in all 12 scenarios; no process died. At K=20 the totals (92, 217, 156, 85 MB) plus 300 MB stay under 512 MB (in (b) 217 + 300 is above, yet no kill: swap or lazy accounting of the Worker allocation; not investigated). So the question "which process does the OOM killer take" was not answered by this run: the case never reached the limit (not verified, see below).

## Verdict per mode

- (a) in-process `import()` in the extension host: cheapest in memory (about 0.3 MB per plugin at K=20), but one unhandled async throw kills the host and every plugin (exit code 1), and one infinite loop makes every plugin unreachable. The gateway is not affected in either case. Verdict: NO as an isolation boundary between plugins; YES as protection of the gateway.
- (b) Worker per plugin: about 6.5 MB per plugin, async throw and infinite loop each stay inside one Worker, host and other plugins answer. The looping Worker keeps burning a CPU thread (no way to stop it was tried; `worker.terminate()` was not exercised). Verdict: YES for isolation of throw, async throw and loop in this test; a Worker shares the host's heap limits (not tested beyond the 300 MB case).
- (c) child process per plugin: about 4.2 MB marginal per plugin (5.4 MB per child at K=20 in PSS), the crash is limited to the child (exit code 1) and the host and the others keep answering. The only mode where the OS can enforce limits per plugin (not tested). Verdict: YES for isolation; cost is a process per plugin.
- (d) inside the gateway: cheapest total (85 MB at K=20, no host process) but an infinite loop in a plugin takes `/api/health` and the whole gateway with it (still alive, not answering); an async throw did not kill the gateway here. Verdict: NO. Confirms the working assumption that a plugin must not run in the gateway process, for the loop case (the throw cases did not break the gateway).

## Recommendation (interpretation, not a measurement)

Keep the extension host a separate process (L2 working assumption holds for the loop case). If plugins are untrusted or may be buggy, host each in a Worker (about 6.5 MB each) or a child process (about 4.2 MB marginal each) rather than in-process: in-process loses all plugins to one async throw or one loop. On a 512 MB device 20 Workers (217 MB total) or 20 children (156 MB) fit; the number of plugins the device can carry is limited more by that cost than by the 50 KB module size. Which of Worker or child to choose is not decided by this data: child has the lower PSS in this run and allows per-process limits and kill; Worker has a smaller process count. Not verified whether `worker.terminate()` or killing a child stops a looping plugin cleanly.

## Not verified

- OOM behavior: the 300 MB case never triggered an OOM kill (`oom_kill` +0 in every scenario, swap allowance default), so which process the kernel would take, and the exit code it leaves, was not observed. A larger allocation would need a new question (no sweep was run).
- The mode c PSS anomaly at K=0 to K=1 (above) and its cause.
- Real Raspberry hardware; PSS in a Docker Desktop linux/arm64 VM only. Variance beyond 3 runs.
- `worker.terminate()`, child kill and restart policy, a host with `unhandledRejection` handlers (a handler in (a) could survive the async throw; not tested), real plugin code (network, timers, native modules), plugin load/unload churn and leaks.
- The gateway under load while plugins run; the gateway's own handlers explaining why (d) survives the async throw.
- Whether the control port in the gateway (mode d) accounts for the 10 MB difference to modes a-c at K=0; not isolated.
- The 4 fault containers of the first run ran concurrently; other docker activity during the runs was not controlled.

## Cleanup

- Containers: `--rm`; `docker ps -a` lists none. Image `debian@sha256:e67eeead...` was pulled by this run (it was not present before) and removed with `docker rmi`; `docker image ls` lists only `pgvector/pgvector`. Docker was left running.
- Scratch of `run.sh` (mktemp, 127 MB per run) was removed by its trap. `rm -rf` of my own manual scratch was blocked: left in `/tmp`: `r2ph-smoke` (127 MB), `r2ph-smoke-b` (44 MB, hard links), `r2ph-rebuild-check` (127 MB), `r2ph-parallel`, `r2ph-mem`, `r2ph-*.log` and small `r2ph-*.sed/txt/sh` files. About 300 MB in total, to be removed by the owner.
- `df -h /` before: `460Gi 13Gi used, 34Gi avail, 28%, 487k iused`. After: `460Gi 13Gi used, 34Gi avail, 28%, 487k iused` (the free inodes went from 357M to 353M).
