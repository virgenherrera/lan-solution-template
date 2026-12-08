# R2 E5: on-demand restart through a control channel (S10)

Question (S3 E5, S10): can a unix socket owned by the supervisor plus `ctl restart <service>` restart a service on demand in under 2 s without consuming the restart budget?

## Method

- Spike: `tools/spikes/r2-ctl-restart/` (`run.sh`, `measure.sh`, `supervisor.ts`, `runtime-ctl.ts`; raw output in `results/`). Nothing in `apps/`, `libs/` or the existing spike dirs was edited.
- `supervisor.ts` is a copy of `tools/spikes/r2-nest-supervisor-only/supervisor.ts` (E3b v3) plus: a `Bun.listen({unix})` socket (`CTL_SOCK`, default `/tmp/lan-ctl.sock`), commands `restart <service>` and `status`, `RestartBudget.used()`, and an `onDemand` set so the exit handler of an on-demand restarted child does not call `RestartBudget.take()`. `runtime-ctl.ts` is `runtime-v3.ts` plus a `ctl` role (`runtime ctl restart <service>`), so the ctl is a role of the same binary. No Nest in the binary (supervisor bundle `services/supervisor.js`).
- Variants in one session, interleaved per cycle: `base` = E3b v3 supervisor unchanged (control for PSS), `ctl` = new. Containers: `docker run --rm --platform linux/arm64 --memory=512m` with `--cpus=2` (unthrottled) or `--cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000` (the one-thread bracket, uncalibrated, S7), image `debian@sha256:e67eeead...`, one container at a time, 3 cycles.
- Sequence inside a `ctl` run: status; `ctl restart extension-host`; `ctl restart gateway` (health polled every 20 ms from the start of the call); status; `ctl restart nope` and `ctl bogus` (pids and status compared before/after); 6 more on-demand restarts of extension-host; status; then SIGKILL of the extension host in a loop (3 s wait for a new pid each time) until the supervisor stops restarting it. That loop is the positive control: the budget is 5 per 60 s, so 5 crash restarts then `restart budget exhausted`.
- Host gate: load1 read before/after every run (`results/index.txt`); the gate waited 40 s before run01 and 6 s before run03, all runs had load1 <= 2.01, none above 4, none excluded.
- df before 13Gi used / 36Gi avail (374-377M inodes line `487k`), after the same (`results/df.txt`). Container left: none. Image `debian@sha256:e67eeead...` was not present before; `run.sh` removed it; scratch removed by `run.sh` (3 runs, no manual steps).

## Runs (all listed; raw files `results/runNN-*.txt`)

| run | variant | profile | load1 before/after | sup PSS KB | gateway restart: health 200 ms from call | `ctl` call ms (extension-host) | pid changed (eh / gw) | budget_used after 2 restarts / after 8 | crash restarts before exhaustion |
|---|---|---|---|---|---|---|---|---|---|
| 01 | base | unthrottled | 1.99/1.91 | 25377 | - | - | - | - | - |
| 02 | ctl | unthrottled | 1.91/2.01 | 26582 | 226 | 52 | yes / yes | 0 / 0 | 5 |
| 03 | ctl | one-thread | 1.85/1.80 | 26028 | 2304 | 204 | yes / yes | 0 / 0 | 5 |
| 04 | base | unthrottled | 1.80/1.82 | 25379 | - | - | - | - | - |
| 05 | ctl | unthrottled | 1.82/1.83 | 26458 | 225 | 52 | yes / yes | 0 / 0 | 5 |
| 06 | ctl | one-thread | 1.83/1.59 | 26113 | 2113 | 113 | yes / yes | 0 / 0 | 5 |
| 07 | base | unthrottled | 1.59/1.54 | 25403 | - | - | - | - | - |
| 08 | ctl | unthrottled | 1.54/1.46 | 26560 | 255 | 51 | yes / yes | 0 / 0 | 5 |
| 09 | ctl | one-thread | 1.46/1.62 | 26043 | 2392 | 199 | yes / yes | 0 / 0 | 5 |

Lines used: `grep -E '^(RESULT|CTL|NOPE|BOGUS|ONDEMAND|STATUS|CRASH)' results/run0*-ctl-*.txt`.

## Verdicts (criterion words from S10)

- `ctl restart extension-host` and `ctl restart gateway` each restart the child (new pid): PASS, 6/6 ctl runs (both profiles), `ok <svc> old=<pid> new=<pid>`, exit 0.
- `/api/health` answers again within 2 s of the call for the gateway: PASS unthrottled (226, 225, 255 ms); NO under the one-thread bracket (2304, 2113, 2392 ms; the gateway boot is the cost, the `ctl` call itself returns in 113-204 ms). The one-thread profile is not a calibrated Raspberry Pi (r2-device-profile), so this is a bracket, not "the time on a Pi".
- The restart budget is not consumed by an on-demand restart: PASS. `budget_used` stays 0 after 2 and after 8 on-demand restarts (6/6 runs). A following crash still gets a full budget: PASS, the SIGKILL loop restarted the extension host 5 times before `restart budget exhausted` (6/6 runs); positive control: the 6th crash is not restarted (log line `supervisor: extension-host restart budget exhausted`), so the budget does bite. Had the 8 on-demand restarts consumed it, fewer than 5 crash restarts would have happened.
- `ctl restart nope` returns a clear error and changes nothing: PASS. Exit 1, `error: unknown service 'nope' (known: gateway, extension-host)`; `status` string, extension-host pid and gateway pid identical before/after (`status_unchanged=yes`) in 6/6. `ctl bogus` exits 1 with `error: unknown command 'bogus' (restart <service> | status)`.
- Supervisor PSS with the socket open against v3: `base` (same session, no socket) 25377 / 25379 / 25403 KB; `ctl` unthrottled 26582 / 26458 / 26560 KB (+1.1 MB median), one-thread 26028 / 26113 / 26043 KB. The 24.8 MB of E3b v3 was another session; the same-session control is 25.4 MB. Cost of the socket plus the control code: about +1 MB.
- Overall E5 criterion (restart under 2 s and budget not consumed): PASS unthrottled; the under-2 s part is NO under the one-thread bracket for the gateway only.

## Not verified

- A real Raspberry Pi or any calibrated device; the one-thread numbers are an uncalibrated quota bracket.
- Restart of a child that ignores SIGTERM beyond the 1.5 s SIGKILL path (implemented, never exercised: both services exit on SIGTERM, exit code 143).
- Concurrent `ctl restart` of the same service (rejected with `already in progress`, not tested), and two ctl clients at once.
- Socket permissions/authentication: the socket is created with the default mode (`srwxr-xr-x root`); who may talk to it on a multi-user host is not designed or tested.
- Restart while the gateway is serving traffic (in-flight requests are dropped by SIGTERM; not measured), and migration/DB state across restarts.
- The ctl role through the real Tauri sidecar or macOS/Windows (only linux/arm64 in Docker Desktop).
- Whether `ctl status` output is a stable format.
