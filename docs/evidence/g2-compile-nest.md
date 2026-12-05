# G2 result: compile Nest with `bun build --compile` plus embedded static fixture

> M1 note: the spike code (`tools/spikes/g2-compile-nest`) was removed in M1. Every `tools/spikes/...` path and command in this file refers to commit `d23d2d6`: `git show d23d2d6:tools/spikes/g2-compile-nest/<file>`.

Date: 2026-11-27. Spike code is throwaway. Nothing here was committed.

## Verdict summary

| Check | Verdict | One-line evidence |
|---|---|---|
| G2.1 Nest DI by class in the binary | pass (2 build failures, both with a workaround) | `/api/di-probe` returns the injected instances and `design:paramtypes` are the classes in plain, `--minify`, `--bytecode`, `--minify --bytecode` |
| G2.2 KT section 8 items 1-8 (the KT task brief, no longer in the repo) | pass | 39/39 assertions in each of the 4 variants, 12/12 in the 0-asset binary |
| G2.3 `blob.name` keeps nested paths | pass with `--asset=<dir>`; fail with extra entrypoints | `fixture/assets/logo.svg` and `fixture/icons/logo.svg` are both present |
| G2.4 no fixture read, no temp write while serving | pass | sandbox profile denying every file write and every read of the fixture: 39/39 still pass |
| G2.5 codesign, `otool -L`, size, build time, cold start | pass | ad-hoc signed by Bun at build; 4 system dylibs; 90.7-97.9 MB; cold start median 45 ms (bytecode) and 101-109 ms (no bytecode) |

Gate G2: **pass**, on the conditions listed under "Required build flags".

## Environment

| Item | Value |
|---|---|
| Machine | Apple M1 Pro, 16 GB, macOS 27.2.1 (26B131), arm64 |
| bun | 1.4.5 |
| node | v26.13.0 (not used by the binary) |
| pnpm | 12.23.0 |
| nx | 24.0.7 (local) |
| Nest | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` 12.6.3 |
| Load | `uptime` before the cold start runs: load averages 2.89 5.13 5.91 (other spike workers ran on the same machine) |

## Layout and how it was run

```
tools/spikes/g2-compile-nest/
  lib.sh                      build / start / stop helpers (bash)
  tsconfig.json, package.json resolution of Nest from apps/api-gateway/node_modules, "type": "module"
  src/spike-main.ts           unmodified AppModule from apps/api-gateway + DI probe + ServeBlob
  src/serve-blob/             asset-index.ts, serve-blob.provider.ts, serve-blob.controller.ts, serve-blob.module.ts
  src/di-probe/di-probe.ts    constructor injection by class, reports design:paramtypes
  src/fixture.ts              build time: writes the fixture and expected.json (sha256 per URL)
  src/probe-names.ts          prints Bun.embeddedFiles (G2.3)
  src/verify.ts               black-box HTTP client over raw sockets (G2.1, G2.2)
  src/coldstart.ts            spawn until /api/health is 200 (G2.5)
