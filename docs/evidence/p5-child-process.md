# P5 child process evidence

Question: can one shipped executable run extension backends as supervised child processes without embedding another runtime per extension?

Scope: spike in `tools/spikes/p5-child-process/`. Not product code. Everything not listed below is "not verified".

## Environment (measured)

- `bun --version`: `1.4.5` (`/opt/homebrew/bin/bun`)
- `node --version`: `v26.13.0` (`/Users/hugovirgen/.nvm/versions/node/v26.13.0/bin/node`)
- OS: Darwin 27.2.0 (from session environment). CPU arch: not verified.
- Compile: `bun build --compile tools/spikes/p5-child-process/parent.ts --outfile <scratch>/bin/ext-parent` → exit `0`
- Binary: `<scratch>/bin/ext-parent`, 89160066 bytes
- sha256: `c1b5552f13690ea376e0d0ae7a4f3952b1e3fc7119679cfa650582e75c693c3c`

`<scratch>` is a `mktemp -d` directory outside the repo; it is deleted after the runs.

## Runs

All runs use `/usr/bin/env -i` (empty environment, empty PATH) with cwd = an empty `mktemp -d` directory. `child.js` is the repo file, passed by absolute path.

### (a) External node child, absolute path from env: PASS

```
/usr/bin/env -i EXT_RUNTIME=/Users/hugovirgen/.nvm/versions/node/v26.13.0/bin/node \
  EXT_SCRIPT=<repo>/tools/spikes/p5-child-process/child.js <scratch>/bin/ext-parent ok
exit=0
stdout: CHILD_MARKER mode=ok
        PARENT_RESULT code=0 signal=null
stderr: (empty)
```

### (b) Compiled executable as the script runtime

Known switch: `BUN_BE_BUN=1`. The string `BUN_BE_BUN` is present in the Bun 1.4.5 binary (`grep` match in `/opt/homebrew/Cellar/bun/1.4.5/bin/bun`). It is not listed in `bun --help` (grep for `BUN_BE` and `compile` finds no such entry). Bun docs were not consulted, so the behavior is only verified by the run below.

```
/usr/bin/env -i EXT_RUNTIME=<scratch>/bin/ext-parent EXT_SCRIPT=<repo>/.../child.js \
  EXT_CHILD_ENV=BUN_BE_BUN=1 <scratch>/bin/ext-parent ok
exit=0
stdout: CHILD_MARKER mode=ok
        PARENT_RESULT code=0 signal=null
```

WORKED: `BUN_BE_BUN=1` (child.js ran through the compiled executable).

Control, no switch (`EXT_CHILD_ENV` empty). The child re-runs the parent code instead of child.js:

```
exit=64
stdout: PARENT_RESULT code=64 signal=null
stderr: parent: EXT_RUNTIME and EXT_SCRIPT are required
```

DID NOT WORK: argv[0] dispatch. A symlink named `bun` to the binary, run without the switch, behaves like the control (exit 64, same stderr).

Not tested: other undocumented switches beyond `BUN_BE_BUN` and the argv0 symlink; `--compile-exec-argv`.

### (c) Child crash and spawn failure

```
exit3:    /usr/bin/env -i EXT_RUNTIME=<node> EXT_SCRIPT=<child.js> ext-parent exit3
  exit=3
  stdout: CHILD_MARKER mode=exit3 / PARENT_RESULT code=3 signal=null

sigkill:  /usr/bin/env -i EXT_RUNTIME=<node> EXT_SCRIPT=<child.js> ext-parent sigkill
  exit=137   (parent reports 128 + 9)
  stdout: CHILD_MARKER mode=sigkill / PARENT_RESULT code=null signal=SIGKILL

bad path: /usr/bin/env -i EXT_RUNTIME=<scratch>/no-such-runtime EXT_SCRIPT=<child.js> ext-parent ok
  exit=127
  stdout: (empty)
  stderr: parent: spawn failed runtime=<scratch>/no-such-runtime code=ENOENT message=ENOENT: no such file or directory, ...
```

Result: the parent gets the child's exit code and signal, and reports spawn failures on stderr with a non-zero exit. Only SIGKILL was tested.

### Restart budget (simulated clock)

`restart-budget.ts` imports `apps/api-gateway/src/supervisor/restart-policy.ts` read-only (`RestartBudget`, window 60000 ms, max 3):

```
t=0ms restarts_in_window_before=0 verdict=ALLOWED expected=ALLOWED
t=10000ms restarts_in_window_before=1 verdict=ALLOWED expected=ALLOWED
t=20000ms restarts_in_window_before=2 verdict=ALLOWED expected=ALLOWED
t=30000ms restarts_in_window_before=3 verdict=REFUSED expected=REFUSED
t=59999ms restarts_in_window_before=3 verdict=REFUSED expected=REFUSED
t=60000ms restarts_in_window_before=2 verdict=ALLOWED expected=ALLOWED
t=60001ms restarts_in_window_before=3 verdict=REFUSED expected=REFUSED
BUDGET_OK
exit=0
```

Not verified: the real parent does not restart children. The budget was exercised only against the policy class with a simulated clock. Backoff (`backoffMs`) was not exercised.

## Verdict

S6 P5: PASS.

- Case (a) works under `env -i`: exit code 0 and stdout marker `CHILD_MARKER` returned.
- Case (b) also works with `BUN_BE_BUN=1`, but this is an undocumented switch in Bun 1.4.5 (not in `bun --help`). Treat it as a risk until it is confirmed in Bun docs.
- The restart budget (3 per 60 s, 4th refused) is enforced in the simulated run.

## Not verified

- Linux, Docker, arm64/amd64 targets.
- The real restart supervision loop wired to child processes.
- Real extension backends (Nest or otherwise).
- RSS, cold start, and the 89 MB binary size against S5 budgets.
- Signals other than SIGKILL; large child stdout.
- That the child env contains only `EXT_CHILD_ENV` variables. This follows from the `spawn` `env` option, not from a separate measurement.
- Bun docs for `BUN_BE_BUN`.

## Probe interface

The parent reads only environment variables (it runs under `env -i`): `EXT_RUNTIME` (absolute path of the runtime executable: node, or the compiled parent itself), `EXT_SCRIPT` (absolute path of the extension entry script) and `EXT_CHILD_ENV` (comma-separated `KEY=VALUE` pairs; the child receives only those). Arguments after the parent executable are forwarded to the child script. A spawn failure is reported on stderr with a non-zero exit and is never swallowed. The restart-budget script drives the repository's `RestartBudget` with a simulated clock.
