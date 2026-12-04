# R2 E1: bytecode and minify for the gateway bundle

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (S2, S3 E1, T1). Spike: `tools/spikes/r2-bytecode/`. Baseline: `docs/evidence/r1-js-services.md`. Nothing under `apps/`, `libs/` or `tools/spikes/r1-js-services/` changed.

## What was run

`bash tools/spikes/r2-bytecode/run.sh` (the table below is the third complete run; see "Other runs"). It builds six variants into one scratch dir, runs `measure.sh` in `docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v <scratch>:/w debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e bash /w/measure.sh "<variants>" 3`, and prints the tables with `report.sh`. Per variant and per run: start `/w/<V>/runtime` (supervisor), poll `GET /api/health` over bash `/dev/tcp`, sleep 5 s, poll again, read `Pss`, `Rss`, `Pss_Anon`, `Pss_File` from `/proc/<pid>/smaps_rollup` of every process whose cmdline starts with `/w/<V>/runtime`, SIGTERM the supervisor.

Bun 1.4.5. The sources are the r1 ones (`runtime.ts`, `extension-host.ts`, `migrate-entry.ts`, referenced from `../r1-js-services/`), plus one new file, `tools/spikes/r2-bytecode/gateway-entry.ts` (see "Finding: bytecode needs cjs").

### Build commands (each run from a scratch cwd; `$R1` = `tools/spikes/r1-js-services`)

Common: `EXT = -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer`, `TS = --tsconfig-override apps/api-gateway/tsconfig.json`.

- Runtime, V0/V1/V1c/V4: `bun build --compile --target=bun-linux-arm64 $R1/runtime.ts --outfile runtime --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace`
- Runtime, V2/V3: the same plus `--bytecode`.
- `extension-host.js` (all): `bun build --target=bun --format=esm $R1/extension-host.ts --outfile services/extension-host.js`.
- `migrate.js` (all, not varied): `bun build --target=bun --format=esm $R1/migrate-entry.ts $TS --outfile services/migrate.js --minify-syntax --minify-whitespace $EXT`.
- `gateway.js`:
  - V0 (control) and V2: `bun build --target=bun --format=esm $R1/gateway-entry.ts $TS --outfile services/gateway.js --minify-syntax --minify-whitespace $EXT`.
  - V1 and V3: `bun build --target=bun --format=cjs --bytecode tools/spikes/r2-bytecode/gateway-entry.ts $TS --outdir services --entry-naming gateway.js --minify-syntax --minify-whitespace $EXT`. Emits `gateway.js` and `gateway.js.jsc`.
  - V4: `bun build --target=bun --format=esm $R1/gateway-entry.ts $TS --outfile services/gateway.js --minify $EXT` (`--minify` = syntax + whitespace + identifiers; applied to `gateway.js` only; the runtime stays as V0).
  - V1c (extra control, not requested): `bun build --target=bun --format=cjs tools/spikes/r2-bytecode/gateway-entry.ts $TS --outfile services/gateway.js --minify-syntax --minify-whitespace $EXT`. It separates the cost of the cjs format from the cost of the bytecode.

Variants: V0 r1 control; V1 gateway `--bytecode`; V2 runtime `--bytecode`; V3 both; V4 `--minify`; V1c cjs without bytecode.

## Finding: bytecode needs cjs

- `bun build --help`: `--bytecode  Use a bytecode cache`; `--format` "Defaults to "esm", or "cjs" with --bytecode".
- `bun build --target=bun --format=esm --bytecode ...` without `--compile` fails: `error: ESM bytecode requires --compile. Use --format=cjs for bytecode without --compile.`
- With `--format=cjs` the r1 `gateway-entry.ts` fails: `error: Unexpected .` at `await NestFactory.createApplicationContext(...)`, because cjs has no top-level await. `tools/spikes/r2-bytecode/gateway-entry.ts` is the same body inside `async function main()` with `main().catch(fail)`; no other change.
- The non-compile build with `--bytecode` needs `--outdir` (it writes two files). The bytecode is a sibling file `gateway.js.jsc` (4,424,048 bytes) next to `gateway.js`; the runtime loads it by `import()` of `gateway.js` with no change in `runtime.ts`.
- Whether the `.jsc` is actually consumed at load time was not checked directly (see Not verified).

## Numbers (container linux/arm64, 512 MB, 2 CPUs; 3 runs, all listed, then the median)

`GET /api/health`: `HTTP/1.1 200 OK` on the first poll and after 5 s, in all 18 runs (6 variants x 3). Supervisor exit 0 in all 18. Every `runtime.log` shows `migrate exit=0`, `extension-host pong`, `gateway ready`.

