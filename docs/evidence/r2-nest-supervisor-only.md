# R2 E3b: Nest only in the supervisor role

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T10, addendum "wave 2 follow-ups"). Spike: `tools/spikes/r2-nest-supervisor-only/`. Reuses by reference, unedited: `tools/spikes/r1-js-services/build.sh` and its bundles, `tools/spikes/r2-nest-runtime/nest-runtime.ts` (V1) and `measure.sh` (copied). Nothing under `apps/`, `libs/` or the other spikes changed. Memory and behavior only, no timing claims (the restart "ms" column is a 20 ms `/proc` poll, not a measurement of speed).

## What was run

- `bash tools/spikes/r2-nest-supervisor-only/run.sh /tmp/r2sup-results`: builds in a scratch directory, then one container at a time (foreground `docker run`, nothing concurrent, no `cp -al`; each variant has its own real copy of the runtime and services): `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh <v0|v1|v2> <1|2|3>`. 9 containers. Every `RESULT/KILL/EXIT` line was printed by the script and read in full (all 27 lines have numbers).
- `bash tools/spikes/r2-nest-supervisor-only/run-v3.sh /tmp/r2sup-results`: a follow-up variant added after v2 missed the criterion (see below), 3 containers, same method.
- Variants:
  - v0: r1 bare runtime (no Nest), unchanged r1 build.
  - v1: E3 runtime, `createApplicationContext` in the supervisor AND in every child (`nest-runtime.ts` of r2-nest-runtime, unchanged).
  - v2: `runtime.ts`: the role is decided from argv; no argument = `await import('./supervisor.ts')` (the only file that imports `reflect-metadata` and Nest; same providers as v1: RoleLoader-less `ChildRegistry`, `RestartBudget` 5 per 60 s, `Spawner`, `SupervisorService`); `--service <id>` = plain `import(<dir>/services/<id>.js)`, no Nest context. Compiled with the same flags as v1 (`--compile --target=bun-linux-arm64 --tsconfig-override apps/api-gateway/tsconfig.json --format=esm --minify-syntax --minify-whitespace` plus the ADR-001 R1 externals). The binary still contains Nest. (After the runs the lazy import specifier `./supervisor.ts` became `./supervisor.js` to satisfy `spikes:test:types`; recompiled, same binary size 111,201,272, not re-measured.)
  - v3 (follow-up): `runtime-v3.ts` has no Nest at all; the supervisor role does `import(<dir>/services/supervisor.js)`, a `bun build --target=bun` bundle of `supervisor.ts` (1,911,158 bytes) like the gateway bundle.