```

`apps/api-gateway` was not edited. `src/spike-main.ts` imports `apps/api-gateway/src/app.module.ts`; `apps/api-gateway/src/main.ts` was also compiled directly and unmodified (section "Direct compile of main.ts").

Commands were run from `tools/spikes/g2-compile-nest` with `T=$(mktemp -d /tmp/g2-spike.XXXXXX)` and `. ./lib.sh $T`. `build` runs `bun build --compile` with the scratch dir as cwd. `start` runs the binary as `cd <empty dir> && env -i PORT=<p> TMPDIR=<empty dir> HOME=<empty dir> NO_COLOR=1 <binary>`: empty cwd, no `PATH`, so neither `bun` nor `node` can be found by name.

Hand-written files only (no CLI generates a spike). The fixture has 7 files: `index.html`, `main.js`, `styles.css`, `chunk-ABCD1234.js`, `assets/logo.svg`, `icons/logo.svg`, `assets/deep/nested/data.json`.

**Fixture directory: moved, not deleted.** A safety hook blocked recursive deletion, so the "fixture gone" condition was produced with `mv $T/fixture $T/moved-away-<n>` after each build. The build-time path did not exist during any run (`ls: /tmp/g2-spike.NkqFiA/fixture: No such file or directory`). G2.4 M4 additionally denies reads of the moved copy.

## Required build flags (failures and workarounds)

### F1. Plain `bun build --compile` of a Nest 12 entrypoint fails: optional packages

Command: `bun build --compile apps/api-gateway/src/main.ts --outfile $T/bin/gw-raw` (same result for `src/spike-main.ts`).

```
52 |         const { NestMicroservice } = await loadPackage('@nestjs/microservices', 'NestFactory', () => import('@nestjs/microservices'));
error: Could not resolve: "@nestjs/microservices". Maybe you need to "bun install"?
    at .../@nestjs/core/nest-factory.js:52:109
   3 error: Could not resolve: "@nestjs/microservices". Maybe you need to "bun install"?
   1 error: Could not resolve: "@nestjs/microservices/microservices-module.js". Maybe you need to "bun install"?
   1 error: Could not resolve: "@nestjs/websockets/socket-module.js". Maybe you need to "bun install"?
   2 error: Could not resolve: "class-transformer". Maybe you need to "bun install"?
   1 error: Could not resolve: "class-validator". Maybe you need to "bun install"?
   1 exit=1
```

Verdict: fail. Workaround (keeps one self-contained binary; the packages are optional and not installed):

```
-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer
```

Evidence: with these flags every build below exits 0 and every binary starts and serves (Nest catches the failed optional imports at runtime). Not verified: behaviour once the product really uses `ValidationPipe`, `ClassSerializerInterceptor`, websockets or microservices (those packages would then have to be installed and bundled).

### F2. `--bytecode` fails on top-level `await`

Command: `bun build --compile apps/api-gateway/src/main.ts --bytecode -e ... --outfile $T/bin/gw-raw-bc`. `bun build --help` states: `--format ... Defaults to "esm", or "cjs" with --bytecode`.

```
27 | await bootstrap();
error: "await" can only be used inside an "async" function
error: Expected "=>" but found ";"
exit=1
```

Verdict: fail. Workaround: add `--format=esm`. Evidence: `--bytecode --format=esm` builds exit 0 and pass all checks (below). `apps/api-gateway/src/main.ts` uses top-level `await`, so the product build needs `--format=esm` (or no top-level `await`).

### F3. Every `bun build --compile` leaves an 88 MB file in the build cwd

Observed on all 20+ builds, successful or failed-after-bundle, absolute or relative `--outfile`, with `TMPDIR`/`BUN_TMPDIR` pointed elsewhere:

```
$ cd $T/lo && bun build --compile .../src/probe-names.ts --outfile probe-rel
 [147ms] compile  probe-rel
-r-xr-xr-x  1 hugovirgen  wheel  88661024 Nov 19 01:51 .b36f12aa4f85070d-00000000.bun-build
-rwxr-xr-x  1 hugovirgen  staff  89160066 Nov 27 12:45 probe-rel
```

Size 88,661,024 bytes each, read-only, a new name per build, **not removed on success**. Builds that fail at the resolve or parse stage (F1, F2) leave none. A build run from the repo would leave this file in the worktree. Workaround used: build with cwd in a scratch dir and remove `.*.bun-build` after each build (`lib.sh`). Cause: not verified.

## G2.1 Nest DI with constructor injection by class

Probe (`src/di-probe/di-probe.ts`): `MiddleService` takes `LeafService` and `DiProbeController` takes `MiddleService` and `Reflector`, all by class with no `@Inject`. `ServeBlobController` takes `ServeBlobProvider` the same way. `GET /api/di-probe` reports the instances and `Reflect.getMetadata('design:paramtypes', ...)`.

Build commands (all exit 0):

```
bun build --compile src/spike-main.ts --outfile $T/bin/spike-plain            -e ... --asset=$T/fixture
bun build --compile src/spike-main.ts --outfile $T/bin/spike-minify           --minify -e ... --asset=$T/fixture
bun build --compile src/spike-main.ts --outfile $T/bin/spike-bytecode         --bytecode --format=esm -e ... --asset=$T/fixture
bun build --compile src/spike-main.ts --outfile $T/bin/spike-minify-bytecode  --minify --bytecode --format=esm -e ... --asset=$T/fixture
```

Check: `bun src/verify.ts http://127.0.0.1:<port> assets $T/expected.json`, line `G2.1.di`.

