# P4: service worker caching of runtime-loaded remotes

[Home](../../README.md) | [Docs](../README.md)

Probe P4 of `odd/tasks/extension-probes.md` (S6). Every fact below comes from a command run on 2026-12-01 (local time) in this repository or its probe folder. Anything not measured is written "not verified".

## Verdict

PASS for scenarios 1 to 4, measured with `bash tools/spikes/p4-sw-remotes/run.sh spki` (exit 0, final code). The real Angular service worker (`ngsw-worker.js` 22.3.0) cached a remote that was not part of any build, served it from `/plugins/<id>/<hash>/` through the compiled gateway, and kept serving it with the gateway stopped (scenario 2). After a restart with a new versioned remote and a new `ngsw.json`, the page picked up the new version after one reload (scenario 3). Scenarios 2 and 3 use only the `assetGroups` and `dataGroups` config; no custom worker code was added.

Scope of the claim: one machine (macOS 27.2.1, arm64), one Chromium build (159.0.8154.6), two runs of the final code with different ports (both PASS), a leaf-key pin for TLS (not CA trust, see "TLS").

## Binary used

The parent rebuilt `dist/api-gateway` after stripping comments from product files and re-running the gates (comment-only change). The current binary was used as-is; this probe did not build.

| Item | Value | Source |
|---|---|---|
| `dist/api-gateway` sha256 | `dd8f251b88ead4ba6bd0f85c8f9e0fd4fa3de6cd26693c319e1167d1af00f63f` | `shasum -a 256 dist/api-gateway`; also printed by the run (`P4 binary ... sha256=`) |
| `dist/api-gateway` size | 98,439,810 bytes | `stat -f '%z'`; also printed by the run |
| `dist/api-gateway` mtime | 2026-12-02T00:17:05Z (the run prints it) | run log |
| P1 recorded sha256 | `3db363364fe11b039bd850edf299336248d2ea4804a4d3023d1ae2c3bdf40412`, 98,439,810 bytes | `docs/evidence/p1-federation-https.md` |

