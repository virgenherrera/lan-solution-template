<!-- toon-meta
fmt: TOON
doc: docs/results/POC-02-Result.md
title: "POC-2 Result"
type: backlog
summary: "Consolidated result of POC-2 slices 2a to 2h: commits, measurements, OS matrix, deviations and inherited and new pending items."
related[2]: docs/results/POC-02a-launcher-cwd.md,docs/architecture/adr/ADR-002-single-sea-portability.md
status: current
updated: 2026-11-10
-->

# POC-2 Result

Superseded 2026-11-03 for item 10 only: the root precedence recommended for POC-3 is not built. See [ADR-007](../architecture/adr/ADR-007-persistence-system.md).

Consolidated result of POC-2, slices 2a to 2g, closed by slice 2h. Backlog index: [backlog](../backlog/README.md). Slice pages: [2a](POC-02a-launcher-cwd.md). Slices 2b to 2g are in [Slice findings](#slice-findings-2b-to-2g). Decision record: [ADR-002](../architecture/adr/ADR-002-single-sea-portability.md). Pattern: [POC-1 result](POC-01-Result.md).

## Navigation

- [Summary](#summary)
- [Human decisions D1 to D5](#human-decisions-d1-to-d5)
- [Slices and commits](#slices-and-commits)
- [Measured values (OQ11, decision D2)](#measured-values-oq11-decision-d2)
- [Slice findings 2b to 2g](#slice-findings-2b-to-2g)
- [OS and architecture matrix](#os-and-architecture-matrix)
- [Acceptance criteria](#acceptance-criteria)
- [Inherited items from POC-1](#inherited-items-from-poc-1)
- [Pending items: inherited and new](#pending-items-inherited-and-new)
- [Files and the command that wrote them](#files-and-the-command-that-wrote-them)
- [Deviations](#deviations)
- [Requirement text review](#requirement-text-review)
- [Not verified](#not-verified)

## Summary

- POC-2 is delivered as eight slices on one branch, `minor/poc-02-supervisor` (decision D1), one commit or commit group per slice, one draft PR. No push and no PR was made by this documentation work.
- One SEA binary per platform runs the supervisor with no argument and re-enters itself with `--service <id>`. Registered ids come from a closed Zod registry in `libs/service-registry` (2b, 2c).
- The supervisor knows readiness, prefixes every log line, derives one aggregate state (2d), restarts a crashed service with bounded backoff (2e), and stops services over IPC with a timeout and a process-tree kill (2f).
- One scripted smoke check of 11 checks runs on the packaged binary as a post-step of `package` (decision D5). It passed on macOS arm64, Debian bookworm-slim arm64 and Debian bookworm-slim amd64 (Rosetta, cross-built binary) (2g).
- Windows is not verified (decision D3, [REQ-TEST-09](../requirements/11-nx-quality-testing.md)). This page makes no claim of Windows support.
- Every number below comes from a slice page or a QC report named next to it. A QC report is a TOON file in the session scratch area (not in the repository). "not verified" means no page or report shows it.

## Human decisions D1 to D5

[Back to navigation](#navigation)

Decided by the human. Each row is binding. The plan page that first held them was removed after POC-2 closed.

| Id | Decision (human decision) |
|---|---|
| D1 | One branch `minor/poc-02-supervisor` for all of POC-2, one commit or commit group per slice, and one PR against `main` (#11). Supersedes the one-PR-per-slice plan. |
| D2 | The [OQ11](../roadmap/PROPOSAL.md#open-questions) values are accepted as constants that live in one Zod schema with `DEFAULTS`, not as loose values. Measure them in 2e and 2f, and report real numbers here. Configuration moves to the POC-3 singleton. |
| D3 | Windows is halted, marked `blocked-by-environment` (process tree, `taskkill /T`, SEA run), until the human tests it on his Windows computer. Code for the Windows branch of shutdown stays labelled not verified. [REQ-TEST-09](../requirements/11-nx-quality-testing.md) forbids claiming Windows support. |
| D4 | Systemd and Linux evidence comes from Docker (a privileged systemd container, best effort, labelled "container, not a real host"). The human tries a VM (VMware) on the Windows computer later. AGENTS.md still forbids `brew` and `apt` on the host. |
| D5 | The smoke test is a post-step of `package`, with the `@app` tag. The root order stays. [REQ-TEST-08](../requirements/11-nx-quality-testing.md) already says `package` validates the artifacts. |

---

## Slices and commits

| Slice | Commit | Subject | Page | Independent QC report |
|---|---|---|---|---|
| plan | `7dd959f` | docs: plan poc-2 as slices 2a to 2h (#10) | none | none |
| decisions | `f659070` | docs: record poc-2 human decisions D1 to D5 | [decisions](#human-decisions-d1-to-d5) | none |
| 2a | `a606db3` | docs: record poc-2a launcher cwd under launchd and systemd | [2a](POC-02a-launcher-cwd.md) | none found |
| 2b | `48987d4` | feat: add zod dispatcher and closed service registry (POC-2b) | 2b | `qc-2b-rerun.toon` (commit `ec90de9`, 6 selector cases PASS) |
| 2b fix | `ec90de9` | fix: revert unrequested zod lockfile bump and record 2b selector evidence | 2b | `qc-2b-rerun.toon` |
| 2c | `0f7a834` | feat: drive the sea assembler from the service registry (POC-2c) | 2c | `qc-2c.toon` (18 pass, 3 not run, 0 fail); `docker-2c-verify.toon` |
| 2d | `97b5f01` | feat: add supervisor readiness, prefixed logs and aggregate health (POC-2d) | 2d | no QC report found; evidence is the slice page only |
| 2e | `06ab764` | feat: add bounded service restart with backoff (POC-2e) | 2e | `qc-2e.toon` (pass with observations; one fail, see pending item 2) |
| 2e follow-up | `ef5c429` | task: centralize state literals in service-registry | 2d, [ADR-002](../architecture/adr/ADR-002-single-sea-portability.md#state-words-in-statests) | `qc-2f.toon` checks "state_literals" pass |
| 2f | `85a8ed3` | feat: add coordinated shutdown and tree kill (POC-2f) | 2f | `qc-2f.toon` (pass with reservations) |
| 2g | `d5e8b04` | feat: add real-binary smoke as package post-step (POC-2g) | 2g | no QC report found; evidence is the slice page only |
| 2h | the commit that adds this page | docs: close poc-2 with result page and adr-002 | this page | none |

## Measured values (OQ11, decision D2)

Decision D2 accepted the [OQ11](../roadmap/PROPOSAL.md#open-questions) values as constants of one Zod schema (`SUPERVISOR_CONFIG`, `libs/service-registry/src/supervisor-config.ts`). The table gives the constant and what was measured on macOS arm64, Node 26.13.0, one service (`api-gateway`). OQ11 itself is not edited here: that needs the human.

| Value | Constant | Measured | Source |
|---|---|---|---|
| Readiness timeout | `readinessTimeoutMs` 30000 | gateway never listens: `not ready within 30000 ms`, then `state error`, supervisor exit 1 after 32 s, 0 processes left | 2d |
| Late gateway | within the timeout | `GW_DELAY_MS=5000` (scratch edit): `ready`, health 200 `ready` at about 7 s after launch | 2d |
| Backoff, initial, factor, cap | 1000 ms, 2, 30000 ms | delay n = `min(1000 * 2^n, 30000)` | 2e |
| Jitter | 0.2 | six kills, page: 997, 1617, 4245, 9368, 17845 ms; QC rerun: 1053, 2266, 3369, 7107, 16429 ms. Allowed ranges 800 to 1200, 1600 to 2400, 3200 to 4800, 6400 to 9600, 12800 to 19200 ms. All ten values are inside their ranges. | 2e, `qc-2e.toon` |
| Restart budget (window D2) | `maxRestarts` 5 in `restartWindowMs` 300000 | exit 6: `restart budget exhausted: 5 restarts in 300000 ms; no further spawn`, `state error`, supervisor exit 1, no seventh spawn. First kill to `error` about 36.4 s | 2e, `qc-2e.toon` check "kill6_budget" |
| Stable reset | `stableResetMs` 60000 | after 62 s idle the next kill logs `restart 1/5` (972 ms then 1070 ms in the page; 1042 ms in the QC rerun) | 2e, `qc-2e.toon` check "stability_reset_60s" |
| Window pruning after 300 s | `restartWindowMs` | not measured | 2e |
| Exit before ready (port busy) | same budget | page: 1177, 1830, 4642, 7254, 17209 ms, budget gone in 34 s; QC rerun: 943, 1687, 3303, 6511, 13070 ms, exhausted after 26.3 s | 2e, `qc-2e.toon` check "startup_failure_budget" |
| Worst single delay | cap before jitter | up to 36 s by construction (30000 plus 20 percent). Whether it suits the desktop shell: not verified | 2e |
| Graceful stop | `gracefulStopMs` 10000 | `SIGTERM` exit 0 in 0.007 s; frozen gateway: escalation at 10.003 s, tree gone 8 ms later, exit 10.017 s; QC: stopped after 10.07 s, `killed 10017 ms` | 2f, `qc-2f.toon` check "hung_child_sigstop_sigterm" |
| Supervisor `SIGKILL` | none | gateway gone after 0.032 s (page) and 0.06 s (QC) | 2f, `qc-2f.toon` |
| Resident memory | not constrained | supervisor 86912 KB, gateway 96304 KB (`ps rss`) | 2d |
| SEA size | not constrained | macOS arm64 148224928 bytes; Linux arm64 153214000, Linux amd64 153209984 (build in container), cross-built amd64 153062528 bytes | 2c, `docker-2c-verify.toon` |
| Smoke duration | none | 11 of 11 checks: 35.4 s macOS (whole `package` 1 m 7 s), 34.6 s node image arm64, 36.6 s slim arm64, 42.0 s slim amd64 (Rosetta) | 2g |

## Slice findings 2b to 2g

[Back to navigation](#navigation)

The slice pages 2b to 2g were folded into this section and removed. The measured numbers are in the tables above. Each slice ran on macOS arm64, Node 26.13.0, with one service (`api-gateway`), from a clean `mktemp -d` copy of the packaged binary. Every slice also ran `pnpm run build`, `pnpm run test` and `pnpm exec nx run sea-runtime:package --skip-nx-cache` with exit 0, and left no process after `SIGTERM`.

### 2b Dispatcher and service registry

- `libs/service-registry` holds `ServiceDefinition` (`id`, `entry`, `dependsOn`, `enabled`), the closed registry schema, the services asset schema and `dispatch()`. It imports only `zod` and `node:util`. Every literal (the `service` flag, exit code `2`, the `services.json` asset name) is a default of `dispatcherConfigSchema`.
- No argument starts the supervisor. `--service <id>` starts one registered service. Anything else exits 2. The selector reads no `process.env` and grants no privilege.
- Packaged binary, exit 2 for each of `--service nope` (`unknown service "nope"; registered: api-gateway`), `--service`, `--service=`, `--service a --service b` and `--service sea-runtime`. No argument serves `GET /` 200, `GET /api/health` 200, `GET /api/nope` 404.
- A reported exit 124 for the bad selectors was a false positive of the shell: in zsh an unquoted variable holding `--service nope` is passed as one argument, so the binary started the supervisor. Pass the selectors as an argument array.
- AC-31 dry run in a scratch copy: a renamed copy of `apps/api-gateway` as `apps/auth-ms` plus `pnpm --filter sea-runtime add auth-ms@workspace:*` is the whole registration. `--service nope` then listed `registered: api-gateway, auth-ms`, and `apps/desktop` was untouched. The copy was deleted.
- `pnpm add` first moved `zod` 4.6.6 to 4.6.7 in `pnpm-lock.yaml`; it was reverted by hand. `compile-sea.ts` imports the built library, so `pnpm --filter sea-runtime build` runs first (the Nx `^build` dependency covers it).
- Not verified: `sea-runtime` rejected as a service id is a proposal, not checked against the SRS. `dependsOn` and `enabled` are validated, and nothing consumed them in this slice.

### 2c Assembler driven by the registry

- `tools/scripts/compile-sea.ts` loads the built library, builds the registry from the `sea-runtime` workspace dependencies, validates it (unique ids, known dependencies, every entrypoint exists) and validates `services.json` before writing it. A workspace dependency with a built `main` and no `dist/main.js` or web output counts as a library.
- The SEA baseline is a Zod default (`ASSEMBLER_CONFIG`): `mainFormat: "module"`, `useVfs: false`, `useSnapshot: false`, `execArgvExtension: "none"`, service entry `dist/main.js`. `useCodeCache` is on only when the host and target triples are equal (REQ-SEA-03). The build log has no `postject` line.
- Cross build: `--target <triple> --executable <node binary of the target>`, code cache off, macOS ad-hoc signature only for a macOS target built on macOS. A different target with no `--executable` exits 1, and so does `--executable` on a native build.
- Invalidation proof (REQ-BUILD-04), by the `sea-app.mjs` bundle hash (`package` is never cached): baseline `a56186d3b190d94d`; no change, same; `'ok'` changed to `'okk'` in `health.controller.ts`, `0b64b2993176c588`; reverted, `a56186d3b190d94d`; `auth-ms` added, `c01e74b964fd20f0` and `services.json` lists `api-gateway`, `auth-ms`. An appended comment does not change the hash (the minifier drops it). With `apps/auth-ms/dist/main.js` removed the script exits 1 with `auth-ms: neither a service ... nor a library ... run the auth-ms build target first`, before any `build-sea` line.
- The `package` inputs are `default`, `^default`, `tools/scripts/compile-sea.ts` and `tools/rspack/**/*`.
- Size and reproducibility are in the measured table. The largest embedded asset is `web/main-IYRPS55C.js`, 223950 bytes. The `node:sea` asset limits (R-04) are not tested.
- `nx run-many -t build --skip-nx-cache` without `--exclude=lan-solution-template` exits 1: the root project has no `build` script (same on the base commit; the root `build` script uses the exclude).
- Not verified: the cause of `Warning: Code cache data rejected.` on amd64 under emulation (the hypothesis, V8 rejecting a cache whose CPU feature hash differs, is unverified), a real cross build with a target Node, Windows, and bundling more than one real Nest service.

### 2d Readiness, logs and aggregate state

- Control messages are Zod schemas in `libs/service-registry` (`control-channel.ts`): `ready` (child to supervisor), `state` and `shutdown` (supervisor to child). Services are spawned with `stdio: ['inherit', 'pipe', 'pipe', 'ipc']` and `serialization: 'advanced'`. The IPC channel stays open after the web bundle arrives.
- The gateway sends `ready` after `app.listen` resolves. With no IPC channel (standalone `node dist/main`) it sets its own state to `ready` after listen. The gateway hostname is the literal `127.0.0.1`; `lsof` shows it listening only there.
- `aggregateState` is a pure function: `stopping` wins; a failed service with no ready one is `error`, with a ready one `degraded`; all ready is `ready`; otherwise `starting`. `error` makes the supervisor stop the others and exit 1. A service that exits or misses the timeout is `failed`. `startupOrder` orders ids by `dependsOn`; the services asset lists ids only, so the order equals the registry order.
- Child output is re-emitted as `[<id>] <line>`, supervisor lines as `[supervisor] <line>`, and Nest's own supervisor logger is off. Each state change prints one unprefixed JSON line on the supervisor stdout (`{"kind":"state","state":"ready"}`); this is a design for POC-5, not verified against Tauri. Node `ExperimentalWarning` lines carry no prefix.
- `/api/health` returns `{"status":"<aggregate state>"}` with HTTP 200. It changed from `{"status":"ok"}`; nothing else read it. The gateway answers no request while `starting`, because it does not listen yet.
- A gateway whose promise never settles and keeps no timer exits 0 on its own; the supervisor then reports `error`. The 10 s web receive timeout starts at gateway boot and ends when the bundle arrives; a supervisor that delays the send past 10 s is not verified.
- Not verified: two services, dependency order and `degraded` in a real run, Windows and Linux runs, the stdout JSON line against a real Tauri sidecar (POC-5), and whether `/api/health` may expose more than the state (POC-7).

### 2e Bounded restart

- `ServiceLifecycle` (`apps/sea-runtime/src/supervisor/service-lifecycle.ts`) owns spawn, exit handling, the readiness timer and the restart budget of one service. The supervisor builds the child with `spawn(process.execPath, args, { shell: false })` and aggregates statuses. Random source and clock are constructor parameters.
- Policy defaults in `SUPERVISOR_CONFIG`: `backoffInitialMs` 1000, `backoffFactor` 2, `backoffMaxMs` 30000, `jitterRatio` 0.2, `maxRestarts` 5, `restartWindowMs` 300000, `stableResetMs` 60000. Delay n is `min(1000 * 2^n, 30000)`, then plus or minus 20 percent, so the last delay can reach 36 s (an assumption, not decided by the SRS).
- On an exit that is not a requested stop: after 60 s or more of uptime the counter and window clear; restarts older than 300 s leave the window; with 5 restarts in the window the service becomes `failed` and nothing is spawned. The new status `restarting` maps to aggregate `degraded`, which also appears when no service was ever ready. A readiness timeout now kills the child with `SIGKILL` and counts against the same budget. A respawn sends the web bundle again from the supervisor memory.
- Six `kill -9` in a row: restart delays 997, 1617, 4245, 9368, 17845 ms, then `restart budget exhausted: 5 restarts in 300000 ms; no further spawn`, `state error`, supervisor exit 1, no seventh spawn, about 36.4 s in total. After every restart `GET /api/health` returned `{"status":"ready"}` with a new pid, and the new pid ran the same file as the supervisor. After 62 s idle the next kill logged `restart 1/5 in 1070 ms`. A requested stop during a pending restart (`restart 1/5 in 814 ms`) left no `spawned` line, exit 0, 0 processes.
- Exit before ready (a scratch socket held `127.0.0.1:3000`): delays 1177, 1830, 4642, 7254, 17209 ms, then `error`; the budget burns in 34 s. The user message for it is POC-5 (REQ-DESK-05).
- Not verified: Debian bookworm restarts, two services, descendants of a `SIGKILL`ed service (2f), the window pruning after 300 s, and whether the 36 s worst case suits the desktop shell. `aggregateState` is exported, so a consumer that matched on the old status union must handle `restarting`.

### 2f Coordinated shutdown

- `stopTree` (`apps/sea-runtime/src/supervisor/process-tree.ts`): the supervisor sets `stopping`, then for each service in reverse startup order sends `{kind: 'shutdown'}` over IPC, waits `gracefulStopMs` (10000), then kills the process tree; after a clean exit it still sweeps descendants. `windowsKillCommand` (`taskkill`) is a default of `SUPERVISOR_CONFIG`.
- POSIX children are spawned with `detached: true`, so each leads a process group and `process.kill(-pid, 'SIGKILL')` reaches descendants. Side effect: the terminal `Ctrl+C` no longer reaches the child; the supervisor receives `SIGINT` and routes it. Windows uses `taskkill /pid <pid> /T /F` with no `detached`: written, not verified (REQ-TEST-09).
- The gateway handles `shutdown` (`app.close()`, log `app.close() completed`, exit 0) and `disconnect` as a stop. A standalone run has no IPC channel and registers neither handler.
- `SIGTERM` and `SIGINT` both exit 0 in 0.007 s with no process left (closes the "SIGINT not observed on macOS" item of POC-1c). Log offsets for `SIGTERM`: `received SIGTERM; stopping 1 service(s)`, `state stopping`, `shutdown sent to service "api-gateway"` at +0.001 s, `app.close() completed` at +0.002 s, exited 4 ms after shutdown.
- Frozen gateway (`SIGSTOP`, then `SIGTERM`): `did not exit within 10000 ms; killing its process tree` at +10.003 s, killed at +10.011 s. Scratch children that spawn `sleep 300` (through the real `stopTree`): a child that exits on `shutdown` left no grandchild after 0.3 s; one that ignores it was killed with its grandchild at 10.012 s.
- `SIGKILL` of the supervisor: the gateway got `disconnect`, ran `app.close()` and was gone after 0.032 s.
- Quit contract for Tauri (text only, not verified): POSIX, the shell sends `SIGTERM` to the supervisor and waits for its exit. Windows has no `SIGTERM` for a console-less child; a control message or a closed stdin is open for POC-5 and POC-8 (REQ-DESK-02).
- Windows is `blocked-by-environment` (D3). Unverified points: the `taskkill` flags, `detached` staying off, and IPC `disconnect` firing when the supervisor is killed.
- Not verified: Debian bookworm, two services and the reverse-order wait, a real gateway that ignores `shutdown`, `app.close()` blocked by keep-alive connections, and a sweep of descendants after a crash exit. A force kill after 10 s can cut a SQLite write once persistence exists; pid reuse is not measured.

### 2g Real-binary smoke and Linux run

- `tools/scripts/smoke-sea.ts` runs the packaged binary as a post-step of the `sea-runtime` `package` target (D5), tagged `@app`; the root order `securityCheck`, `build`, `test`, `package` is unchanged. `test` still has no `@app` consumer, so `pnpm test -- --filter @app` selects nothing until POC-4 (REQ-TEST-03, AC-34).
- Checks: 1 artifacts (exactly one file, not named `node`, REQ-RUNTIME-08); 2 port 3000 free; 3 the five bad selectors exit 2; 4 no argument reaches `ready` (AC-28); 5 supervisor and child run the same executable and argv[0] is the artifact (AC-29); 6 `GET /api/health` 200 `ready`, `GET /` 200, `GET /api/nope` 404; 7 `SIGKILL` of the child gives a new pid and `ready`; 8 `SIGTERM` exit 0, every pid gone, port free; 9 restart budget (6 spawns, `state error`, exit 1, no pid left). Numbers and state words come from the built `service-registry` and the gateway schema default.
- Result: 11 of 11 on macOS arm64, `node:26.13.0-bookworm` arm64, `debian:bookworm-slim` arm64 and amd64 (Rosetta, cross-built binary); durations are in the measured table. The slim images need `libatomic1`: without it the binary exits 127 with `error while loading shared libraries: libatomic.so.1: cannot open shared object file: No such file or directory`; the deb and rpm `depends` stay with POC-5.
- Breaking the gateway route in a throwaway copy (`@Controller('healthz')`) made `package` exit 1 at `FAIL @app no arguments: supervisor ready: /api/health ready: not reached within 45000 ms`.
- Rosetta: `/proc/<pid>/exe` of every process is `/run/rosetta/rosetta` and `realpath` of it fails, so check 5 compares `exe` between supervisor and child and pins the binary with argv[0].
- The Linux request table repeated only the three smoke requests; the wider POC-1f table is not verified. Windows: documented command `node tools/scripts/compile-sea.ts sea-runtime` then `node tools/scripts/smoke-sea.ts`, not executed (D3).
- Risks: the fixed port 3000 fails check 2 on a busy host; check 9 adds about 30 s to every `package`; timeouts are the configured waits plus 15 s. Not verified: native amd64 hardware, macOS-to-Linux cross build, distributions other than Debian bookworm, the Tauri installer part of REQ-RUNTIME-08.

---

## OS and architecture matrix

| OS | Architecture | Status | Evidence |
|---|---|---|---|
| macOS 27.2 (host) | arm64 | verified | all slices; 2g 11 of 11 checks |
| Linux, Debian GNU/Linux 13 (trixie), `node:26-trixie`, privileged systemd container | arm64 | verified in Docker, container, not a real host (2a only: launchd and systemd cwd) | [2a](POC-02a-launcher-cwd.md#results) |
| Linux, `node:26.13.0-bookworm` and `debian:bookworm-slim` | arm64 | verified in Docker (`libatomic1` installed on the slim image) | 2g, `docker-2c-verify.toon` item C |
| Linux, `debian:bookworm-slim` | amd64 | verified in Docker under Rosetta, binary cross-built on Linux arm64; real x64 hardware not verified | 2g, `docker-2c-verify.toon` items C and D |
| Linux, real host | any | not verified | none |
| macOS to Linux cross build | any | not verified (the cross build ran on a Linux arm64 container) | `docker-2c-verify.toon` item D |
| Windows | any | `blocked-by-environment` (decision D3). Not verified. No claim of support | 2f, 2g |

## Acceptance criteria

| AC | Scope in POC-2 | Result | Evidence |
|---|---|---|---|
| [AC-11](../requirements/11-nx-quality-testing.md) | partial: no Node on the host | verified in `debian:bookworm-slim` arm64 and amd64 only after `libatomic1` is installed. The bare slim image exits 127: `error while loading shared libraries: libatomic.so.1: cannot open shared object file: No such file or directory`. `ldd` lists `libatomic.so.1` as a direct need on both architectures. Other distributions: not verified | 2g, `docker-2c-verify.toon` item C, 2c (macOS: one file, no `node` on `PATH`, `qc-2c.toon` checks 5 to 8) |
| [AC-28](../requirements/11-nx-quality-testing.md) | supervisor mode and second process | verified on macOS arm64, Linux arm64 and amd64 (Rosetta) by smoke checks 4 and 6 | 2g |
| [AC-29](../requirements/11-nx-quality-testing.md) | same executable, never `node` from `PATH` | verified on macOS (`ps` comm) and Linux (`/proc/<pid>/exe`). Under Rosetta `/proc/<pid>/exe` is `/run/rosetta/rosetta` for every process, so only argv[0] is meaningful there. 2e: `ps -o comm=` of the new pid equals the supervisor | 2g, 2e, `qc-2e.toon` check "same_executable" |
| [AC-30](../requirements/11-nx-quality-testing.md) | host OS only, others pending | verified on macOS arm64: no orphan after `SIGTERM`, `SIGINT`, frozen child and supervisor `SIGKILL`. Linux: smoke check 8 (`SIGTERM`, every pid gone) passed on arm64 and amd64. A real grandchild and a `ps` dump on Linux: not executed. Windows: not verified | 2f, 2g, `qc-2f.toon` |
| [AC-31](../requirements/11-nx-quality-testing.md) | registry design only | verified as design. Dry run in a scratch copy: a renamed copy of `api-gateway` as `auth-ms` appeared in `--service nope` output; a `nest new` service `billing` was bundled and ran in a Linux arm64 container | 2b, `docker-2c-verify.toon` item A |

## Inherited items from POC-1

Final status of each inherited item. The plan page that listed them was removed.

| Inherited item | Final status | Evidence or next owner |
|---|---|---|
| Linux SEA needs `libatomic.so.1`; amd64 untested | closed: confirmed by `ldd` and by exit 127 on both architectures; `libatomic1` installs it. The deb and rpm `depends` stay with POC-5 (see pending item 5) | 2g, `docker-2c-verify.toon` item C |
| `Warning: Code cache data rejected.` on amd64 under emulation | narrowed, not closed: appears on amd64 under Rosetta with code cache on, not on arm64, not with `useCodeCache` false, not in the cross-built binary. V8 mechanism: not verified | `docker-2c-verify.toon` item B; pending item 4 |
| Supervisor restart on macOS not observed | closed | 2e |
| `SIGINT` on macOS not observed | closed | 2f |
| Children stopped by signal only, no IPC and no timeout | closed on macOS and Linux smoke; Windows not verified | 2f |
| cwd under systemd and launchd | closed for launchd user agent and systemd system unit (container); systemd user unit not verified | [2a](POC-02a-launcher-cwd.md#results) |
| Windows binaries and process tree | open, D3; POC-8 | pending item 1 |
| Sidecar not wired in `apps/desktop` | open; POC-5 | none |
| CSP, WebView2 minimum, Linux Tauri builds, identifier, `@tauri-apps/cli` pin | open; POC-5 (identifier and WebView2 also POC-8) | none |
| Unknown paths return the index with 200 | open; POC-4 | none |
| Phone width, keyboard and focus, Lighthouse | open; POC-4 | none |
| Test filter has no consumer | open; POC-4. The smoke runs in `package`, so `pnpm test -- --filter @app` selects nothing | 2g |
| `test:static` does no lint or format | open; POC-4 or a chore branch | none |
| `tsc --noEmit` gap of the rspack build | closed in 1e for `sea-runtime`; the build itself does no type check | plan page, removed |
| `package` never cached; binary not reproducible | recorded: two packages of one tree gave the same bundle hash and different binary hashes (`1c930d19f8c14f7a`, `9c5967bb56a8561e`); reproducibility is POC-9 | 2c |
| `nx run-many -t package` alone skips `securityCheck` | open; POC-9 | none |
| Node 26 compatibility of Nest, Angular, Tauri, Zod | not verified as a claim; each slice ran on Node 26.13.0 without a reported incompatibility | slice pages |
| Angular runtime 22.2.4 against 22.2.5; `esbuild` in the lockfile | open; outside POC-2 | [POC-1 result](POC-01-Result.md) |
| Gateway keeps a full copy of the web bundle; memory not measured | measured once: gateway 96304 KB resident, supervisor 86912 KB | 2d |
| Fixed 10 s web receive timeout; slow start | partly measured: a 5 s delay after the receive did not touch it. A supervisor that delays the send past 10 s: not verified | 2d |
| Requirement text naming `ServeStaticModule`, `--web-root`, temp extraction | reviewed, see [Requirement text review](#requirement-text-review) | this page |
| Only macOS arm64 tested for 1f | partly closed: `GET /`, `GET /api/health`, `GET /api/nope` on Linux arm64 and amd64. The wider 1f table was not repeated | 2g |

## Pending items: inherited and new

"Phase" is the proposed owner. It is a proposal unless it says decided. The human decides.

| # | Item | Origin | State | Phase |
|---|---|---|---|---|
| 1 | Windows halted (D3): process tree, `taskkill /T`, SEA run, the smoke at check 5 (`unsupported platform win32`), IPC `disconnect` when the supervisor dies. The human tests it on his Windows computer on Monday; a VMware VM there also serves item 9 | inherited, decision D3 | `blocked-by-environment`; not verified | decided: human on Monday, then POC-8 ([OQ7](../roadmap/PROPOSAL.md#open-questions)); the quit contract for Windows is POC-5 |
| 2 | `/api/health` is unreachable while the `api-gateway` restarts. The endpoint lives in the child. `degraded` is visible only in the supervisor stdout JSON line. QC: `GET /api/health` got no response (HTTP 000) in every gap between kills. Future option: serve the health from the supervisor. Decision for the human | new, `qc-2e.toon` check "health_between_kills" (fail) | open; not decided | human decision; until then POC-5 reads the stdout JSON state (design, not verified against Tauri) |
| 3 | Real orphaned grandchild and a `ps` before and after dump on Linux not executed. The real gateway has no grandchild; the grandchild proofs used scratch scripts on macOS. Debian `--init`, `Z` versus `S` state: not verified | new, `qc-2f.toon` checks "grandchild_scratch_gateway", "linux_docker_init", "ps_before_after_arm64" | not verified | next Linux Docker run; proposed POC-8 platform matrix |
| 4 | `Code cache data rejected.` only under Rosetta amd64. Real x64 hardware and the V8 reason: not verified. Workaround proven: code cache off (the cross build already does this) | inherited, `docker-2c-verify.toon` item B | open | proposed POC-8 (real x64) or POC-9 (CI runner) |
| 5 | `libatomic1` confirmed by `ldd` on arm64 and amd64 and by AC-11: the bare `debian:bookworm-slim` image fails with exit 127. POC-5 must install the built deb and rpm on a clean image to prove the `depends` | inherited, closed here, `docker-2c-verify.toon` item C | confirmed; installer proof not verified | POC-5 |
| 6 | Cross build proved only from Linux arm64 (`--target` with `--executable`, code cache off). macOS to Linux: not verified. Native amd64 build: not run (the install under emulation exceeds the 5 min limit) | new, `docker-2c-verify.toon` item D, 2g | open | proposed POC-9 |
| 7 | Binary not reproducible; `package` not cached | inherited | recorded | POC-9 |
| 8 | The smoke adds about 30 s to every `package` run: the sum of the backoff delays in check 9 (27 s of 35.4 s on macOS) | new, 2g | accepted by D5; not decided if shortened | open; revisit in POC-9 when CI time matters |
| 9 | systemd user unit not verified in 2a: `Failed to connect to user scope bus via local transport` (exit 1; the image has no `dbus-user-session`). Real Linux host: not verified | new, [2a](POC-02a-launcher-cwd.md#results), decision D4 | not verified | the Monday VMware VM; POC-8 |
| 10 | Execution root for POC-3. The cwd is `/` unless the operator sets `WorkingDirectory`, so it never anchors the root. Recommendation: precedence `--root`, `APP_HOME`, a marker next to the executable (directory of `process.execPath` in a SEA), dev anchor, OS default | new, [2a](POC-02a-launcher-cwd.md#decision-for-poc-3), decision 11 | recommendation, not decided here | POC-3 paths library |
| 11 | The health body changed: `{"status":"ok"}` before 2d, now `{"status":"<aggregate state>"}`, HTTP 200. Nothing else in the repository reads it; any client matching the literal `ok` must change | new, 2d | recorded | POC-4 and POC-5 consumers; POC-7 decides what else the endpoint may expose |
| 12 | Two services, dependency order and `degraded` with one service ready and another restarting: not run. `startupOrder` is pure and not consumed with dependencies (the services asset lists ids only) | new, 2d, 2e | not verified | the first real second service; no fake `auth-ms` (no-go) |
| 13 | A crash exit does not sweep the dead child's descendants; only the stop sequence does. Pid reuse window after the post-exit tree kill: not measured | new, 2f | open | POC-3 or a later hardening slice, not decided |
| 14 | A force-kill after 10 s can cut a SQLite write | new, 2f | open | POC-3: re-measure `gracefulStopMs` once SQLite exists |
| 15 | Fixed port 3000: a busy host fails smoke check 2 and the gateway cannot bind (2e: budget burns in 26 to 34 s) | new, 2g | open | POC-3 configuration; the user message is POC-5 ([REQ-DESK-05](../requirements/09-desktop-tauri.md)) |
| 16 | Quit contract for Tauri: POSIX `SIGTERM` to the supervisor; Windows needs a control message or closed stdin, which the supervisor does not read | new, 2f | text only, not verified | POC-5 and POC-8 |
| 17 | Distributions other than Debian bookworm; the wider 1f request table on Linux | inherited | not verified | POC-8 and POC-4 |

## Files and the command that wrote them

Full rows with reasons are in each slice page. "manual" means no CLI writes the file.

| Slice | File or group | Written by |
|---|---|---|
| 2a | `docs/results/POC-02a-launcher-cwd.md`; launchd plist and systemd units (scratch, outside the repository) | manual |
| 2b | `libs/service-registry/package.json` | `pnpm init`, then `pnpm pkg set` |
| 2b | `libs/service-registry/tsconfig.json` | `pnpm exec tsc --init`, then one manual edit (`"types": ["node"]`) |
| 2b | `libs/service-registry` dependencies; `apps/sea-runtime/package.json`, `pnpm-lock.yaml` | `pnpm --filter service-registry add zod@catalog:` and `add -D @types/node@24.19.2`; `pnpm --filter sea-runtime add service-registry@workspace:*` |
| 2b | `libs/service-registry/src/*.ts`, `supervisor.service.ts`, `tools/scripts/compile-sea.ts` | manual (edit of CLI-generated files where they existed) |
| 2c | `apps/sea-runtime/package.json` (`nx.targets.package.inputs`) | `pnpm pkg set --json` run in `apps/sea-runtime` |
| 2c | `assembler-config.ts`, `index.ts`, `compile-sea.ts` | manual |
| 2d | `apps/api-gateway/package.json` dependency | `pnpm --filter api-gateway add 'service-registry@workspace:*'` |
| 2d | `apps/api-gateway/package.json` (`nx.targets.build.dependsOn`) | `pnpm pkg set --json 'nx.targets.build.dependsOn=["^build"]'` |
| 2d | `pnpm-lock.yaml` | `pnpm` (three lines) |
| 2d | `control-channel.ts`, `supervisor-config.ts`, `startup-order.ts`, `aggregate-state.ts`, `log-lines.ts`, `health-state.ts`, edits in `supervisor.service.ts`, `main.ts`, `health.controller.ts`, `app.module.ts`, `web-bundle.ts` | manual |
| 2e | `service-lifecycle.ts`, edits in `supervisor.service.ts`, `supervisor-config.ts`, `aggregate-state.ts` | manual |
| 2e follow-up | `states.ts` and edits in seven files (commit `ef5c429`) | manual; the commit message is the source (8 files, +53 -23) |
| 2f | `process-tree.ts`, edits in `supervisor.service.ts`, `api-gateway/src/main.ts`, `supervisor-config.ts`, `control-channel.ts` | manual |
| 2g | `tools/scripts/smoke-sea.ts`, edits in `log-lines.ts`, `supervisor.service.ts` | manual |
| 2g | `apps/sea-runtime/package.json` (`nx.targets.package.options.command`, `inputs`) | `pnpm pkg set` |
| 2h | `docs/results/POC-02-Result.md`, `docs/architecture/adr/ADR-002-single-sea-portability.md`, edits in `docs/backlog/*.md` and `docs/roadmap/PROPOSAL.md` | manual: no CLI writes these pages |
| every slice | `docs/meta.toon` | regeneration command in [Metadata block v1](../standards/README.md#metadata-block-v1) |

No slice added a `*.spec.ts` file ([REQ-TEST-01](../requirements/11-nx-quality-testing.md)): 2b, 2c, 2e, 2f and 2g pages and QC checks report 0.

## Deviations

- **V1. One branch and one draft PR for POC-2.** Decision D1 supersedes the one-PR-per-slice plan. Source: [decisions](#human-decisions-d1-to-d5).
- **V2. Smoke in `package`, not `test`.** Decision D5. `pnpm test -- --filter @app` selects nothing until POC-4. Source: 2g.
- **V3. Windows halted.** Decision D3. Code for the Windows branch of shutdown (`taskkill /pid <pid> /T /F`, no `detached`) is written and not verified.
- **V4. Systemd evidence from a container.** Decision D4. Labelled "container, not a real host".
- **V5. Health body changed.** `{"status":"ok"}` became `{"status":"<aggregate state>"}` in 2d. Source: 2d.
- **V6. `detached: true` on POSIX.** Each child leads its own process group so `process.kill(-pid, 'SIGKILL')` reaches descendants. Side effect: `Ctrl+C` in a terminal no longer reaches the child; the supervisor routes it. Source: 2f.
- **V7. A readiness timeout now kills the child with `SIGKILL`** (2e). Before 2e it only marked the child failed. Source: 2e.
- **V8. Lockfile bump reverted in 2b.** `pnpm add` bumped `zod` 4.6.6 to 4.6.7 for two transitive entries; reverted by hand in `ec90de9`. `pnpm install --frozen-lockfile` exits 0. Source: 2b, `qc-2b-rerun.toon`.
- **Shell false positive in 2b QC.** An unquoted zsh variable holding `--service nope` is passed as one argument, so the binary started the supervisor and the check read exit 124. Re-run with an argument array: exit 2 in all cases. Source: 2b.

## Requirement text review

Task of slice 2h: record each place that still names `ServeStaticModule`, `--web-root` or the temp extraction. No requirement file was edited. The SRS owner decides.

| Place | Text | State |
|---|---|---|
| [06-web-gateway-https-pwa.md](../requirements/06-web-gateway-https-pwa.md) line 97 (REQ-NET-01) | premise `NodeAdapter` with `ServeStaticModule` | already annotated "not verified" in the same entry |
| [06-web-gateway-https-pwa.md](../requirements/06-web-gateway-https-pwa.md) lines 99 and 101 | "Replaces the `ServeStaticModule` + `--web-root` design of human decision 17" and "Replaces the extraction to a directory of human decision 17" | annotated; "Not verified against the SRS owner" |
| [10-node-sea-distribution.md](../requirements/10-node-sea-distribution.md) line 49 (REQ-SEA-04) | "Human decision 17 (extraction and `--web-root`) is replaced by POC-1f" | annotated; "Not verified against the SRS owner" |
| [amendments-2026-10-30.md](../requirements/amendments-2026-10-30.md) line 60 | `NodeAdapter` + `ServeStaticModule` premise marked `not verified`; superseded by POC-1f | annotated |
| [11-nx-quality-testing.md](../requirements/11-nx-quality-testing.md) line 463 (AC-16) | "replaces the `ServeStaticModule` cache of POC-1f" | annotated |

The Decision Log item 17 in [PROPOSAL](../roadmap/PROPOSAL.md#decision-log) keeps the old design with "Superseded by POC-1f" notes. The SRS owner has not confirmed the replacement: not verified.

## Not verified

- Windows, all of it (decision D3).
- Real Linux host; systemd user unit; any distribution other than Debian bookworm and trixie (2a only).
- Real x64 hardware; macOS to Linux cross build; native amd64 build.
- Two or more services at once, dependency order, `degraded` with two services.
- A real grandchild process of the gateway and a `ps` dump on Linux; Debian `--init`.
- The Tauri side of the stdout JSON state line, the quit contract and the installer part of [REQ-RUNTIME-08](../requirements/09-desktop-tauri.md) (POC-5). The smoke is not AC-18 or AC-20 evidence.
- The window pruning after 300 s; the supervisor delaying the web bundle past 10 s; an `app.close()` blocked by keep-alive connections.
- The V8 reason for the code cache rejection.
- OQ11 in [PROPOSAL](../roadmap/PROPOSAL.md#open-questions) still reads "decided (human decision, POC-2 D2) ... measured values still to report". Updating it needs the human.