| Variant | `G2.1.di` | Raw output |
|---|---|---|
| plain | PASS | `{"leafMarker":"leaf-service-instance","middleIsInstance":true,"leafIsInstance":true,"reflectorIsInstance":true,"controllerParamTypesAreTheClasses":true,"middleParamTypesAreTheClasses":true,"controllerParamTypeNames":["MiddleService","Reflector"],"middleParamTypeNames":["LeafService"],"classNames":["DiProbeController","MiddleService","LeafService"],"bun":"1.4.5"}` |
| `--bytecode` | PASS | same as plain |
| `--minify` | PASS | `...all six booleans true..."controllerParamTypeNames":["Jn","tr"],"middleParamTypeNames":["Ni"],"classNames":["Us","Jn","Ni"]` |
| `--minify --bytecode` | PASS | same as `--minify` |

Verdict: **pass**. `emitDecoratorMetadata` is effective in the compiled binary in all four variants (the spike `tsconfig.json` extends `apps/api-gateway/tsconfig.json`, which sets `experimentalDecorators` and `emitDecoratorMetadata`).

Sub-finding, class names under `--minify`: **partial**. DI works, but class names are mangled: `.name` returns `Us`, `Jn`, `Ni` and Nest logs read `LOG [id] Vu {/api/health}:` instead of `[RoutesResolver] HealthController {/api/health}:`. Anything keyed on a class name string would break.

- `--minify --keep-names` (with and without `--bytecode --format=esm`): **does not fix it**. Output still `"classNames":["Us","Jn","Ni"]`, log still `LOG [id] Vu {/api/health}:`. 39/39 checks pass.
- Workaround that works: `--minify-syntax --minify-whitespace` (no identifier minification), tested with `--bytecode --format=esm`: `"classNames":["DiProbeController","MiddleService","LeafService"]`, log `[RoutesResolver] HealthController {/api/health}:`, 39/39 pass, size 97,052,802 bytes, cold start median 45.0 ms.

### Direct compile of `apps/api-gateway/src/main.ts` (no `nest build`, file unmodified)

Command: `bun build --compile apps/api-gateway/src/main.ts --outfile $T/bin/gw-<variant> <variant flags> -e ...`, then `start` and `curl`.

| Variant | Build | `GET /api/health` | Size (bytes) |
|---|---|---|---|
| plain | exit 0, 772 modules | `{"status":"ok"} [200]` | 91,768,962 |
| `--minify` | exit 0 | `{"status":"ok"} [200]` | 90,662,658 |
| `--bytecode --format=esm` | exit 0 | `{"status":"ok"} [200]` | 97,828,866 |
| `--minify --bytecode --format=esm` | exit 0 | `{"status":"ok"} [200]` | 96,590,466 |

Verdict: pass (with F1 and F2 flags). Without them: fail, see F1 and F2.

## G2.2 KT section 8 items 1-8 (the KT task brief, no longer in the repo)

Command per variant: `start spike-<variant> <port>` then `bun src/verify.ts http://127.0.0.1:<port> assets $T/expected.json`. Bodies are compared by sha256 and length against `expected.json`, written at fixture creation.

| Variant | Result |
|---|---|
| plain | `SUMMARY mode=assets failures=0` (39 PASS) |
| `--minify` | `SUMMARY mode=assets failures=0` (39 PASS) |
| `--bytecode --format=esm` | `SUMMARY mode=assets failures=0` (39 PASS) |
| `--minify --bytecode --format=esm` | `SUMMARY mode=assets failures=0` (39 PASS) |
| 0 assets (plain, no `--asset`) | `SUMMARY mode=noassets failures=0` (12 PASS) |

