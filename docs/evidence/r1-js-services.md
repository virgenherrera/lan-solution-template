# R1: one runtime binary plus JS service bundles

Date: 2026-12-04. Spec: `odd/tasks/r1-js-services.md` (S1-S5). Spike: `tools/spikes/r1-js-services/`. Nothing under `apps/` or `libs/` changed.

## What was run

`bash tools/spikes/r1-js-services/run.sh` (twice, see "First run"). It does, in order:

- `build.sh`: `bun build --compile --target=bun-linux-arm64 runtime.ts --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace` (the only binary; no Nest and no gateway source inside), run from a scratch cwd (ADR-001 R3).
- `build.sh`: `bun build --target=bun --format=esm` (no `--compile`), one JS file per service, from a scratch cwd:
  - `services/gateway.js` from `gateway-entry.ts`: the body of `apps/api-gateway/src/main.ts` calling `CommandRouter.run(['--service', 'gateway'])`; `--tsconfig-override apps/api-gateway/tsconfig.json`, `--minify-syntax --minify-whitespace`, and the ADR-001 R1 externals (`@nestjs/microservices`, `@nestjs/microservices/*`, `@nestjs/websockets/*`, `class-validator`, `class-transformer`).
  - `services/extension-host.js` from `extension-host.ts`: answers `ready`, `ping` -> `pong`, `shutdown`, `disconnect` like `extension-host.command.ts`, imports nothing.
  - `services/migrate.js` from `migrate-entry.ts`: the migration half of `SuperviseCommand` (`BootModule` + `DbMigrationService.migrate()`), see "First run".
  - `config/config.json`: `apps/api-gateway/config/config.json` with `net.port` set to 3000 (`jq`).
- `measure.sh` inside `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh`: starts `/w/runtime` (no argument = supervisor), polls `GET /api/health` over bash `/dev/tcp`, waits 5 s, polls again, reads `Pss` and `Rss` from `/proc/<pid>/smaps_rollup` for every process whose cmdline starts with `/w/runtime`, sends SIGTERM to the supervisor.

Roles: no argument = supervisor (spawns `process.execPath --service <id>`, imports no Nest and no gateway code); `--service <id>` = `await import(<dir of the binary>/services/<id>.js)`.

Sizes: `runtime` 109,300,728 bytes; `gateway.js` 2,657,546; `migrate.js` 2,140,939; `extension-host.js` 389.

## First run (finding)

The first run had no migration step in the runtime supervisor. The gateway bundle then exited with `db: database file does not exist (not migrated)`, `/api/health` never answered. Cause: in the real app the migration runs in `SuperviseCommand` before the children start; my supervisor did not do it. It is a missing supervisor duty, not a bundle fault (the bundle loaded, Nest booted and reached the database verifier). The fix was the one-shot `migrate` role above, run by the supervisor before the children. No source was embedded in the runtime. This means the real supervisor duties that need Nest (migration, and the restart/readiness policy of `SupervisorService`) either become one-shot or service bundles, as `migrate` here, or move into the runtime; this spike does not decide that. The restart/readiness policy was not reproduced (not verified).

## Numbers (second run, container linux/arm64, 512 MB, 2 CPUs)

`GET /api/health`: `HTTP/1.1 200 OK` on the first poll and again after 5 s of settling.

| role | PSS kB | RSS kB |
|---|---|---|
| supervisor (runtime, no Nest) | 8,055 | 18,448 |
| gateway (gateway.js under the runtime) | 63,955 | 78,676 |
| extension-host (extension-host.js under the runtime) | 12,369 | 26,852 |
| total | 84,379 (82 MB) | 123,976 (121 MB) |

Baseline (S2, compiled `api-gateway`, measured 2026-12-04): 105 MB PSS total (supervisor 25, gateway 45, extension-host stub 33). Delta: 82 MB vs 105 MB, 23 MB less in total. Per process: supervisor 8 vs 25, extension-host 12 vs 33, gateway 62 vs 45 (the gateway is 17 MB more, the others much less). The supervisor in the baseline carries Nest; here it does not and the migration process is gone before measuring. The process exited cleanly on SIGTERM: supervisor exit 0, `extension-host exited code=0`, `gateway exited code=0`.

Caveat on the comparison: the baseline run and this run share the method (smaps_rollup PSS, same container limits) but not a controlled A/B in one script; the baseline numbers are copied from S2. One run each, no repetition: variance not measured.

## Verdict per S3

- (a) YES. The real gateway, bundled to one JS file (`gateway.js`, 2.66 MB), boots under the runtime inside the linux/arm64 container and answers `GET /api/health` 200, once the supervisor migrates first (see "First run").
- (b) YES. `extension-host.js` is 389 bytes and a grep of the built file for `nestjs` and `api-gateway` finds 0 matches; its PSS is 12.4 MB against 63.9 MB for the gateway. The 12 MB is the Bun runtime itself.
- (c) 82 MB PSS total against 105 MB: lower by 23 MB, with the gateway process itself heavier (62 MB vs 45 MB).

## Not verified

- Real Raspberry hardware: CPU speed, I/O, thermal, a real 32-bit or 64-bit ARM kernel. Only an emulated or virtualised linux/arm64 container on a Mac was used.
- Nest memory under load: PSS was read idle, after 5 s, with one health request.
- Services as `Worker` threads in one process instead of child processes: not tried.
- Restart policy, readiness timeout and shutdown grace of `SupervisorService` under the new runtime.
- Web assets: the gateway was built without `--asset`; static serving of the Angular build from the bundle was not exercised.
- Startup time, cold-start variance, and repeat runs.
- TLS configuration, other `db` engines.
- Whether `import()` of a service bundle keeps working with `--bytecode` on the runtime: the runtime was built without `--bytecode`.

## Cleanup (S5, with the owner's correction)

- Docker Desktop was off and was started with `open -a Docker`; per the owner's correction it was left running.
- The debian image (pulled by this run) was removed by `run.sh` (`docker rmi -f <digest>`); `docker image ls` afterwards lists only `pgvector/pgvector:pg17`, which pre-existed. `docker ps -a` is empty (`--rm`).
- The scratch directory (`mktemp -d`, removed by the `run.sh` trap) was a few hundred MB at most (runtime 109 MB plus bundles).
- `df -h /` before: `460Gi 13Gi used, 36Gi avail, 27%, 487k iused`. After: `460Gi 13Gi used, 36Gi avail, 27%, 487k iused`. Same at that granularity (only the free inode count changed, 375M to 372M).
