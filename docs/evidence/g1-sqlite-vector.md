# G1 result: sqlite-vector 1.1.2 under Bun on macOS arm64

> M1 note: the spike code (`tools/spikes/g1-sqlite-vector`) was removed in M1. Every `tools/spikes/...` path and command in this file refers to commit `d23d2d6`: `git show d23d2d6:tools/spikes/g1-sqlite-vector/<file>`.

Date: 2026-11-27. Spike code in this directory is throwaway. Nothing was committed.

## Gate verdict

| Check | Verdict | One-line evidence |
|---|---|---|
| G1.1 | partial | Query, nearest neighbor and `k` bound as a JS number all pass, but only after `Database.setCustomSQLite`. With Bun's default SQLite on macOS `loadExtension` throws. |
| G1.2 | pass (with workaround) | Apple's SQLite blocks `loadExtension` (`OMIT_LOAD_EXTENSION`). Workaround: ship a `libsqlite3.dylib` and call `setCustomSQLite`. Verified with a non-Homebrew library from npm. |
| G1.3 | partial | `node:sqlite` imports under Bun 1.4.5. `loadExtension` fails with the default SQLite and works after `setCustomSQLite`. It binds JS numbers as REAL, so a bound `k` is rejected. |
| G1.4 | pass | Compiled binary, run from an empty dir with `env -i`, extracts both libraries to a temp dir and returns the correct neighbors. `process.report.getReport()` exists. |

G1 overall: the default route fails, the workaround route passes and keeps the product requirement (one binary, no Homebrew, Node or Bun on the target). The workaround has open problems listed at the end; the main one is the provenance of the shipped `libsqlite3.dylib`.

## Environment

| Item | Value |
|---|---|
| OS | macOS 27.2.1 (26B131), arm64 |
| Bun | 1.4.5 |
| Node (comparison only) | v26.13.0 |
| pnpm | 12.23.0 (not used by this gate) |
| sqlite-vector | 1.1.2, `@sqliteai/sqlite-vector-darwin-arm64`, `vector.dylib` 190,736 bytes, `package.json` license `Apache-2.0` |
| Apple SQLite seen by Bun | 3.54.0, source id ending `aapl`, compile options include `OMIT_LOAD_EXTENSION` |
| Homebrew SQLite (test fixture only, pre-existing, not installed by this spike) | 3.54.1, `/opt/homebrew/opt/sqlite/lib/libsqlite3.dylib` |
| Shipped SQLite candidate | `@effect-native/libsqlite@3.51.0`, contains SQLite 3.50.2, `darwin-aarch64/libsqlite3.dylib` 1,812,800 bytes, MIT package license |

`$S` below is the scratch directory from `mktemp -d` (outside the repo). All commands ran from `tools/spikes/g1-sqlite-vector`.

Files:

- `fetch-vector.ts`: downloads the pinned tarball, verifies sha512 and sha256, writes `vector.dylib`.
- `fetch-npm.ts`: downloads any npm tarball, verifies a given sha512, extracts files. Runs no package code.
- `vector-check.ts`: the shared round trip (load, `vector_init`, 4 inserts, `vector_full_scan` with bound `k`, compare with inlined `k`).
- `g1-1.ts`, `g1-3.ts`, `g1-4-main.ts`, `run-g1-4.sh`: one entry per check.

## Pin verification (precondition)

Command:

```
git show archive/pre-bun-reset:tools/vector/sqlite-vector-1.1.2.json > $S/pin.json
bun fetch-vector.ts $S/pin.json darwin-arm64 $S/lib
```

Output:

```
tarball bytes=75862
tarball integrity expected=sha512-9BkSBlrTPylyVSw8IaqNRwfFzBpWFQMRFqcngLZz1TtMxqIaxddgem3OKA1RMGaE1wQnA4+/4KFBB1Zd8XmrbQ==
tarball integrity actual  =sha512-9BkSBlrTPylyVSw8IaqNRwfFzBpWFQMRFqcngLZz1TtMxqIaxddgem3OKA1RMGaE1wQnA4+/4KFBB1Zd8XmrbQ==
tar entries: package/vector.dylib (190736), package/index.js (97), package/package.json (651), package/LICENSE.md (11350), package/README.md (577)
library sha256 expected=51e3346eddac1bc7196764de291120361b1967ddd2679a997d173f5e8afd1848
library sha256 actual  =51e3346eddac1bc7196764de291120361b1967ddd2679a997d173f5e8afd1848
wrote $S/lib/vector.dylib bytes=190736
```

Verdict: pass. Only the `darwin-arm64` row of the pin table was checked. The other 6 rows: not verified.

## G1.1 `bun:sqlite` loads the extension and answers the query

### G1.1a Bun default SQLite

Command: `bun g1-1.ts $S/lib/vector.dylib $S/a.db`

Output:

```
setCustomSQLite=not called (Bun default SQLite)
sqlite_version=3.54.0
error: This build of sqlite3 does not support dynamic extension loading
      at vectorCheck (.../vector-check.ts:8:6)
Bun v1.4.5 (macOS arm64)
exit=1
```

Verdict: fail.

### G1.1b With a custom SQLite (Homebrew library as a TEST FIXTURE only)

Command: `bun g1-1.ts $S/lib/vector.dylib $S/b.db /opt/homebrew/opt/sqlite/lib/libsqlite3.dylib`

Output:

```
setCustomSQLite=/opt/homebrew/opt/sqlite/lib/libsqlite3.dylib
sqlite_version=3.54.1
vector_version=1.1.2
typeof k=number Number.isInteger=true
typeof(?) for bound JS number 2 = integer
bound k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
inlined k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
RESULT ok: nearest=2, second=4, k bound as JS number
exit=0
```

Data: ids 1-4 = `[1,0,0,0]`, `[0,1,0,0]`, `[0,0,1,0]`, `[0.7,0.7,0,0]`, COSINE, query `[0.1,0.9,0,0]`. Expected order: id 2, then id 4. Observed: id 2, then id 4.

Verdict: pass. `bun:sqlite` binds an integer JS number as INTEGER, so `k` can be a bound parameter. The old inlining of `k` into the SQL text is not needed with `bun:sqlite`.

G1.1 overall: partial (fails on the default SQLite, passes with the G1.2 workaround).

## G1.2 Does Apple's SQLite block `loadExtension` under Bun, and what is the route without Homebrew

### G1.2a Is it blocked

Yes. See G1.1a, plus:

Command: `bun -e 'import {Database} from "bun:sqlite"; const db=new Database(":memory:"); console.log(db.query("select sqlite_version() v, sqlite_source_id() s").get()); console.log(db.query("pragma compile_options").all().map(r=>Object.values(r)[0]).filter(o=>/LOAD|OMIT/.test(o)).join(" "))'`

Output:

```
{ v: "3.54.0", s: "2026-04-09 12:25:13 8fa8248e303219400c646a885e36dfc52eae33d83f4412e3f369b2be5373aapl" }
OMIT_AUTORESET OMIT_LOAD_EXTENSION
```

Verdict: blocked (the default route fails).

### G1.2b Route without Homebrew: ship a `libsqlite3.dylib`, call `Database.setCustomSQLite`

Library source tested: npm package `@effect-native/libsqlite@3.51.0` (repository `github.com/effect-native/effect-native`, package license MIT, no dependencies, no install scripts, registry reports provenance attestations). SQLite itself is public domain. The package's `metadata.json` says it was built with Nix (nixpkgs rev `ba0939c506a03c60a765cd7f7c43794816540eec`, built 2025-08-30) and contains SQLite 3.50.2.

Command:

```
bun fetch-npm.ts @effect-native/libsqlite 3.51.0 'sha512-7zRhTgNp6q6Bk9ip/6SflGKo4rW1ukudOw+a4YLpx9Z3vjcugG1MSQQ+F96+8NGiSLssYxBpyoXW8oqAE5vnRw==' $S/effect
bun g1-1.ts $S/lib/vector.dylib $S/e.db $S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib
```