Raw excerpt (plain variant):

```
PASS K2.health GET /api/health -> 200 {"status":"ok"} :: 200 ct=application/json; charset=utf-8 len=15 cc=- served-by=- body={"status":"ok"}
PASS K3.root GET / -> 200 text/html, bytes == fixture /index.html :: 200 ct=text/html; charset=utf-8 len=210 cc=no-cache served-by=serve-blob sha256=e2ea13748551 want=e2ea13748551
PASS K3.js GET /main.js -> 200 text/javascript, bytes == fixture /main.js :: 200 ct=text/javascript; charset=utf-8 len=27 cc=no-cache served-by=serve-blob sha256=b74fe02adb6b want=b74fe02adb6b
PASS K3.css GET /styles.css -> 200 text/css, bytes == fixture /styles.css :: 200 ct=text/css; charset=utf-8 len=39 cc=no-cache served-by=serve-blob sha256=e2a099e478bf want=e2a099e478bf
PASS K3.svg GET /assets/logo.svg -> 200 image/svg+xml, bytes == fixture /assets/logo.svg :: 200 ct=image/svg+xml len=136 cc=no-cache served-by=serve-blob sha256=56715170204a want=56715170204a
PASS K4.nested GET /assets/deep/nested/data.json -> 200 application/json, ... sha256=4c3dbf9452cc want=4c3dbf9452cc
PASS K4.icons GET /icons/logo.svg -> 200 image/svg+xml, bytes == fixture /icons/logo.svg :: ... len=137 ... sha256=a4067f752ede want=a4067f752ede
PASS K4.nocollide assets/logo.svg and icons/logo.svg are distinct :: assets=56715170204a icons=a4067f752ede
PASS K5.js GET /missing.js -> real 404, not HTML :: 404 ct=application/json; charset=utf-8 len=40 cc=- served-by=- body={"message":"Not Found","statusCode":404}
PASS K5.svg GET /assets/missing.svg -> real 404, not HTML :: 404 ct=application/json; charset=utf-8 len=40 ...
PASS K5.basename GET /logo.svg -> real 404, not HTML :: 404 ...
PASS K6.nav GET /dashboard/settings -> 200 text/html, bytes == fixture /index.html :: 200 ct=text/html; charset=utf-8 len=210 cc=no-cache served-by=serve-blob
PASS K6.noaccept GET /dashboard/settings -> real 404, not HTML :: 404 ct=application/json; charset=utf-8 len=40
PASS K6.anyaccept GET /dashboard/settings -> real 404, not HTML :: 404   (Accept: */*)
PASS K6.json GET /dashboard/settings -> real 404, not HTML :: 404        (Accept: application/json)
PASS K7.head HEAD /main.js -> 200, same content-type/content-length/etag/cache-control as GET, empty body :: 200 ct=text/javascript; charset=utf-8 len=0 cc=no-cache served-by=serve-blob content-length=27 etag="b74fe02adb6b5413391a898a6157a835" get-etag="b74fe02adb6b5413391a898a6157a835"
PASS K7.headnav HEAD /dashboard/settings (Accept html) -> 200 html, empty body
PASS K7.headmissing HEAD /missing.js -> 404
PASS K7.immutable hashed file -> immutable 1y :: 200 ... cc=public, max-age=31536000, immutable
PASS K7.nocache / (index.html) -> no-cache
PASS K7.304 If-None-Match with current ETag -> 304 empty
PASS K7.api-miss-body /api/nope 404 comes from the Nest default handler :: {"message":"Cannot GET /api/nope","error":"Not Found","statusCode":404}
PASS K7.api-index GET /api/index.html -> real 404, not HTML :: 404 ... body={"message":"Cannot GET /api/index.html","error":"Not Found","statusCode":404}
PASS K7.api-post POST /api/health -> real 404, not HTML :: 404 ... body={"message":"Cannot POST /api/health",...}
PASS K7.sec0 GET /../index.html -> 400 or 404, never an asset :: 400
PASS K7.sec2 GET /assets/..%2Findex.html -> 400 or 404, never an asset :: 400
PASS K7.sec4 GET /%00 -> 400 ...   PASS K7.sec5 GET /%zz -> 400 ...   PASS K7.sec7 GET /assets\logo.svg -> 400
SUMMARY mode=assets failures=0
```

