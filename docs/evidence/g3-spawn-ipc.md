# G3 result: self-spawn and process contract under Bun

> M1 note: the spike code (`tools/spikes/g3-spawn-ipc`) was removed in M1. Every `tools/spikes/...` path and command in this file refers to commit `d23d2d6`: `git show d23d2d6:tools/spikes/g3-spawn-ipc/<file>`.

Gate: T6 / G3 (`odd/tasks/bun-nx-greenfield.md`). Date: 2026-11-27. Spike code is throwaway.

## Verdict

| Check | Compiled binary | `bun run` |
|---|---|---|
| G3.1 spawn + `ready` + `Uint8Array` over `advanced` IPC | pass | pass with one changed argument list (the literal argument list fails, see G3.1b) |
| G3.2 supervisor SIGKILLed, child sees `disconnect` and exits | pass | pass |
| G3.3 `process.kill(-pid,'SIGKILL')` kills child and grandchild | pass | pass |
| G3.4 stdout only status JSON lines; stdin shutdown; stdin EOF | pass | pass |
| G3.5 SIGKILLed child detected, restart works | pass | pass |

G3 passes. One required code change for the no-build dev path (G3.1b): prepend the script path to the child arguments when the process is not a compiled binary.

Repeatability: the full driver ran 6 times in compiled mode and 6 times in `bun run` mode. Every run gave the same verdicts as the table. 0 non-status stdout lines and 0 leftover processes in all 12 runs.

## Environment

| Item | Value |
|---|---|
| Bun | 1.4.5 (`/opt/homebrew/Cellar/bun/1.4.5/bin/bun`, used as build tool and as the `bun run` runtime) |
| Node (baseline only) | v26.13.0 |
| OS | macOS 27.2.1 (26B131), Darwin 27.2.0, arm64 |
| Binary | 89,160,066 bytes; ad-hoc linker-signed by `bun build` (`flags=0x20002(adhoc,linker-signed)`), no manual `codesign` run |

Linux and Windows: not verified. `detached` and `process.kill(-pid)` are POSIX; the Windows `taskkill /T /F` route is not verified.

## How to reproduce

```bash
# from the repo root
S=$(mktemp -d) && mkdir "$S/empty" "$S/build"
APP="$PWD/tools/spikes/g3-spawn-ipc/app.ts"
(cd "$S/build" && bun build --compile "$APP" --outfile "$S/g3-bin")
cd tools/spikes/g3-spawn-ipc
bun run driver.ts compiled "$S/g3-bin"   "$S/empty"
bun run driver.ts bunrun   "$PWD/app.ts" "$S/empty"
bun run driver.ts node     "$PWD/app.ts" "$S/empty"   # baseline, not part of the gate
```

- `app.ts`: one executable, role by argv. No role flag = supervisor; `--service x` = child; `--service grandchild` = grandchild. Supervisor stdout carries status lines only; all evidence goes to stderr as JSON `ev` lines (child stderr is inherited).
- `driver.ts`: black-box driver. It launches the supervisor with cwd = an empty temp dir and uses only stdin, stdout, stderr, signals and `ps`.
- `<target>` in the excerpts is the binary path (compiled) or the path of `app.ts` (`bun run`).
- Full transcripts of one run per mode: `evidence/compiled.log`, `evidence/bunrun.log`, `evidence/node.log`.
- Spike-only flags and one spike-only stdin command (`{"kind":"spike-killgroup"}`) exist to trigger checks. They are not part of the product contract.

## G3.1 spawn, `ready`, `Uint8Array` round-trip

Spawn call in `app.ts` (identical in both modes except the argument list, see G3.1b):

```ts
spawn(process.execPath, args, { shell: false, stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced', detached: true })
```

The supervisor sends two payloads after `ready`: 256 bytes (`0..255`) and 1 MiB. The child echoes them. Both sides report `instanceof Uint8Array`; the supervisor compares every byte.

### G3.1a compiled binary: pass

Command: `<target> --ser advanced --no-restart`

