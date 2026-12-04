# R2 E3: runtime binary as a Nest standalone app

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T3, S1-S4, criterion E3 in S3). Spike: `tools/spikes/r2-nest-runtime/`. Nothing under `apps/`, `libs/` or `tools/spikes/r1-js-services/` changed.

## What was run

`bash tools/spikes/r2-nest-runtime/run.sh` (the final run; an earlier run had a bug in my `measure.sh` pid matching, see "Notes on the runs"). It does, in order:

- `build.sh`: runs `tools/spikes/r1-js-services/build.sh <scratch>/v0` unchanged. That gives V0: the r1 bare runtime (109,300,728 bytes) plus `services/{gateway,extension-host,migrate}.js` and `config/config.json`. The services and config are copied to `<scratch>/v1` (same bundles in both variants: the r1 `gateway.js`, `extension-host.js`, `migrate.js`).
- `build.sh`: V1 = `bun build --compile --target=bun-linux-arm64 nest-runtime.ts --tsconfig-override apps/api-gateway/tsconfig.json --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer` (the r1 flags plus the tsconfig override for decorators and the ADR-001 R1 externals), run from a scratch cwd. It compiled at the first attempt, no other external needed: Nest is compiled into the runtime.
- `nest-runtime.ts` (one file, explicit `@Inject`, no decorator metadata): no argument = `NestFactory.createApplicationContext(SupervisorModule)` with `@Injectable` providers `RoleLoader` (`import(<dir of the binary>/services/<id>.js)`), `ChildRegistry`, `RestartBudget` (5 restarts per 60 s), `Spawner` (`Bun.spawn([process.execPath, '--service', id])` with IPC, `ready`/`ping`/`pong` like r1) and `SupervisorService` (`onApplicationBootstrap`: run `migrate` once, then start gateway and extension-host; on child exit restart it while the budget allows; `onModuleDestroy`: send `shutdown`, wait up to 5 s, kill). `--service <id>` = `createApplicationContext(RoleModule)` whose `RoleRunner` calls `RoleLoader.load(id)`; so the children also boot a Nest context before loading their bundle (this is how the spec reads, and it is where the child cost comes from, see below). SIGTERM/SIGINT call `app.close()`.
- `measure.sh <variant> <run>` in `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh <v0|v1> <1|2|3>`: one container per run, 3 runs per variant. Starts `./runtime`, polls `GET /api/health` over bash `/dev/tcp` (first 200, then again after 5 s), reads `Pss` and `Rss` from `/proc/<pid>/smaps_rollup` for the supervisor, the gateway and the extension host, sends SIGKILL to the extension host, polls `/proc` every 20 ms (up to 500 polls) for a new `--service extension-host` pid, checks health again, then SIGTERM to the supervisor.

## Numbers (container linux/arm64, 512 MB, 2 CPUs)

`GET /api/health`: `HTTP/1.1 200 OK` on the first poll and after 5 s, in 6 of 6 runs (V0 and V1), and again after the kill.

Supervisor process alone (kB):

| variant | metric | run 1 | run 2 | run 3 | median |
|---|---|---|---|---|---|
| V0 bare | PSS | 7,874 | 4,223 | 7,823 | 7,823 (7.6 MB) |
| V0 bare | RSS | 18,396 | 8,020 | 18,448 | 18,396 |
| V1 Nest | PSS | 22,838 | 22,817 | 22,788 | 22,817 (22.3 MB) |
| V1 Nest | RSS | 33,960 | 33,936 | 33,904 | 33,936 |

Children and tree (kB):

| variant | metric | run 1 | run 2 | run 3 | median |
|---|---|---|---|---|---|
| V0 | gateway PSS | 62,211 | 45,095 | 62,304 | 62,211 |
| V0 | extension host PSS | 12,301 | 4,135 | 12,133 | 12,133 |
| V0 | total PSS (3 processes) | 82,386 | 53,453 | 82,260 | 82,260 (80.3 MB) |
| V0 | total RSS | 122,268 | 64,764 | 122,612 | 122,268 |
| V1 | gateway PSS | 65,299 | 64,954 | 65,277 | 65,277 |
| V1 | extension host PSS | 32,888 | 32,821 | 33,116 | 32,888 |
| V1 | total PSS (3 processes) | 121,025 | 120,592 | 121,185 | 121,025 (118.2 MB) |
| V1 | total RSS | 173,816 | 173,632 | 174,120 | 173,816 |

Binary size on disk: V0 `runtime` 109,300,728 bytes; V1 `runtime` 111,201,272 bytes (+1,900,544, +1.8 MB). Service bundles identical in both (`gateway.js` 2,657,546, `migrate.js` 2,140,939, `extension-host.js` 389).

SIGKILL of the extension host child:

| variant | run 1 | run 2 | run 3 | result |
|---|---|---|---|---|
| V0 bare (r1 supervisor) | not restarted | not restarted | not restarted | no new extension-host pid in the 500 polls (about 13 s); the gateway kept answering 200; at SIGTERM the supervisor crashed with `error: Subprocess.send() cannot be used after the process has exited.` and exit 1 (3 of 3) |
| V1 Nest | restarted, 33 ms | restarted, 29 ms | restarted, 29 ms | median 29 ms until a new pid appeared in `/proc`; the new host sent `ready` and answered the supervisor `ping` with `pong`; health 200 afterwards; SIGTERM then exited 0 (3 of 3) |

The V1 supervisor log shows `extension-host exited code=137`, `restarting extension-host after code=137`, `extension-host ready pid=84`, `extension-host pong pid=84`. The restart budget (5 per 60 s) was used once. The 29-33 ms is the delay seen by a 20 ms `/proc` poll inside a 2-CPU Linux container on a Mac, not a Raspberry time.

## Comparison with the baselines

- Supervisor PSS: 22.3 MB (V1) vs 7.6 MB (V0 median here; 8.0 MB in r1): Nest in the sidecar costs +15.0 MB PSS (+14,994 kB over the V0 median), 2.9x, and +15.5 MB RSS. Binary +1.8 MB on disk.
- Tree PSS: 118.2 MB (V1) vs 80.3 MB (V0 median here; 82-84 MB in r1): +37.9 MB (+38,765 kB), of which 15.0 MB is the supervisor and 20.8 MB is the extension host (32.9 vs 12.1 MB) and 3.1 MB the gateway (65.3 vs 62.2 MB). The children cost comes from the design above (each child boots a Nest context to run `RoleLoader`), not from the supervisor. A runtime where only the supervisor role loads Nest and the children use a plain loader would not pay it: that variant was not measured.
- Against the 105 MB compiled `api-gateway` baseline (S2): V1 118.2 MB is 13 MB higher, V0 80.3 MB is 25 MB lower.

## Notes on the runs

- V0 run 2 is an outlier in every V0 process (supervisor 4.2 MB, gateway 45.1 MB, host 4.1 MB; RSS also lower: 8,020 kB for the supervisor), while runs 1 and 3 and the r1 numbers agree within 1%. Cause not determined (likely pages reclaimed in the VM, which I did not check). Listed as measured; the median ignores it.
- First run of the script (not reported in the tables): `measure.sh` quoted the case pattern in `find_pid`, so no child pid was found; all `gw_pss`/`eh_pss` were empty and the kill step did nothing. Health was 200 in all 6 runs and the supervisor PSS was 8,030-8,055 (V0) and 23,079-23,103 (V1), consistent with the final run. Fixed in `measure.sh` and rerun entirely.
- The 28-ms-scale restart time and the 13 s V0 figure are loop times of the polling script; V0's 13 s is just the poll limit.

## Verdict per S3 (E3)

PASS. The Nest runtime compiles into the binary (no error), boots with `createApplicationContext`, runs the migration, spawns the gateway and the extension host from r1's unchanged bundles through `import()` in the child, answers `/api/health` 200 (3 of 3), restarts the SIGKILLed extension host (3 of 3, new pid, ready and pong again) and shuts down with exit 0. The finding is the cost: +15 MB PSS in the supervisor (22.3 vs 7.6 MB) and +38 MB in the 3-process tree when the children also run under the Nest runtime. The control (r1 bare runtime) does not restart a killed child and crashes on SIGTERM afterwards; this spike's restart logic is a minimal budget, not the `SupervisorService` policy of the app.

## Not verified

- Real Raspberry hardware: CPU, I/O, thermal. Only a linux/arm64 container on a Mac; no timing is a Raspberry time.
- Nest memory under load, repeated restarts, or the budget exhausting (5 restarts per 60 s was only used once).
- A runtime where children skip the Nest context (supervisor-only Nest), and where the 15 MB in the supervisor goes (not profiled).
- The real `SupervisorService` policy: readiness timeout, no-pong/never-ready fault paths, `ProcessEvents`, stdin commands.
- `--bytecode` on the Nest runtime (E1 covers the gateway), and cold start time (E7).
- The cause of the V0 run 2 outlier.
- Lazy Nest features behind the externals (`@nestjs/microservices`, websockets, class-validator): not loaded by this runtime, a feature using them would fail at that call.

## Cleanup

- Docker was running and left running. Containers were `--rm`. `run.sh` removes the debian image only when the image was absent at its start (it was pulled by the run) and uses `docker rmi` without `-f`; `docker image ls` afterwards lists `debian` and `pgvector/pgvector`. Other containers were up at the end that are not mine (4 listed by `docker ps -a`) and were left alone; the `debian` image is probably kept by them or by a concurrent wave-2 run.
- Scratch: `mktemp -d` under `$TMPDIR`, 246 MB (two runtimes plus bundles), removed by the `run.sh` trap.
- `df -h /` before: `460Gi 13Gi used, 35Gi avail, 28%`, free inodes 362M. After: `460Gi 13Gi used, 34Gi avail, 28%`, free inodes 356M. The disk is shared with concurrent work, so the 1 Gi difference is not attributable to this run alone.