Per item:

| KT item | Verdict | Evidence |
|---|---|---|
| 1 runs from an empty temp dir, fixture path gone, no runtime on `PATH` | pass (fixture moved, not deleted; the machine itself has bun and node installed, a clean machine is not verified) | `env -i` run from an empty cwd; `otool -L` lists only system dylibs (G2.5) |
| 2 `GET /api/health` 200, DI proven | pass | `K2.health`, `G2.1.di` |
| 3 `/`, `/main.js`, `/styles.css`, `/assets/logo.svg` | pass | `K3.*`, sha256 equal to the fixture |
| 4 nested URL, both `logo.svg` distinct | pass | `K4.*`; `/logo.svg` is 404 |
| 5 `/missing.js`, `/assets/missing.svg` real 404 | pass | `K5.*`, sent with `Accept: text/html`, body is JSON |
| 6 `/dashboard/settings` HTML only for `Accept: text/html` | pass | `K6.*` |
| 7 HEAD, cache headers, `/api/*` never intercepted | pass | `K7.*`; `/api/*` misses return the same `Cannot GET /api/...` body as the 0-asset binary, with no `X-Served-By` |
| 8 0 assets: backend works, no static routes | pass | below |

0-asset binary (`bun build --compile src/spike-main.ts --outfile $T/bin/spike-noassets -e ...`):

```
PASS K8/ GET / -> real 404, not HTML :: 404 ct=application/json; charset=utf-8 len=63 cc=- served-by=- body={"message":"Cannot GET /","error":"Not Found","statusCode":404}
PASS K8/main.js.body body is the Nest default "Cannot GET" 404 :: {"message":"Cannot GET /main.js","error":"Not Found","statusCode":404}
SUMMARY mode=noassets failures=0
--- startup log (stdout) ---
LOG [RoutesResolver] HealthController {/api/health}: +4ms
LOG [RouterExplorer] Mapped {/api/health, GET} route +1ms
LOG [RoutesResolver] DiProbeController {/api/di-probe}: +1ms
LOG [RouterExplorer] Mapped {/api/di-probe, GET} route +0ms
LOG [NestApplication] Nest application successfully started +1ms
spike-ready assets=0
ServeBlob mentions in noassets log: 0
ServeBlob mentions in plain log: 2   (ServeBlobModule dependencies initialized; ServeBlobController {/}:)
```

Design notes that the evidence depends on:

- The spike does not call `app.setGlobalPrefix('api')`. A global prefix would also prefix the catch-all static controller. The spike mounts `AppModule` under `/api` with `RouterModule.register`. Whether `setGlobalPrefix` with `exclude` can express this: not verified.
- The static controller answers `/api` paths by calling `next()`, so the Nest default 404 answers them.
- The directly compiled `main.ts` (which does use `setGlobalPrefix('api')`) answers `GET /` with the Express HTML page `<pre>Cannot GET /</pre>` and status 404, not the Nest JSON body.
- `ETag` is the first 32 hex chars of the sha256 of the blob, computed on first request and cached in memory.

Not verified: typecheck of the spike. `apps/api-gateway/node_modules/.bin/tsc --noEmit -p tools/spikes/g2-compile-nest/tsconfig.json` reports `TS7016: Could not find a declaration file for module '@nestjs/common'` because the `paths` alias the spike uses to resolve Nest from `apps/api-gateway/node_modules` points at `index.js`. Bun resolves and runs it; `tsc` does not typecheck it. KT item 10 (typecheck, reproducible binary) is outside G2.2 and stays not verified.

## G2.3 Does `blob.name` keep nested paths?