```text
ERR {"ev":1,"pid":25746,"what":"spawned","runtime":"bun 1.4.5","isCompiled":true,"execPath":"/private<target>","args":["--service","x"],"serialization":"advanced","childPid":25757}
ERR {"ev":1,"pid":25746,"what":"ready-received","childPid":25757,"msg":{"kind":"ready"}}
ERR {"ev":1,"pid":25746,"what":"echo-result","serialization":"advanced","tag":"small","sentLen":256,"childIsU8":true,"childCtor":"Uint8Array","childLen":256,"parentIsU8":true,"parentCtor":"Uint8Array","equal":true}
ERR {"ev":1,"pid":25746,"what":"echo-result","serialization":"advanced","tag":"big","sentLen":1048576,"childIsU8":true,"childCtor":"Uint8Array","childLen":1048576,"parentIsU8":true,"parentCtor":"Uint8Array","equal":true}
PS  pid ppid pgid stat command
25746 25744 25742 S    <target> --ser advanced --no-restart
25757 25746 25757 Ss   /private<target> --service x
```

- `serialization: 'advanced'` is supported: a `Uint8Array` arrives as a `Uint8Array` on both sides, bytes equal, 256 B and 1 MiB.
- `detached: true` works: the child is a session and group leader (`pgid` 25757 = its own pid, `stat` `Ss`).
- The literal argument list `['--service','x']` works in the compiled binary. The compiled binary passes `--service` to the program and does not treat it as a Bun flag.
- Verdict: **pass**.

Extra run, same binary copied to `"<tmp>/dir with space/renamed app"` and started with `env -i PATH=/usr/bin:/bin` (no `bun`, no `node` on `PATH`; `command -v bun node` printed nothing): `spawned`, `ready-received`, both `echo-result` lines with `"equal":true`, exit 0. The self-spawn needs no installed Bun and survives a rename and a path with spaces.

`otool -L <binary>`:

```text
/usr/lib/libicucore.A.dylib (compatibility version 1.0.0, current version 78.1.0)
/usr/lib/libresolv.9.dylib (compatibility version 1.0.0, current version 1.0.0)
/usr/lib/libc++.1.dylib (compatibility version 1.0.0, current version 2100.43.0)
/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1356.0.0)
```

### G3.1b `bun run` with the literal argument list: fail

Command: `bun run <target> --literal --no-restart`

```text
ERR {"ev":1,"pid":25853,"what":"spawned","runtime":"bun 1.4.5","isCompiled":false,"execPath":"/opt/homebrew/Cellar/bun/1.4.5/bin/bun","args":["--service","x"],"serialization":"advanced","childPid":25854}
ERR error: bunx has no --service flag. Flags for the package go after its name.
ERR {"ev":1,"pid":25853,"what":"child-exit","childPid":25854,"code":1,"signal":null,"exitCode":1,"signalCode":null}
OUT {"kind":"status","state":"error","services":[{"id":"x","status":"failed","restarts":0}]}
```

- Under `bun run`, `process.execPath` is the `bun` executable, so `spawn(process.execPath, ['--service','x'])` runs `bun --service x`. The child exits 1 and never sends `ready`.
- This is not Bun-specific. Node baseline, same literal call: `node: bad option: --service`, child exit code 9.
- Verdict: **fail** (literal call under `bun run`).

### G3.1c `bun run` with the workaround: pass

Workaround in `app.ts`: prepend the script path when the process is not a compiled binary.

```ts
const isCompiled = !!Bun && String(Bun.main).startsWith('/$bunfs/');
const selfArgs = (rest: string[]) => (isCompiled ? rest : [process.argv[1], ...rest]);
```

Measured values behind that rule:

| | `process.execPath` | `process.argv[0..1]` | `Bun.main` |
|---|---|---|---|
| compiled | `<abs path of the binary>` | `"bun"`, `"/$bunfs/root/<name>"` | `/$bunfs/root/<name>` |
| `bun run x.ts` | `/opt/homebrew/Cellar/bun/1.4.5/bin/bun` | `<bun path>`, `<abs path of x.ts>` | `<abs path of x.ts>` |

Command: `bun run <target> --ser advanced --no-restart`