PSS, kB (run1, run2, run3 / median):

| variant | supervisor | gateway | extension-host | total |
|---|---|---|---|---|
| V0 control | 8052, 8047, 8033 / 8047 | 63517, 63466, 63393 / 63466 | 12437, 12461, 12460 / 12460 | 83886, 83974, 84006 / 83974 |
| V1 gateway bytecode | 8049, 8037, 8035 / 8037 | 65047, 64057, 65677 / 65047 | 12407, 12407, 12410 / 12407 | 84501, 85503, 86122 / 85503 |
| V2 runtime bytecode | 7968, 7973, 7958 / 7968 | 63721, 63095, 63506 / 63506 | 12012, 12063, 12073 / 12063 | 83131, 83537, 83701 / 83537 |
| V3 both | 7973, 7980, 7965 / 7973 | 65721, 64762, 64710 / 64762 | 12069, 12093, 12030 / 12069 | 84705, 84835, 85763 / 84835 |
| V4 `--minify` | 8045, 8030, 8045 / 8045 | 62188, 61634, 61693 / 61693 | 12453, 12486, 12436 / 12453 | 82150, 82174, 82686 / 82174 |
| V1c cjs, no bytecode | 8037, 8026, 8039 / 8037 | 62557, 62438, 63599 / 62557 | 12464, 12440, 12458 / 12458 | 82904, 83058, 84096 / 83058 |

RSS, kB (run1, run2, run3 / median):

| variant | supervisor | gateway | extension-host | total |
|---|---|---|---|---|
| V0 | 18428, 18420, 18404 / 18420 | 78124, 78072, 78004 / 78072 | 26804, 26860, 26860 / 26860 | 123268, 123352, 123356 / 123352 |
| V1 | 18420, 18420, 18420 / 18420 | 79648, 78636, 80252 / 79648 | 26768, 26780, 26796 / 26780 | 123836, 124836, 125468 / 124836 |
| V2 | 18292, 18308, 18284 / 18292 | 77904, 77316, 77736 / 77736 | 25984, 26076, 26092 / 26076 | 121700, 122112, 122180 / 122112 |
| V3 | 18312, 18312, 18280 / 18312 | 79952, 79000, 78928 / 79000 | 26092, 26112, 26000 / 26092 | 123208, 123424, 124356 / 123424 |
| V4 | 18436, 18404, 18420 / 18420 | 76780, 76248, 76276 / 76276 | 26840, 26892, 26808 / 26840 | 121504, 121544, 122056 / 121544 |
| V1c | 18424, 18400, 18424 / 18424 | 77168, 77044, 78220 / 77168 | 26864, 26844, 26868 / 26864 | 122288, 122456, 123512 / 122456 |

Gateway PSS split (median of 3, kB), from `Pss_Anon` and `Pss_File` of `smaps_rollup`:

| variant | Pss_Anon | Pss_File |
|---|---|---|
| V0 | 34264 | 29202 |
| V1 | 35772 | 29275 |
| V2 | 33804 | 29702 |
| V3 | 35052 | 29710 |
| V4 | 32580 | 29138 |
| V1c | 33284 | 29275 |

Files on disk, bytes (`stat`): 

| variant | runtime | gateway.js | gateway.js.jsc | migrate.js | extension-host.js |
|---|---|---|---|---|---|
| V0 | 109,300,728 | 2,657,546 | - | 2,140,939 | 389 |
| V1 | 109,300,728 | 2,663,809 | 4,424,048 | 2,140,939 | 389 |
| V2 | 109,562,872 | 2,657,546 | - | 2,140,939 | 389 |
| V3 | 109,562,872 | 2,663,809 | 4,424,048 | 2,140,939 | 389 |
| V4 | 109,300,728 | 1,988,436 | - | 2,140,939 | 389 |
| V1c | 109,300,728 | 2,663,799 | - | 2,140,939 | 389 |

## Verdict per S3 (E1)

PASS criterion: "gateway PSS drops below 50 MB or the evidence explains with a measurement why it does not; must still answer /api/health 200".