Command: `bun build --compile src/probe-names.ts --asset=$T/fixture --outfile $T/probeA && (cd $T/run && ../probeA)`

```
"count": 7,
"name": "fixture/assets/deep/nested/data.json", "size": 33,  "type": "application/json;charset=utf-8"
"name": "fixture/assets/logo.svg",              "size": 136, "type": "image/svg+xml"
"name": "fixture/chunk-ABCD1234.js",            "size": 32,  "type": "text/javascript;charset=utf-8"
"name": "fixture/icons/logo.svg",               "size": 137, "type": "image/svg+xml"
"name": "fixture/index.html",                   "size": 210, "type": "text/html;charset=utf-8"
"name": "fixture/main.js",                      "size": 27,  "type": "text/javascript;charset=utf-8"
"name": "fixture/styles.css",                   "size": 39,  "type": "text/css;charset=utf-8"
```

Verdict: **pass**. With `--asset=<dir>` the name is `<basename of dir>/<relative path>`, sizes equal the source files, and no staging or manifest is needed. The spike index drops the first segment to get the public URL.

Other routes tested:

| Route | Output | Verdict |
|---|---|---|
| `--asset=./fixture` (relative), `--asset=$T/fixture/` (trailing slash) | same 7 names with the `fixture/` prefix | pass |
| `Bun.build({ entrypoints, compile: { outfile, assets: [dir] } })` | `success true []`, same 7 names | pass |
| `--bytecode --minify --sourcemap=inline --asset=<dir>` | same 7 names, no extra blob | pass |
| no `--asset` | `0` blobs | pass |
| `--asset=.` from inside the fixture | `error: failed to read asset ".": EINVAL: .: Invalid argument (open())` | fail |
| two single files `--asset=.../icons/logo.svg --asset=.../assets/logo.svg` | `error: asset ".../assets/logo.svg" collides with another embedded file at "logo.svg"` | fail (single files are flattened to the basename; the build refuses, no silent overwrite) |
| extra entrypoints, two SVG files | `2 logo-5p579dax.svg \| logo-gp3zmsxy.svg` | fail for nested paths (hashed basename, directory lost) |
| extra entrypoints including `index.html` (default naming and `--asset-naming='[dir]/[name].[ext]'`) | `error: Could not resolve: "/styles.css" at .../fixture/index.html` | fail (HTML is bundled as an entrypoint, not embedded) |

## G2.4 Does the binary read the fixture dir or write temp files while serving?

Verdict: **pass**. Four methods, all on the compiled binary serving the full `verify.ts` run.

M1, open files (`lsof -p <pid>` after the 39 requests, plain variant):

```
cwd DIR /private/tmp/g2-spike.NkqFiA/run-spike-plain/cwd
txt REG /private/tmp/g2-spike.NkqFiA/bin/spike-plain
txt REG /private/var/db/timezone/tz/2026f.1.0/icutz/icutz44l.dat
txt REG /private/var/db/diagnostics/logd/.plist-cache.a79Pq1El
txt REG /usr/lib/dyld
txt REG /usr/share/icu/icudt78l.dat
0r CHR /dev/null    1w,5w REG .../logs/spike-plain.out    2w,4w REG .../logs/spike-plain.err    3u KQUEUE    6u IPv4 (LISTEN)
```

No fixture file, no temp file. The only writable descriptors are the stdout and stderr redirections made by the test.

M2, files created (`touch $T/marker` before start, `find ... -newer $T/marker -type f` after): the run dir (cwd, `TMPDIR`, `HOME`) lists nothing; the scratch root outside `logs/` lists nothing; `find "$(getconf DARWIN_USER_TEMP_DIR)" /private/tmp -maxdepth 2 -newer $T/marker` lists only the scratch dir itself; `getconf DARWIN_USER_CACHE_DIR` has no new `bun` entry. `find $T/run-spike-<variant> -type f` is empty for all four variants, bytecode included.

M3, sandbox denying every file write: `sandbox-exec -p '(version 1)(allow default)(deny file-write*)' $T/bin/spike-<variant>` for plain and bytecode.