```text
ERR {"ev":1,"pid":25847,"what":"spawned","runtime":"bun 1.4.5","isCompiled":false,"execPath":"/opt/homebrew/Cellar/bun/1.4.5/bin/bun","args":["<target>","--service","x"],"serialization":"advanced","childPid":25848}
ERR {"ev":1,"pid":25847,"what":"ready-received","childPid":25848,"msg":{"kind":"ready"}}
ERR {"ev":1,"pid":25847,"what":"echo-result","serialization":"advanced","tag":"small","sentLen":256,"childIsU8":true,"childCtor":"Uint8Array","childLen":256,"parentIsU8":true,"parentCtor":"Uint8Array","equal":true}
ERR {"ev":1,"pid":25847,"what":"echo-result","serialization":"advanced","tag":"big","sentLen":1048576,"childIsU8":true,"childCtor":"Uint8Array","childLen":1048576,"parentIsU8":true,"parentCtor":"Uint8Array","equal":true}
25847 25846 25742 S    bun run <target> --ser advanced --no-restart
25848 25847 25848 Ss   /opt/homebrew/Cellar/bun/1.4.5/bin/bun <target> --service x
```

- Verdict: **pass**. The workaround only affects the dev path; the shipped binary keeps the literal call, so the product requirement (single self-contained binary, no Bun on the target) is untouched.
- This also removes the old limitation "dev mode spawns nothing" (old tree): the supervisor spawns real children under `bun run` with no build step.
- `/$bunfs/` is the macOS value. The compiled-binary marker on Windows and Linux: not verified.

### G3.1d `serialization: 'json'` (asked only as a fallback): partial

`advanced` is supported, so `json` is not needed. Measured anyway, compiled and `bun run` give the same result:

```text
ERR {"ev":1,"pid":25759,"what":"echo-result","serialization":"json","tag":"small","sentLen":256,"childIsU8":false,"childCtor":"Object","parentIsU8":false,"parentCtor":"Object","equal":false}
```

- `ready` arrives with `json`. A `Uint8Array` does not survive: it arrives as a plain `Object`. Node baseline behaves the same.
- Verdict: **partial** (`ready` yes, binary payload no). Binary payloads need `advanced`.

## G3.2 supervisor SIGKILLed: child sees `disconnect` and exits

The driver sends SIGKILL to the supervisor pid, then polls `ps` for the child. The child has a `process.on('disconnect')` handler that logs and calls `process.exit(0)`.

Compiled, command `<target> --no-restart`:

```text
facts: {"ready":true,"childPid":25767,"childSawDisconnect":true,"childDead":true,"msUntilChildGone":3,"supExit":{"code":null,"signal":"SIGKILL"}}
ERR {"ev":1,"pid":25767,"what":"child-disconnect","ppidNow":1}
EXIT supervisor code=null signal=SIGKILL
PS before kill -9 supervisor
25764 25744 25742 S    <target> --no-restart
25767 25764 25767 Ss   /private<target> --service x
PS after
(no rows)
```

`bun run`, command `bun run <target> --no-restart`:

```text
facts: {"ready":true,"childPid":25856,"childSawDisconnect":true,"childDead":true,"msUntilChildGone":3,"supExit":{"code":null,"signal":"SIGKILL"}}
ERR {"ev":1,"pid":25856,"what":"child-disconnect","ppidNow":1}
PS after
(no rows)
```

- The detached child (own process group, reparented to pid 1) receives `disconnect` and exits.
- Time from SIGKILL until `ps` no longer lists the child, 12 runs: 3 ms or 21 to 22 ms (15 ms poll step).
- Verdict: **pass** in both modes.
- Not tested: a child with no `disconnect` handler; a grandchild surviving this path (old tree known gap "a crashed child's descendants are not swept"): not verified.

## G3.3 `process.kill(-pid,'SIGKILL')` kills the whole group

The child (group leader, `detached: true`) spawns a grandchild without `detached`, so it stays in the child's group. The supervisor then calls `process.kill(-child.pid, 'SIGKILL')`.

Compiled, command `<target> --with-grandchild --no-restart`:

```text
ERR {"ev":1,"pid":25784,"what":"grandchild-spawned","gcPid":25785}
ERR {"ev":1,"pid":25785,"what":"grandchild-start","ppid":25784}
ERR {"ev":1,"pid":25783,"what":"killgroup","target":-25784,"returned":true}
ERR {"ev":1,"pid":25783,"what":"child-exit","childPid":25784,"code":null,"signal":"SIGKILL","exitCode":null,"signalCode":"SIGKILL"}
PS before
25783 25744 25742 S    <target> --with-grandchild --no-restart
25784 25783 25784 Ss   /private<target> --service x --with-grandchild
25785 25784 25784 S    /private<target> --service grandchild
PS after
25783 25744 25742 S    <target> --with-grandchild --no-restart
```

`bun run`, command `bun run <target> --with-grandchild --no-restart`:

```text
ERR {"ev":1,"pid":25860,"what":"killgroup","target":-25861,"returned":true}
PS before
25860 25846 25742 S    bun run <target> --with-grandchild --no-restart
25861 25860 25861 Ss   /opt/homebrew/Cellar/bun/1.4.5/bin/bun <target> --service x --with-grandchild
25862 25861 25861 S    /opt/homebrew/Cellar/bun/1.4.5/bin/bun <target> --service grandchild
PS after
25860 25846 25742 S    bun run <target> --with-grandchild --no-restart
```

- The negative pid is accepted, `process.kill` returns `true`, child and grandchild (same `pgid`) disappear, the supervisor (different `pgid`) survives.
- Verdict: **pass** in both modes.
- A grandchild that calls `setsid` or is itself spawned `detached` leaves the group: not verified.

## G3.4 stdout status lines, stdin shutdown, stdin EOF

Compiled, command `<target>` (no arguments), driver writes `this is not json`, then `{"kind":"shutdown"}`:

```text
facts: {"ready":true,"stdoutLines":3,"stdoutOnlyStatusJson":true,"states":["starting","ready","stopping"],"invalidLineDropped":true,"supExit":{"code":0,"signal":null},"msToExit":16,"childDead":true}
OUT {"kind":"status","state":"starting","services":[{"id":"x","status":"starting","pid":25793,"restarts":0}]}
OUT {"kind":"status","state":"ready","services":[{"id":"x","status":"ready","pid":25793,"restarts":0}]}
ERR {"ev":1,"pid":25792,"what":"stdin-invalid","line":"this is not json"}
ERR {"ev":1,"pid":25792,"what":"shutdown","why":"stdin-command"}
OUT {"kind":"status","state":"stopping","services":[{"id":"x","status":"stopping","restarts":0}]}
ERR {"ev":1,"pid":25793,"what":"child-shutdown-msg"}
EXIT supervisor code=0 signal=null
```

Compiled, same command, driver closes stdin instead:

```text
facts: {"ready":true,"stdoutLines":3,"stdoutOnlyStatusJson":true,"states":["starting","ready","stopping"],"invalidLineDropped":true,"supExit":{"code":0,"signal":null},"msToExit":16,"childDead":true}
ERR {"ev":1,"pid":25795,"what":"shutdown","why":"stdin-eof"}
EXIT supervisor code=0 signal=null
```

`bun run`, command `bun run <target>`:

```text
[command] facts: {"ready":true,"stdoutLines":3,"stdoutOnlyStatusJson":true,"states":["starting","ready","stopping"],"invalidLineDropped":true,"supExit":{"code":0,"signal":null},"msToExit":16,"childDead":true}
[eof]     facts: {"ready":true,"stdoutLines":3,"stdoutOnlyStatusJson":true,"states":["starting","ready","stopping"],"invalidLineDropped":true,"supExit":{"code":0,"signal":null},"msToExit":16,"childDead":true}
```

Across every launch of every check (9 launches per driver run, 12 driver runs), driver summary line:

```text
non-status stdout lines across all runs: 0
```

- Neither the Bun runtime nor the compiled binary writes anything of its own to stdout. The child's stdout is `ignore`, so it cannot pollute the channel.
- An invalid stdin line is dropped and the supervisor keeps running.
- `{"kind":"shutdown"}` and stdin EOF both end with exit 0 and the child gone (IPC `{kind:'shutdown'}`, child exits 0).
- Verdict: **pass** in both modes.

Informational, stdin = `/dev/null` (the old gotcha from the pre-reset tree is still true under Bun): the supervisor sees EOF at once and exits 0, child gone.

```text
facts: {"supExit":{"code":0,"signal":null},"childDead":true,"why":"stdin-eof"}
OUT {"kind":"status","state":"starting",...}
OUT {"kind":"status","state":"stopping",...}
```

## G3.5 child SIGKILLed: detected, restart possible

The driver sends SIGKILL to the child pid from outside. The supervisor restarts after 200 ms.

Compiled, command `<target>`:

```text
ERR {"ev":1,"pid":25801,"what":"spawned",...,"args":["--service","x"],"serialization":"advanced","childPid":25802}
OUT {"kind":"status","state":"ready","services":[{"id":"x","status":"ready","pid":25802,"restarts":0}]}
ERR {"ev":1,"pid":25801,"what":"child-exit","childPid":25802,"code":null,"signal":"SIGKILL","exitCode":null,"signalCode":"SIGKILL"}
OUT {"kind":"status","state":"degraded","services":[{"id":"x","status":"restarting","restarts":1}]}
ERR {"ev":1,"pid":25801,"what":"spawned",...,"childPid":25812}
OUT {"kind":"status","state":"starting","services":[{"id":"x","status":"starting","pid":25812,"restarts":1}]}
OUT {"kind":"status","state":"ready","services":[{"id":"x","status":"ready","pid":25812,"restarts":1}]}
OUT {"kind":"status","state":"stopping","services":[{"id":"x","status":"stopping","restarts":1}]}
ERR {"ev":1,"pid":25801,"what":"child-exit","childPid":25812,"code":0,"signal":null,"exitCode":0,"signalCode":null}
EXIT supervisor code=0 signal=null
```

`bun run`, command `bun run <target>`:

```text
facts: {"ready":true,"pid1":25879,"exitEvent":{"ev":1,"pid":25878,"what":"child-exit","childPid":25879,"code":null,"signal":"SIGKILL","exitCode":null,"signalCode":"SIGKILL"},"restartedPid":25880,"ipcWorksAfterRestart":true,"states":["starting","ready","degraded","starting","ready","stopping"],"supExit":{"code":0,"signal":null},"pid2Dead":true}
```

- `exit` event arguments: `code=null`, `signal='SIGKILL'`. Properties after the event: `child.exitCode=null`, `child.signalCode='SIGKILL'`. A normal exit gives `code=0`, `signal=null`, `exitCode=0`, `signalCode=null`.
- The restarted child (new pid) sends `ready` and both `Uint8Array` payloads round-trip on it.
- Verdict: **pass** in both modes.

## Node baseline (not part of the gate)

`node app.ts` (Node v26.13.0 type stripping) gives the same verdicts as `bun run` for every check, including the literal-argument failure. Transcript: `evidence/node.log`. No behavioral difference between Bun 1.4.5 and Node was observed in these checks.

## Corrections made during the spike

Both are spike-code defects, not runtime behavior. Stated so the numbers above are not misread.

1. Driver, G3.5: the first version required 4 `echo-result` events in total. The driver kills the first child right after `ready`, sometimes before its 1 MiB echo returns, so the count was 3 and the check reported `partial` in 5 compiled runs. The assertion now requires both payloads to round-trip on the restarted child (events after the second `ready`). Not weakened: it is the property the check is about.
2. App: with stdin = `/dev/null` the first version printed `ready` after `stopping`, because the child's `ready` arrived after shutdown began. The supervisor now ignores `ready` while stopping. The product supervisor needs the same guard.

## Findings outside the checks

- `bun build --compile` left a hidden file `.<hash>-00000000.bun-build` (88,661,024 bytes, read-only) in the current directory on 3 of 3 builds. Run the build with cwd outside the repo, or git-ignore `*.bun-build`. The cause was not investigated: not verified whether it is a Bun 1.4.5 defect or specific to this machine.
- First launch of a freshly copied binary was slow once: a shutdown written 1.5 s after launch arrived before the child's `ready`. Not measured further (cold start is G2.5): not verified.

## Not verified

- Linux (glibc, musl) and Windows: every G3 check. Windows has no process groups; the `taskkill /pid /T /F` route is not verified.
- Compiled-binary detection marker (`/$bunfs/`) on Windows and Linux.
- Child without a `disconnect` handler; grandchild fate when the supervisor is SIGKILLed.
- A grandchild that leaves the process group.
- IPC payloads above 1 MiB, and IPC throughput.
- The real Nest supervisor and gateway: this spike uses a plain script with the same spawn options.
- `--minify` and `--bytecode` builds for these checks.

## Cleanup

- `df -h .` before: 460Gi size, 407Gi used, 29Gi available. After: 412Gi used, 23Gi available. The G3 scratch dir measured 339M (`du -sh`); the rest of the difference comes from other work on the machine during the same period, not from G3.
- No process left running (`pgrep -fl 'g3-bin|renamed app|g3-spawn-ipc'` printed nothing). No container was used.
- The scratch dir `/tmp/lan-g3.s2rrmP` (339M: two copies of the binary, three `.bun-build` leftovers, logs) was NOT deleted: the agent sandbox blocked `rm -rf`. It has to be removed by hand.