- `measure.sh` (copy of r2-nest-runtime's): starts `./runtime`, polls `/api/health` over `/dev/tcp`, 5 s later again, reads `Pss`/`Rss` from `/proc/<pid>/smaps_rollup` of the supervisor, gateway and extension host, SIGKILLs the extension host, polls `/proc` for a new `--service extension-host` pid, health again, SIGTERM to the supervisor.

`/api/health` was `HTTP/1.1 200 OK` in 12 of 12 runs at both polls and after the kill.

## Numbers (kB PSS, all runs)

| variant | metric | run 1 | run 2 | run 3 | median |
|---|---|---|---|---|---|
| v0 | supervisor | 8,029 | 8,038 | 8,034 | 8,034 (7.8 MB) |
| v0 | gateway | 62,768 | 62,877 | 62,734 | 62,768 |
| v0 | extension host | 12,363 | 12,442 | 12,437 | 12,437 (12.1 MB) |
| v0 | total (3 processes) | 83,160 | 83,359 | 83,204 | 83,204 (81.3 MB) |
| v1 | supervisor | 23,145 | 23,077 | 23,065 | 23,077 (22.5 MB) |
| v1 | gateway | 64,703 | 65,480 | 65,733 | 65,480 |
| v1 | extension host | 33,364 | 33,109 | 33,035 | 33,109 (32.3 MB) |
| v1 | total | 121,210 | 121,666 | 121,833 | 121,666 (118.8 MB) |
| v2 | supervisor | 23,066 | 23,117 | 23,073 | 23,073 (22.5 MB) |
| v2 | gateway | 63,474 | 64,511 | 63,508 | 63,508 |
| v2 | extension host | 23,854 | 23,747 | 23,809 | 23,809 (23.3 MB) |
| v2 | total | 110,394 | 111,375 | 110,388 | 110,394 (107.8 MB) |
| v3 | supervisor | 25,378 | 25,360 | 25,373 | 25,373 (24.8 MB) |
| v3 | gateway | 63,268 | 62,937 | 63,050 | 63,050 |
| v3 | extension host | 12,464 | 12,532 | 12,573 | 12,532 (12.2 MB) |
| v3 | total | 101,112 | 100,828 | 100,995 | 100,995 (98.6 MB) |

Total RSS (kB): v0 122,576 / 122,736 / 122,516; v1 173,464 / 173,908 / 173,800; v2 156,884 / 157,920 / 156,944; v3 140,904 / 140,488 / 140,620.

Sizes: v0 `runtime` 109,300,728 bytes; v1 and v2 111,201,272 (+1.9 MB, Nest compiled in); v3 `runtime` 109,300,728 plus `services/supervisor.js` 1,911,158. Service bundles identical in all variants (`gateway.js` 2,657,546, `migrate.js` 2,140,939, `extension-host.js` 389).

Kill of the extension host (SIGKILL), 3 runs each:

| variant | result |
|---|---|
| v0 | not restarted in 3 of 3 (14.1, 14.0, 14.4 s poll limit); the supervisor exits 1 at SIGTERM (3 of 3); gateway health 200 |
| v1 | restarted 3 of 3 (new pid, ready, pong), health 200, SIGTERM exit 0 |
| v2 | restarted 3 of 3, health 200, SIGTERM exit 0 |
| v3 | restarted 3 of 3, health 200, SIGTERM exit 0 |

The values for v0 and v1 here (total 83.2 and 121.7 MB) are within about 1.5% of the E3 evidence (80.3 and 118.2 MB median; the v0 run 2 outlier of that run did not repeat).

## Verdict against the criterion

Criterion (addendum): PASS if the extension host child drops to about 12 MB and the total to about 95 MB or less; if not, explain with a measurement.

- v2 (the variant the addendum describes, two roles decided from argv, Nest inside the binary): NO. Extension host 23.8 MB (v1 33.1, v0 12.4) and total 110.4 MB (v1 121.7, v0 83.2). Role-by-argv removed the Nest context of the child (-9.3 MB) but not the other 11.4 MB, and the total still misses 95 MB by 15 MB.
- Measurement that explains it: v3, the same code with Nest removed from the binary (supervisor loaded from `services/supervisor.js`), gives the child 12.5 MB, so the extra 11.4 MB of v2's child comes from Nest being in the compiled binary, not from creating a context: the lazy `import('./supervisor.ts')` of a compiled single file did not keep Nest out of the child (whether Bun evaluates the module eagerly or maps the larger embedded bundle was not distinguished; not verified).
- v3: child PASS (12.5 vs 12.4 MB, 3 of 3). Total 101.0 MB: NO against "about 95 MB or less" (6 MB over). The shortfall is the supervisor: 25.4 MB in v3 vs 22.5 MB in v1/v2 (Nest loaded from a JS bundle on disk costs 2.9 MB more PSS than the same code compiled into the binary) vs 7.8 MB bare. The supervisor Nest cost (+15 to +17 MB over v0) is the floor of this design in these runs; with it, total = v0 total + about 17.7 MB.
- Restart: v1, v2 and v3 all restart a killed child (9 of 9) and exit 0 on SIGTERM; v0 does not.

Summary: supervisor-only Nest reaches a 12 MB child only when Nest is outside the binary (v3); the total then is 99 MB (101.0 MB in kB terms: 100,995 kB), not 95.

## Not verified

- Why v2's child still carries about 11 MB (eager evaluation of the embedded module vs larger mapped binary); no profiling.
- Where the 15 MB of the supervisor goes (not profiled); whether a smaller supervisor (fewer providers, no `reflect-metadata`) would reach 95 MB total.
- `--bytecode` on supervisor.js or the runtime; load or repeated restarts; budget exhaustion; the real `SupervisorService` policy.
- Real Raspberry hardware; one Docker Desktop linux/arm64 VM; 3 runs per variant, no variance beyond that.
- No timing claim (restart "ms" is a poll granularity).

## Cleanup

- Containers `--rm` (12 run, none left; `docker ps -a` empty). The debian image was absent before and was pulled by the runs; `run.sh` and `run-v3.sh` remove it with `docker rmi` when they pulled it; `docker image ls` afterwards lists only `pgvector/pgvector`. Docker left running.
- Scratch (369 MB for run.sh, about 120 MB for run-v3.sh) removed by the traps. Raw outputs kept outside the repo in `/tmp/r2sup-results` (small text files; to be removed by the owner if `rm -rf` is blocked).
- `df -h /` before run.sh: `460Gi 13Gi used, 33Gi avail, 28%, 487k iused, 348M ifree`; after run.sh: `13Gi, 33Gi avail, 29%, 345M ifree`; after run-v3.sh: `13Gi, 33Gi avail, 29%, 342M ifree`.