```
[plain] write probe inside same sandbox profile:
/bin/sh: /tmp/g2-spike.NkqFiA/run-sb-plain/tmp/probe: Operation not permitted
SUMMARY mode=assets failures=0
stderr: spike-ready assets=7
[bytecode] ... Operation not permitted
SUMMARY mode=assets failures=0
```

M4, same sandbox plus `(deny file-read* (subpath "/private/tmp/g2-spike.NkqFiA/moved-away-14799") (subpath "/private/tmp/g2-spike.NkqFiA/fixture"))`:

```
cat: /private/tmp/g2-spike.NkqFiA/moved-away-14799/index.html: Operation not permitted
SUMMARY mode=assets failures=0
spike-ready assets=7
```

Limits: `sandbox-exec` is deprecated by Apple but functional on this macOS. Syscall tracing (`fs_usage`, `dtruss`) was not used: both need root. The check covers serving; it says nothing about `bun:sqlite` or other features that are not in this binary.

## G2.5 Signing, linkage, size, build time, cold start

Runs without a manual `codesign`: **pass**. No `codesign` sign command was run on any served binary; all started. `codesign -dv --verbose=2` (identical apart from sizes for the 4 variants):

```
Identifier=a.out
Format=Mach-O thin (arm64)
CodeDirectory v=20400 size=711486 flags=0x20002(adhoc,linker-signed) hashes=22231+0 location=embedded
Signature=adhoc
TeamIdentifier=not set
/tmp/g2-spike.NkqFiA/bin/spike-plain: valid on disk
/tmp/g2-spike.NkqFiA/bin/spike-plain: satisfies its Designated Requirement
```

Counter-test, signature removed (`cp spike-plain unsigned; codesign --remove-signature unsigned`):

```
unsigned: code object is not signed at all
Killed: 9     env -i PORT=41032 $T/bin/unsigned
unsigned exit status=137        health: 000
```

So the ad-hoc signature Bun writes is required: any step that modifies the binary after the build must re-sign it. Identifier is the generic `a.out`. Gatekeeper on a downloaded binary (quarantine attribute), Developer ID and notarization: not verified.

`otool -L $T/bin/spike-plain`:

```
/usr/lib/libicucore.A.dylib (compatibility version 1.0.0, current version 78.1.0)
/usr/lib/libresolv.9.dylib (compatibility version 1.0.0, current version 1.0.0)
/usr/lib/libc++.1.dylib (compatibility version 1.0.0, current version 2100.43.0)
/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1356.0.0)
Mach-O 64-bit executable arm64
```

Only macOS system libraries. Verdict: pass.

Size and build time (`src/spike-main.ts`, 777 modules, 7 assets totalling 614 bytes). "bun reported" is the bundle and compile lines printed by `bun build`; "wall" is measured around the whole command and includes two `bun -e` startups used as the clock.

| Variant | Size (bytes) | bun reported (bundle + compile) | Wall (ms) |
|---|---|---|---|
| plain | 91,768,962 | 72 ms + 208 ms | 314 |
| `--minify` | 90,679,170 | 75 ms minify + 11 ms + 172 ms | 288 |
| `--bytecode --format=esm` | 97,861,890 | 431 ms + 241 ms | 714 |
| `--minify --bytecode --format=esm` | 96,623,490 | 70 ms minify + 388 ms + 177 ms | 664 |
| 0 assets, plain | 91,768,962 | 62 ms + 183 ms | 272 |
| `probe-names.ts` only (no Nest) | 89,160,066 | 3 ms + 216 ms | not measured |

Cold start: `bun src/coldstart.ts <binary> <empty cwd> <port> 10`. Time from `spawn()` until `GET /api/health` returns 200, polled with `fetch` every 1 ms, child env is only `PORT`, child killed with SIGKILL after each run. p95 is nearest-rank, which with n=10 equals the maximum. Two passes; the second ran the variants in reverse order.