P1 recorded an earlier build of the same source, before the comment strip. The sha256 differs, and the size is the same. The probe copies the binary into its scratch base (P1's shape) and runs the copy.

## Versions

| Item | Value | Source |
|---|---|---|
| Node | v26.13.0 | run log (`node v26.13.0 playwright 1.65.1`) |
| Playwright | 1.65.1 (exact pin, `pnpm add --save-exact` in scratch) | run log |
| Chromium | Chrome for Testing 159.0.8154.6 | `browser.version()` in run log |
| `@angular/service-worker` | 22.3.0 (matches the `catalog` entry) | `require('<pkg>/package.json').version` |
| `ngsw-worker.js` sha256 | `29992f01c93eb0ee06c61c91743af381799231ee75ff8342a9e70e4cd98702b3` (package and scratch copy) | run log (`P4 ngsw-worker.js sha256=`) |
| Worker driver version | 22.3.0 (`Driver version: 22.3.0` in `/plugins/ngsw/state`) | state output |

## Probe files

| Path | Role |
|---|---|
| `tools/spikes/p4-sw-remotes/run.sh` | runner: scratch dir with `mktemp -d` under `$TMPDIR`, Playwright pinned through `pnpm add --save-exact` and `pnpm dlx playwright@1.65.1 install chromium` (browsers path inside scratch), then the driver; scratch removed on exit |
| `tools/spikes/p4-sw-remotes/probe.ts` | driver: copies the binary, generates certs with the binary's own `--generate-certs`, builds `plugins/`, runs the real `ngsw-config` CLI, drives Chromium through scenarios 1 to 5 |
| `tools/spikes/p4-sw-remotes/ngsw-config.json` | config under test: asset group `shell` (`/p4/index.html`, `/p4/loader.js`), data group `plugins` (`/plugins/**`, `performance`, `maxAge` 30d, `maxSize` 50), `navigationUrls` `/plugins/p4/**` |
| `tools/spikes/p4-sw-remotes/ngsw-config.nogroup.json` | negative-control config: same shell group, `dataGroups` empty |
| `tools/spikes/p4-sw-remotes/app/p4/index.html` | shell; registers `/plugins/ngsw-worker.js` with scope `/plugins/` and `updateViaCache: 'none'` |
| `tools/spikes/p4-sw-remotes/app/p4/loader.js` | shell asset; dynamic-imports `/plugins/acme-remote/5e1f0c9a/widget.js` and writes the marker to `document.body.dataset` (the driver rewrites the hash to `9b2d7e41` for version 2) |

Run: `bash tools/spikes/p4-sw-remotes/run.sh spki`. The driver takes the TLS mode as argument; only `spki` was needed (see "TLS").

## Commands and exit codes

| Command | Exit | Observed |
|---|---|---|
| `shasum -a 256 dist/api-gateway` | 0 | `dd8f251b…f63f` |
| `node <pkg>/ngsw-config.js --help` | 1 | `ERR_INVALID_ARG_TYPE`: the CLI takes no flags; arguments are `<distDir> <config> [baseHref]`, resolved against the cwd |
| `node <pkg>/ngsw-config.js <abs-distDir> <abs-config>` | 1 | `ENOENT`: absolute paths are joined onto the cwd |
| `node <pkg>/ngsw-config.js plugins ngsw-config.json /plugins/` (cwd = scratch base) | 0 | wrote `plugins/ngsw.json` (run by the driver on every run) |
| `bash tools/spikes/p4-sw-remotes/run.sh spki` (first final run, before the `cache` option was removed, see below) | 0 | `VERDICT PASS`; scenarios 1 to 4 PASS, 5 INFO |
| `bash tools/spikes/p4-sw-remotes/run.sh spki` (final code) | 0 | `VERDICT PASS`; scenarios 1 to 4 PASS, 5 INFO; `gateway final stop not running` |

Changed between the two runs: the `/plugins/ngsw/state` fetch had a `cache` option, which the S1 forbidden-term grep flagged (the option value). The option was removed; the worker answers that path itself, so the option does not change what is requested. The first run used the same flow and passed; the final run is the one in the table below.

## TLS

- Registration succeeded with only `--ignore-certificate-errors-spki-list=<base64 sha256 of the leaf SPKI>` (the P1 flag). No fallback was used.
- That flag is a pin on the leaf key. It does **not** make Chromium trust the generated CA. The CA was not installed in any keychain (the printed `trustCommandMacos` was not run).
- Node's TLS client (`tls.connect` with `ca` set to the generated CA) verified the same gateway on both runs: `authorized: true`, TLSv1.3.
- Not verified: whether Chromium registers the worker under the OS-trusted CA (not tried); whether other Chromium versions accept the SPKI flag for service workers.
- The two fallback modes `localhost` (`--allow-insecure-localhost`) and `all` (`--ignore-certificate-errors`) exist in the driver but were not run, because the SPKI mode registered.

## Scope and config findings

- The worker at `/plugins/ngsw-worker.js` registered with scope `https://127.0.0.1:<port>/plugins/`. Measured: the remote at `/plugins/acme-remote/<hash>/widget.js` was served by the worker (`fromServiceWorker=true`) in scenarios 1, 2, 3 and 5. The `/plugins/p4/` location from the spec's example would not have covered that path; not run for comparison.
- `/plugins/ngsw/state` answered `200` through the page while controlled (scenarios 1, 3). Not verified: the response when the page is not controlled.
- The CLI applies the base href to `index`, asset URLs and data-group patterns (`/plugins/**` becomes `\/plugins\/.*`), but **not** to `navigationUrls`: input `/p4/**` came out as `^\/p4\/.*$`, which never matches under `/plugins/`. Fixed by writing the full path (`/plugins/p4/**`).
- Data-group cache keys in the LRU and age tables contain the origin twice (`…/https://127.0.0.1:<port>/plugins/…`). Observed in the cache listing; its effect on eviction is not verified.
- The state text lists several versions when old pages are still open (clients stay on the old version until they navigate). After the reload in scenario 3, the controlling client moved to the new version.

## Scenario table (final code run)

Each scenario's command is `bash tools/spikes/p4-sw-remotes/run.sh spki`; the driver runs them in order in one process. The stop lines are gateway exit codes from `stopGateway`.

| # | Scenario | Result | Observed |
|---|---|---|---|
| 1 | First load online: worker registers, remote imported, marker printed, `/plugins/ngsw/state` shows the active version | PASS | `registration`: scope `…/plugins/`, active `ngsw-worker.js`, state `activated`. Dataset `{"marker":"p4-remote-marker-v1-4c1a"}` on the first load and after a reload. Controller set. `/plugins/ngsw/state` `200`, hash `e513026a…8cc6e8fc65f6d5c3db3b3cf8d248e4`. Remote `200 fromServiceWorker=true`. Data cache holds `/plugins/acme-remote/5e1f0c9a/widget.js`. Page errors: none. |
| 2 | Stop gateway (stdin closed), reload: marker printed from cache; remote from the data-group cache | PASS | Gateway stop `code=0 signal=null forced=false`. TCP to the https port: `ECONNREFUSED`. Dataset `{"marker":"p4-remote-marker-v1-4c1a"}`. Remote `200 fromServiceWorker=true` with the gateway down: the worker answered from the data cache (network was not possible). Page errors: none. |
| 3 | New version `9b2d7e41` + new `ngsw.json`, restart gateway, `registration.update()`, reload: new marker, state shows new version | PASS | Restart ready. `update requested`. Worker detected new hash `3cb56709…a092` in the state text. Reloads needed: 1. Dataset `{"marker":"p4-remote-marker-v2-8e07"}`. Remote v2 `200 fromServiceWorker=true`. State lists `3cb56709…` (latest, controlling client) and `e513026a…` (old version, still held by two older pages). Data cache holds both v1 and v2 remotes. |
| 4 | Negative control: remote under a path no group matches, offline | PASS | Variant config `ngsw-config.nogroup.json` (no data group), fresh browser context. Gateway stop `code=0`. TCP `ECONNREFUSED`. Dataset `{"error":"TypeError: Failed to fetch dynamically imported module: …/plugins/acme-remote/9b2d7e41/widget.js"}`; no marker. The remote response was `504 fromServiceWorker=true` (the worker's synthetic answer to the failed network fetch). |
| 5 | Unmatched URL online: network fall-through or error (research said not verified) | INFO: network fall-through | Variant config, gateway up. Dataset marker v2 printed. Page `fetch` of the same URL: `200`. Remote `200 fromServiceWorker=true`. Data cache holds no remote entry (only the shell). So the worker passed the request through to the network without caching it. |

Scenario 4 uses a different remote version (`9b2d7e41`) and a different config than scenario 2 (`5e1f0c9a`, data group). The control is not a same-URL, same-config pair: it shows that the variant without a data group fails offline for the version the variant serves. A same-URL control was not run.

## Design decisions (measured or not)

- Worker and `ngsw.json` at `/plugins/` (scope `/plugins/`): measured; covers `/plugins/<id>/<hash>/` (see "Scope and config findings").
- Data-group strategy `performance` (cache first), `maxAge` 30d, `maxSize` 50: justified by versioned, immutable remote URLs. Measured: offline reload was served from cache (scenario 2). Not verified: `freshness` (network first) or any other `maxAge`/`maxSize` value.
- `updateViaCache: 'none'`: not compared to the default. Not verified whether the default would have changed the update result.

## Not verified

- The OS-trusted CA path (no keychain change was made, and the probe did not use `security`).
- Browser restart: all scenarios ran in one browser process; scenario 2 used the same context as scenario 1. Persistence across a Chromium restart is not measured.
- Whether one reload is always enough after `registration.update()`: one run needed one reload; not measured across runs or with a longer gap.
- Whether `Active` in Angular's state text is the controlling version; the controller and client list were used instead.
- Timing of any step (no timings were taken, per the machine-busy rule).
- Any other platform (Linux, Windows) or device (phone, Tauri webview).

## Scope checks

- S1: word-boundary, case-insensitive grep over `tools/spikes/p4-sw-remotes` and this doc for the S1 forbidden terms: no match (exit 1).
- S3: the binary's own `--generate-certs` CA and leaf were used (no new cert tool).
- S8: no change to `tools/spikes/package.json`, `tools/spikes/tsconfig.json` or `pnpm-lock.yaml`; Playwright installed only in scratch, through `pnpm add` and `pnpm dlx`; no nx or pnpm gate run; the binary was not built; no commit; scratch under `$TMPDIR`.
- Code comments: none in `probe.ts`, `run.sh`, `app/p4/*` or the config files (grep for comment markers returns no match).

## Environment

| Item | Value | Source |
|---|---|---|
| `/System/Volumes/Data` before (available) | 37,623,900 KB (92% used) | `df -k` at the start of this turn |
| `/System/Volumes/Data` after (available) | 37,629,708 KB (92% used) | `df -k` after the final run and cleanup |
| Scratch | `run.sh` removes its own scratch dir on exit (trap `rm -rf`); the final run's removal is confirmed by `ls` returning nothing under `$TMPDIR` | run output |