Output:

```
url=https://registry.npmjs.org/@effect-native/libsqlite/-/libsqlite-3.51.0.tgz bytes=3727403
integrity expected=sha512-7zRhTgNp...AE5vnRw==
integrity actual  =sha512-7zRhTgNp...AE5vnRw==
1812800	package/dist/lib/darwin-aarch64/libsqlite3.dylib
1824060	package/dist/lib/darwin-x86_64/libsqlite3.dylib
1774208	package/dist/lib/linux-aarch64/libsqlite3.so
1778472	package/dist/lib/linux-x86_64/libsqlite3.so
...
setCustomSQLite=$S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib
sqlite_version=3.50.2
vector_version=1.1.2
typeof(?) for bound JS number 2 = integer
bound k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
inlined k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
RESULT ok: nearest=2, second=4, k bound as JS number
exit=0
```

`shasum -a 256` of the dylib: `9d588804952a6193996a8c7d68ec7e07db8b1635270e8b2299e1f62dd4ec9d60` (equals the value in the package's `metadata.json`).

Does the library depend on anything outside macOS? Command: `DYLD_PRINT_LIBRARIES=1 bun g1-1.ts ... | grep -E 'libz|libsqlite3|vector\.dylib|RESULT'`

```
dyld[23499]: <B38B3324-...> $S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib
dyld[23499]: <548B2469-...> /usr/lib/libz.1.dylib
dyld[23499]: <6A9D3D16-...> $S/lib/vector.dylib
RESULT ok: nearest=2, second=4, k bound as JS number
```

The dylib embeds the install name `/nix/store/p1llvdzvsgy9bgjcxiadhzrp2kv2dd3a-zlib-1.3.1/lib/libz.dylib`. `/nix` does not exist on this machine (`ls -d /nix`: `No such file or directory`); dyld resolved it to the system `/usr/lib/libz.1.dylib`. No Homebrew path was loaded.

Verdict: pass (workaround demonstrated). Size cost: 1,812,800 bytes for `libsqlite3.dylib` plus 190,736 bytes for `vector.dylib`.

### G1.2c Other sources for the library

- Build `libsqlite3.dylib` from the official amalgamation (`sqlite.org/2026/sqlite-amalgamation-3540100.zip`, 2,990,966 bytes, public domain) with `-DSQLITE_ENABLE_LOAD_EXTENSION` at build time: not verified. It needs a C compiler, which is outside the allowed tooling of this spike.
- sqlite.org precompiled binaries: the download page lists `sqlite-dll-win-{arm64,x64,x86}` and `sqlite-tools-osx-{arm64,x64}` only. It lists no macOS shared library (read from `https://sqlite.org/download.html` on 2026-11-27).
- Other npm packages found by registry search and not tested: `@cerefox/codefactory-native-darwin-arm64@0.24.5` (Apache-2.0, libsqlite3 + sqlite-vec), `@wirecat/cli-core-sqlite@1.1.0` (Apache-2.0, SQLite 3.53.4 + sqlite-vec). Not verified.

## G1.3 `node:sqlite` under Bun 1.4.5

### G1.3a Import and `loadExtension`, default SQLite

Command: `bun g1-3.ts $S/lib/vector.dylib $S/c1.db`

Output:

```
bun=1.4.5
node:sqlite exports=DatabaseSync,Session,StatementSync,backup,constants,default
without allowExtension: sqlite_version={"v":"3.54.0"}
error: the loaded SQLite library was built with SQLITE_OMIT_LOAD_EXTENSION.
note: on macOS, install a full SQLite (e.g. `brew install sqlite`) and call `require("bun:sqlite").Database.setCustomSQLite(path)` before opening a database.
 code: "ERR_LOAD_SQLITE_EXTENSION"
      at .../g1-3.ts:13:12
```

The error is thrown by `new DatabaseSync(file, { allowExtension: true })`, before `loadExtension` is reached.

Verdict: import = yes. `loadExtension` with the default SQLite = no.

### G1.3b Same, after `bun:sqlite` `Database.setCustomSQLite`

Command: `bun g1-3.ts $S/lib/vector.dylib $S/c2.db $S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib`

Output:

```
bun=1.4.5
setCustomSQLite=$S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib
node:sqlite exports=DatabaseSync,Session,StatementSync,backup,constants,default
without allowExtension: sqlite_version={"v":"3.50.2"}
typeof loadExtension=function
vector_version={"v":"1.1.2"}
typeof(?) for JS number 2={"t":"real"}
bound k error=vector_full_scan: argument 4 must be of type INTEGER (got REAL)
RESULT ok
```

Verdict: `loadExtension` works after `setCustomSQLite`. Bun's `node:sqlite` binds JS numbers as REAL, same as Node, so the bound-`k` query fails there.

Reference run under Node v26.13.0 (`node g1-3.ts $S/lib/vector.dylib $S/c3.db`): `sqlite_version 3.54.0`, `vector_version 1.1.2`, `typeof(?) = real`, same `bound k error`. Node bundles its own SQLite and loads the extension without help.

G1.3 overall: partial. `node:sqlite` gives no advantage over `bun:sqlite` under Bun: it needs the same custom library and keeps the REAL binding gotcha.

## G1.4 Compiled binary from an empty temp dir

Command: `bash run-g1-4.sh $S $S/lib/vector.dylib $S/effect/package/dist/lib/darwin-aarch64/libsqlite3.dylib`

The script stages `g1-4-main.ts`, `vector-check.ts` and both libraries in `$S/build`, runs `bun build --compile --target=bun-darwin-arm64 ./g1-4-main.ts --outfile $S/out/g1-4`, then runs the binary with `cd $S/empty-run && env -i HOME=$S/empty-home PATH=/usr/bin:/bin $S/out/g1-4`. Both libraries are embedded with `import x from './native/<file>' with { type: 'file' }`.

Output:

```
  [42ms]  bundle  4 modules
 [343ms] compile  $S/out/g1-4
-rwxr-xr-x@ 1 hugovirgen  staff  91174530 Nov 27 12:41 $S/out/g1-4
--- contents of empty run dir before: []
--- run (extract to temp dir)
execPath=/private$S/out/g1-4
cwd=/private$S/empty-run
argv=["bun","/$bunfs/root/g1-4"]
bun=1.4.5
platformKey=darwin-arm64
typeof process.report=object typeof getReport=function
report.header keys=reportVersion,event,trigger,filename,dumpEventTime,dumpEventTimeStamp,processId,threadId,cwd,commandLine,nodejsVersion,wordSize,arch,platform,componentVersions,release,osName,osRelease,osVersion,osMachine,host,cpus,networkInterfaces
report.header.glibcVersionRuntime=undefined osName=Darwin arch=arm64
embedded vector=/$bunfs/root/vector-mffvy28t.dylib
embedded sqlite=/$bunfs/root/libsqlite3-50dckvqq.dylib
Bun.embeddedFiles=["libsqlite3-50dckvqq.dylib:1812800","vector-mffvy28t.dylib:190736"]
extracted /tmp/g1-4-native-sICjRV/libsqlite3.dylib bytes=1812800 sha256 ok
extracted /tmp/g1-4-native-sICjRV/vector.dylib bytes=190736 sha256 ok
sqlite_version=3.50.2
vector_version=1.1.2
typeof k=number Number.isInteger=true
typeof(?) for bound JS number 2 = integer
bound k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
inlined k rows=[{"id":2,"distance":0.006116271018981934},{"id":4,"distance":0.21913117170333862}]
RESULT ok: nearest=2, second=4, k bound as JS number
removed /tmp/g1-4-native-sICjRV
exit=0
--- contents of empty run dir after: []
```

Libraries loaded by the binary (`DYLD_PRINT_LIBRARIES=1`, filtered on `libz|libsqlite3|vector\.dylib|homebrew|RESULT`):

```
dyld[23502]: <36AF1D09-...> /usr/lib/libsqlite3.dylib
dyld[23502]: <B38B3324-...> /private/tmp/g1-4-native-zrNYg8/libsqlite3.dylib
dyld[23502]: <548B2469-...> /usr/lib/libz.1.dylib
dyld[23502]: <6A9D3D16-...> /private/tmp/g1-4-native-zrNYg8/vector.dylib
RESULT ok: nearest=2, second=4, k bound as JS number
```

No Homebrew path appears. The Bun runtime still loads Apple's `/usr/lib/libsqlite3.dylib` at start; the extracted library is loaded next to it and is the one that answers (`sqlite_version=3.50.2`).

Verdict: pass.

Sub-findings:

- Platform key: `process.platform`/`process.arch` give `darwin-arm64` in the binary. Pass.
- `process.report.getReport()`: exists under Bun 1.4.5 in the compiled binary and returns a `header`. On macOS `glibcVersionRuntime` is `undefined`. Whether the header carries `glibcVersionRuntime` on Linux glibc under Bun: not verified (no Linux run in this gate).
- Loading straight from the embedded path, without extraction (`$S/out/g1-4 --direct`): fail. Extraction to a real file is required.

  ```
  error: dlopen(/$bunfs/root/libsqlite3-50dckvqq.dylib, 0x0001): tried: '/$bunfs/root/libsqlite3-50dckvqq.dylib' (no such file), ...
  exit=1
  ```

- The binary ran without any explicit `codesign` step in this spike. Whether Bun signs it during `build --compile`: not verified here.
- `process.argv` in the binary is `["bun","/$bunfs/root/g1-4"]`; `process.execPath` is the real binary path.

## Open problems

1. Provenance of the shipped `libsqlite3.dylib`. `@effect-native/libsqlite` is a small third-party package; its own `dist/lib/README.md` says the libraries are "committed to git for convenience during early development". It ships SQLite 3.50.2, older than Apple's 3.54.0 and current 3.54.1. It has no `win32` and no musl variant. Its package version (3.51.0) does not match the SQLite version inside (3.50.2). Building the library from the official amalgamation in the project's own build is the alternative: not verified.
2. The tested dylib carries `/nix/store/...` install names for itself and for zlib. It worked here because dyld fell back to `/usr/lib/libz.1.dylib`. Behavior under a hardened runtime or a notarized, signed binary: not verified.
3. `Database.setCustomSQLite` must run before the first database is opened, and it is process-wide. Order of calls in the real app (supervisor and each `--service` child): not verified.
4. Two SQLite libraries live in one process (Apple's, linked by Bun, and the extracted one). No fault was observed in this spike. Long-run behavior: not verified.
5. Linux and Windows: not verified. Whether Bun's SQLite on those platforms allows `loadExtension` without a custom library: not verified.
6. Pin table rows other than `darwin-arm64`: not verified.
7. Gatekeeper, quarantine or code-signing rules for a dylib extracted at runtime on an end-user Mac: not verified.

## Housekeeping

- `df -h .` before: `460Gi 407Gi 29Gi 94%`. After: `460Gi 410Gi 25Gi 95%`. The scratch directory of this spike measured 181M (`du -sh`); the remaining difference does not come from this spike.
- Scratch directory: `/var/folders/8l/3wgfw0q14pb6wvs_q0r2qgjm0000gn/T/tmp.8LaHcQHoom`. NOT deleted: the harness safety hook blocked the worker's `rm -rf`. It holds the compiled binary (91 MB), the downloaded packages and six small `.db` files. It must be removed by the orchestrator.
- The runtime temp dirs `/tmp/g1-4-native-*` were removed by the binary itself (`ls -d /tmp/g1-4-native-*`: no such file).
- No process or container left running (`pgrep -fl g1-4`: none). No container was started.
- No `brew install`, no Python, Perl or Ruby. Tools used: `bun`, `node`, `bash`, `git show`, plus `mktemp`, `df`, `du`, `ls`, `cp`, `shasum`, `grep`, `pgrep`, `env`.