| Variant | Pass | runs_ms | median | p95 |
|---|---|---|---|---|
| plain | 1 | 113.7, 113.5, 108.5, 108.5, 108.5, 109.6, 103.6, 1091.0, 121.4, 109.3 | 109.4 | 1091.0 |
| plain | 2 | 109.2, 109.3, 109.5, 109.1, 104.7, 106.6, 109.5, 109.4, 107.3, 108.5 | 109.2 | 109.5 |
| `--minify` | 1 | 303.4, 101.1, 107.0, 99.9, 103.5, 100.0, 103.9, 98.4, 97.3, 100.4 | 100.7 | 303.4 |
| `--minify` | 2 | 101.0, 102.4, 101.9, 101.6, 101.6, 99.9, 101.5, 100.8, 103.8, 102.5 | 101.6 | 103.8 |
| `--bytecode` | 1 | 45.2, 46.1, 45.9, 46.1, 44.1, 45.3, 46.0, 45.6, 46.5, 44.5 | 45.7 | 46.5 |
| `--bytecode` | 2 | 46.5, 44.2, 45.6, 45.5, 46.6, 45.0, 44.9, 46.9, 45.1, 44.6 | 45.3 | 46.9 |
| `--minify --bytecode` | 1 | 171.6, 44.9, 45.2, 45.5, 44.5, 46.1, 45.6, 45.6, 42.7, 45.3 | 45.4 | 171.6 |
| `--minify --bytecode` | 2 | 46.2, 44.7, 44.6, 45.0, 44.5, 45.4, 44.2, 44.5, 42.3, 45.6 | 44.6 | 46.2 |
| 0 assets, plain | 1 | 227.6, 105.0, 106.6, 102.4, 104.8, 108.0, 104.0, 104.9, 105.8, 105.5 | 105.3 | 227.6 |
| `main.ts` direct, plain | 1 | not recorded per run | 105.1 | 105.9 |
| `main.ts` direct, `--bytecode` | 1 | not recorded per run | 40.2 | 41.6 |

Readings: the first run of a freshly built binary is slower in three of five pass-1 rows (303.4, 171.6, 227.6 ms). The 1091.0 ms sample is run 8 of the plain variant; cause not verified (the machine was shared with other spike workers). The KT asks for 30 runs per variant, RSS and first HTML/JS response time: not verified (the gate asked for 10 runs).

## Not verified

- A machine with no Bun and no Node installed (the run used `env -i` without `PATH` on a developer machine).
- Autoload of `.env` and `bunfig.toml` from the cwd by the compiled binary. `bun build --help` documents `--compile-autoload-dotenv` and `--compile-autoload-bunfig` as default true, and `--no-compile-autoload-dotenv` / `--no-compile-autoload-bunfig` to turn them off. The runtime test was blocked by a safety policy on `.env` paths. This matters for the "reads no env, no `.env`" rule of the old tree.
- Typecheck of the spike sources with `tsc` (see G2.2).
- `x64`, Linux, Windows, cross-compilation.
- Large asset sets (the fixture is 614 bytes): startup cost, memory and per-request `blob.arrayBuffer()` cost with a real Angular `dist`.
- Nest logs go to stdout in the compiled binary (observed in every run). The sidecar contract of the old tree wants stdout to carry only status lines; routing Nest logs to stderr was not tested here.

## Disk and cleanup

- `df -h .` before: `/dev/disk3s5 460Gi 407Gi 29Gi 94%`. After: `/dev/disk3s5 460Gi 410Gi 25Gi 95%`. Other spike workers used the same disk in the same period; the difference is not attributable to G2.
- Scratch peak: about 700 MB (two binaries plus leftover `.bun-build` files before they were removed per build). Every binary and every `.bun-build` file was removed with non-recursive `rm -f`. Scratch size at the end: 200 KB.
- **The scratch directory `/tmp/g2-spike.NkqFiA` still exists** (logs, empty run dirs, the moved fixture copy `moved-away-3`). Recursive deletion was blocked for this worker; the parent removes it.
- `pgrep -fl g2-spike`: `no spike process running`. No container was started.
- Repo: only `tools/spikes/g2-compile-nest/**` was written by this gate.