- Gateway PSS did not drop below 50 MB in any variant: lowest median 61.7 MB (V4), highest 65.0 MB (V1). The control is 63.5 MB.
- /api/health 200: YES in all variants.
- Explanation, with measurements:
  - Bytecode raises the gateway PSS, it does not lower it: V1 65.0 MB vs V0 63.5 MB (+1.6 MB); V3 64.8 vs V2 63.5 (+1.3 MB). Bytecode with cjs vs cjs without bytecode (V1 vs V1c): +2.5 MB. All 3 runs of V1 (64.1 to 65.7) are above all 3 runs of V0 (63.4 to 63.5). The increase is in `Pss_Anon` (35.8 MB V1 vs 33.3 MB V1c); `Pss_File` is the same (29.3 MB). The spike did not measure what the extra anonymous memory holds.
  - The runtime with `--bytecode` (V2) changes the gateway by +0.04 MB (within run spread) and the extension host by -0.4 MB (12.06 vs 12.46 MB), the supervisor by -0.08 MB. The runtime's own code is a few lines, so there is little to gain there.
  - `--minify` (V4) saves 1.8 MB of gateway PSS (61.7 vs 63.5 MB; all V4 runs 61.6 to 62.2, all V0 runs 63.4 to 63.5) and 0.67 MB of file size (1.99 vs 2.66 MB). The saving is in `Pss_Anon` (32.6 vs 34.3 MB). The gateway booted and answered 200 with minified identifiers.
  - Why it stays above 50 MB: in every variant about 29 MB of the gateway PSS is `Pss_File` (the mapped Bun executable, 109 MB on disk, the same in all variants, and the same pages the 12 MB extension host stub only partly touches) and 32 to 36 MB is `Pss_Anon`. Bytecode and minify only act on the JS source and parse cost, which are a small part of that anonymous memory; the 2.6 MB bundle is far smaller than the anonymous total. Nest (1,306 modules) booting dominates; its heap was not split further (not verified).
- Net: neither `--bytecode` nor `--minify` reaches 50 MB. The only lever that moved the gateway PSS down is `--minify` (-1.8 MB). Total PSS: V0 84.0 MB, best V4 82.2 MB; baseline compiled binary: 105 MB (r1).

## Other runs

Two earlier complete runs of the same script (before `Pss_Anon`/`Pss_File` were added to `measure.sh`) gave the same picture: gateway PSS medians V0 63.0, V1 64.5, V2 62.8, V3 64.6, V4 61.8, V1c 62.4 MB (run 1) and V0 63.3, V1c 62.4 MB (run 2, V1c and V0 only). The control varies between 63.0 and 63.5 MB across scripts, so about 0.5 MB is noise between runs.

One outlier in run 1: V1c run 1 measured supervisor 4,469 kB, gateway 45,634 kB, extension-host 4,444 kB PSS (RSS 8,096 / 49,256 / 8,072 kB), `/api/health` 200. The other two V1c runs of that script and all runs of the later scripts read about 8,000 / 62,500 / 12,450 kB. The cause was not found; one guess is memory reclaim by the container cgroup while the page cache held the scratch files (not tested). It means a single run can read about 17 MB low on the gateway; the medians above are not affected, and the medians in the table come from a run with no outlier.

## Not verified

- That the gateway under V1/V3 actually loads `gateway.js.jsc` instead of re-parsing `gateway.js`: not checked (no run with the `.jsc` removed, no trace). The 1.5 to 2.5 MB anon increase and the `.jsc` file existing are the only indirect signals.
- Startup time (the point of bytecode): no timing was taken here; that is E7.
- Whether bytecode produced by a Mac `bun build` for a linux/arm64 runtime matches the JSC version and arch of the compiled runtime: the build cross-compiled the runtime with `--target=bun-linux-arm64` but the `.jsc` for the non-compile bundle was built by the host Bun 1.4.5 with `--target=bun`. A mismatch may make Bun ignore the cache silently; not tested.
- ESM bytecode for the service (`--compile` only), `--bytecode-depth`, `--no-optimize-bytecode`, `--minify-identifiers` with `--keep-names`: not tried.
- Minify on `migrate.js`, the runtime, and Nest providers that rely on class names at runtime: only the gateway boot and `/api/health` were exercised.
- Memory under load (E6), real Raspberry hardware, other `db` engines.
- What the 32 to 36 MB of anonymous memory consists of (JS heap, JIT, bytecode, native).

## Cleanup (S2)

- Docker was running before the run and was not touched. The debian image (pulled by each `run.sh` run, 3 runs) was removed by `run.sh` (`docker rmi -f <digest>`). `docker image ls` afterwards lists only `pgvector/pgvector`, which pre-existed. `docker ps -a -q` is empty (`--rm`).
- Scratch: `mktemp -d` dirs, about 0.9 GB per run (six `runtime` copies of 109 MB plus bundles), removed by the `run.sh` trap and the `build.sh` trap.
- `df -h /` of the final run, before: `460Gi 13Gi used, 34Gi avail, 28%, 358M ifree`; after: `460Gi 13Gi used, 33Gi avail, 28%, 351M ifree`. The available space went from 36Gi (first run) to 33Gi (last run) over three runs although the scratch dirs are removed; the cause (Docker VM disk growth after pulling the image, or purgeable space) was not investigated.
