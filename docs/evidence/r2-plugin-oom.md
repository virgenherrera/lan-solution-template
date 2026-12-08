# R2 E10b: a plugin that really exceeds the memory cap

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T11, addendum "wave 2 follow-ups"). Spike: `tools/spikes/r2-plugin-oom/`. Reuses by reference, unedited: `tools/spikes/r2-plugin-hosting/` (`plugin-host.ts`, `gateway.ts`, `worker-entry.ts`, `build.sh`), `tools/spikes/r2-nest-supervisor-only/runtime.ts` and `supervisor.ts`, `tools/spikes/r1-js-services/`. Nothing under `apps/`, `libs/` or those spikes changed. Memory and behavior only, no timing claims.

## What was run

`bash tools/spikes/r2-plugin-oom/run.sh /tmp/r2oom-results`: build, then 12 containers (modes a b c d x 3 runs), strictly one at a time (foreground `docker run`; no hard links: one scratch directory, one runtime binary, the mode passed with `-e MODE`):

`docker run --name r2-plugin-oom-<mode>-<run> --platform linux/arm64 --memory=512m --memory-swap=512m --cpus=2 -e MODE=<mode> -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh <mode> <run>`

then `docker inspect` for `OOMKilled` and `ExitCode`, then `docker rm`. Inside, `/sys/fs/cgroup/memory.max` was 536870912 and `memory.swap.max` 0 (12 of 12), `memory.oom.group` 0.

- Runtime: the E3b supervisor-only Nest runtime (compiled, v2 of r2-nest-supervisor-only), chosen because it restarts any child that exits (budget 5 per 60 s); the r1 bare supervisor never restarts. Services from r2-plugin-hosting: gateway (r1 bundle behind a wrapper), plugin host with a control port on 127.0.0.1:4000. One change to the host: `host.ts` is the r2-plugin-hosting `extension-host.ts` except that mode d stays idle instead of exiting 0 (a restart-on-exit supervisor would burn its budget on it).
- Plugin `fault-oom.js` (`gen-oom.ts`): `handle()` pushes 7 x `Buffer.alloc(100 MB, 1)` (filled, so touched) into a kept array: 700 MB against a 512 MB cap, no swap.
- Modes: (a) `import()` inside the extension host, (b) one Worker, (c) one child process (`runtime --service extension-host` with `PLUGIN_ROLE=child`), (d) inside the gateway process.
- Sequence per run: supervisor up, health 200 and `ping` pong, `loadfault oom` (loaded, `ok loaded fault` 12 of 12), pids by role, `fault oom` (40 s limit), after 3 s and after 13 s: processes by role, `/api/health`, `ping`, `oom_kill` delta of `/sys/fs/cgroup/memory.events` read inside the container. The 3 s and 13 s sleeps are liveness limits, not measurements. The brief window between kill and restart was not sampled. Only the single faulty plugin was loaded (no 20 healthy plugins).
- All `OOM/DOCKER/CGROUP` lines were printed by the script and read in full: 12 runs, each with numbers (24 of 24 `oom_kill_delta=1`).

## Results (3 of 3 runs identical in every cell)

| | (a) in-process | (b) Worker | (c) child process | (d) in the gateway |
|---|---|---|---|---|
| process killed by the OOM killer | extension host (pid 29 gone) | extension host (the Worker is a thread: host and all its workers die) | the plugin child only (host log `child fault-oom pid=42 exited code=137 signal=SIGKILL`) | gateway (pid 28 gone) |
| exit code seen | supervisor log `extension-host exited code=137` | same, 137 | 137 (host log; the host kept the code and replied `err Error: child fault-oom exited` to the fault call) | supervisor log `gateway exited code=137` |
| `oom_kill` delta in `memory.events` | 1 (3 of 3) | 1 (3 of 3) | 1 (3 of 3) | 1 (3 of 3) |
| `docker inspect` | OOMKilled=true, ExitCode=0 (3 of 3) | same | same | same |
| gateway stayed up | yes, same pid 28 | yes | yes | no: killed |
| `/api/health` answered 200 at 3 s and 13 s | yes (3 of 3) | yes | yes | yes, both samples (gateway restarted before 3 s) |
| supervisor restarted what died | yes: new extension host (`restarting extension-host after code=137`), `ping` pong, plugin state lost (host is fresh) | yes, same | nothing to restart at supervisor level: host alive, child gone, `ping` pong; the host does not restart the child | yes: new gateway pid (63), `restarting gateway after code=137`, health 200, plugin control port back |
| supervisor and others | supervisor alive | supervisor alive | supervisor, gateway, host alive | supervisor and host alive |

Notes: the `fault oom` call got no reply in (a), (b), (d) (connection closed because the serving process died); in (c) it got the `err` reply. `OOMKilled=true` with `ExitCode=0` in `docker inspect`: Docker flags the container because the cgroup had an oom_kill, while the container's main process (`bash measure.sh`) was not the victim and exited 0; so `OOMKilled` does not say which process died. Raw logs: `/tmp/r2oom-results/stdout-<mode>-<run>.txt` (outside the repo).

## Verdict against the criterion

Criterion (addendum): report per mode which process was killed, the exit codes, `oom_kill`, `OOMKilled`, whether the gateway stayed up and answered health, and whether the supervisor restarted what died.

- The kernel killed the process holding the 700 MB in all 12 runs, once per run (`oom_kill` +1), with exit 137. No other process was killed.
- (a), (b), (c): the gateway stays up and `/api/health` keeps answering (9 of 9). (d): the gateway is the victim; with the E3b supervisor it was back by the next sample (3 of 3), so `/api/health` answered 200 at 3 s and 13 s, but the gateway process dies and the unsampled window in between is a real outage of its requests.
- Only (c) limits the blast radius to the plugin: the host and the other plugins survive. In (a) and (b) one OOM plugin takes the host and every plugin with it (a Worker shares the process), and the supervisor restart gives an empty host.
- The working assumption (host a separate process, a plugin cannot take the gateway down) holds for OOM in modes (a)-(c): 9 of 9; mode (d) breaks it, 3 of 3. This holds with a restart-capable supervisor; the r1 bare supervisor would not restart the host or the gateway (r2-nest-supervisor-only, v0).
- The 300 MB case of `r2-plugin-hosting.md` never hit the cap; this 700 MB case did in every mode.

## Not verified

- The unsampled gap between the kill and the restart (how long (d) refuses connections); no timing claim.
- A plugin close to but under the cap, memory growth in the other plugins when K=20 healthy plugins are loaded (here only the faulty one was loaded, so the victim choice with many plugins, which depends on per-process `oom_score`, was not tested).
- A per-plugin limit (`ulimit`, cgroup per child, Worker `resourceLimits`): the Worker mode was not given `resourceLimits`, which may stop it before the kernel does.
- The host restarting a dead plugin child (not implemented in the spike).
- Swap (disabled here), a different kernel or real Raspberry hardware; one Docker Desktop linux/arm64 VM, 3 runs per mode.

## Cleanup

- 12 named containers, each removed with `docker rm` after `docker inspect`; `docker ps -a` empty afterwards. Debian image pulled by the run, removed with `docker rmi`; `docker image ls` lists only `pgvector/pgvector`. Docker left running.
- Scratch (124 MB) removed by the trap. Raw outputs in `/tmp/r2oom-results` and `/tmp/r2sup-results` (small text; owner may remove).
- `df -h /` before: `460Gi 13Gi used, 33Gi avail, 29%, 487k iused, 345M ifree`; after: `13Gi used, 33Gi avail, 29%, 344M ifree`.
