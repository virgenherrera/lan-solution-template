# P1: a runtime disk remote over https, imported by headless Chromium

[Home](../../README.md) | [Docs](../README.md)

Probe P1 of `odd/tasks/extension-probes.md` (S6). Every fact below is from a command in this repository or its probe folder, run on 2026-12-01 (UTC 2026-12-01/02). Anything not measured is written "not verified".

## Verdict

P1 PASS, measured with `tools/spikes/p1-disk-remote/run.sh` (exit 0). Chromium loaded a page from the gateway over https, the page imported a remote module from `<base>/plugins`, and the marker printed. The same marker printed after a stop and a start of the gateway with the same dir, and the dir tree hashes did not change.

TLS caveat: Chromium did **not** trust the generated CA. It was launched with a pin on the leaf key (see "TLS"). Node's TLS client verified the same leaf against the generated CA (`authorized: true`).

## Versions and artifact

| Item | Value | Source |
|---|---|---|
| macOS | 27.2.1 (build 26B131) | `sw_vers` |
| Node | v26.13.0 | `node -v` |
| Bun | 1.4.5 | `bun -v` |
| pnpm (repo) | 12.23.0 | `pnpm -v`; the run used pnpm 12.25.1 for `pnpm add` and `pnpm dlx` |
| Playwright | 1.65.1 (exact pin) | `pnpm add --save-exact playwright@1.65.1` in the scratch dir |
| Chromium | Chrome for Testing 159.0.8154.6 (playwright chromium v1255) | `pnpm dlx playwright@1.65.1 install chromium`, and `browser.version()` in the probe |
| Gateway binary | `dist/api-gateway`, 98,439,810 bytes | `ls -l dist/api-gateway` |
| Gateway sha256 | `3db363364fe11b039bd850edf299336248d2ea4804a4d3023d1ae2c3bdf40412` | `shasum -a 256 dist/api-gateway` |

Build: `pnpm nx run api-gateway:build --skip-nx-cache` exit 0 (the `test:e2e` gate rebuilt the binary; the sha above is the one the final P1 run used, recorded by the probe as `binary sha256`).

Playwright 1.65.2 was published on 2026-12-01T18:46Z, less than the 1440-minute `minimumReleaseAge`, so it was not used.

## Commands and exit codes

| Command | Exit | Observed |
|---|---|---|
| `pnpm nx run api-gateway:build --skip-nx-cache` (before the seam) | 0 | build of the pre-seam gateway |
| `bun test --timeout 60000 ./src/plugins-disk.e2e.test.ts` in `tests/api-gateway`, before the seam (RED) | 1 | test 1 `...served over https with the embedded-asset rules...`: `expect(received).toBe(expected)`, expected 200, received 404 at the first GET after the plugin files were written. Test 2 (traversal and missing dir) passed already: 400 for `..`, 404 for a missing dir. |
| `pnpm nx run api-gateway:build --skip-nx-cache` (after the seam) | 0 | build of the seam gateway |
| `bun test --timeout 60000 ./src/plugins-disk.e2e.test.ts`, after the seam (GREEN) | 0 | `2 pass`, `0 fail`, `23 expect() calls` |
| `bash tools/spikes/p1-disk-remote/run.sh` (final, the verdict run) | 0 | `P1 VERDICT PASS` |
| `pnpm run test:static` | 0 | `Successfully ran target test:static for 4 projects and 1 task they depend on` (api-gateway, config, tls, migrations generate:check) |
| `pnpm run test:types:quick` | 0 | `Successfully ran target test:types for 8 projects` |
| `pnpm nx run-many -t test:e2e --skip-nx-cache --output-style=stream` | 0 | api-gateway-e2e: `99 pass`, `0 fail`, `272 expect() calls`, `Ran 99 tests across 2 files`; desktop-e2e: `10 pass`, `0 fail`, `29 expect() calls` |

## P1 run: the probe output (excerpts)

The probe is `tools/spikes/p1-disk-remote/probe.ts`, run by `run.sh` from a `mktemp -d` scratch dir that `run.sh` removes on exit.

```text
P1 binary source=/Users/hugovirgen/projects/nodejs/lan-solution-template/dist/api-gateway mtime=2026-12-02T00:06:22.106Z
P1 binary sha256 3db363364fe11b039bd850edf299336248d2ea4804a4d3023d1ae2c3bdf40412
P1 generate-certs exit=0 stdout={"caSha256":"d41208036f60baaadfcd3631131087af86dd58731b1767f35ff540f914cc7c1f", ... }
P1 leaf SPKI sha256(base64)=Iy448beeQuk0U1Ps0MuF1QMJQBxxuV1LwRhX/AoZV0E=
P1 plugin dir written at 2026-12-02T00:14:21.568Z (after binary mtime 2026-12-02T00:06:22.106Z)
P1 plugins tree before run:
72b2d9ac8f1f6ab17187fc5c9a190b58026de7c4a6178f7eb7ed786562590b2e  acme-remote/5e1f0c9a/probe.html
62df183eeb82dad0c7b1554b99a7bc8cf149271e18d636d606f0bacc75d0adc1  acme-remote/5e1f0c9a/remoteEntry.json
55a73f20077984082afad70cbe421252c8d49f73cc2afdccdeffcc00398941cd  acme-remote/5e1f0c9a/widget.js
P1 node v26.13.0 playwright 1.65.1
P1 [first start] gateway pid=85363 ready
P1 [first start] node tls to 127.0.0.1:50621 verified against generated CA: {"authorized":true,"error":null,"protocol":"TLSv1.3"}
P1 [first start] chromium 159.0.8154.6 GET https://127.0.0.1:50621/plugins/acme-remote/5e1f0c9a/probe.html status=200
P1 [first start] page dataset {"marker":"p1-remote-marker-7d3a"}
P1 [first start] MARKER printed=p1-remote-marker-7d3a expected=p1-remote-marker-7d3a result=PASS
P1 [first start] stop: code=0 signal=null forced=false
P1 [first start] gateway stderr: supervisor: stopping (stdin eof)
P1 [after restart] gateway pid=85369 ready
P1 [after restart] node tls to 127.0.0.1:50621 verified against generated CA: {"authorized":true,"error":null,"protocol":"TLSv1.3"}
P1 [after restart] chromium 159.0.8154.6 GET https://127.0.0.1:50621/plugins/acme-remote/5e1f0c9a/probe.html status=200
P1 [after restart] page dataset {"marker":"p1-remote-marker-7d3a"}
P1 [after restart] MARKER printed=p1-remote-marker-7d3a expected=p1-remote-marker-7d3a result=PASS
P1 [after restart] stop: code=0 signal=null forced=false
P1 plugins tree unchanged across restart: true
P1 VERDICT PASS
```

Ports are chosen per run. The `[after restart]` stop line and the gateway stdout are in the run log, not excerpted here.

The page is served from the same dir as the remote (`probe.html`, `remoteEntry.json`, `widget.js`). It reads `remoteEntry.json`, takes `exposes['./widget']`, and runs `import()` on it. The remote is a federation-shaped manifest written by the probe, not a real Angular Native Federation build.

## TLS

- The leaf came from the binary's own `--generate-certs` (S3). The probe did not run the printed `trustCommandMacos`, so the CA is **not** in the macOS keychain. Not verified: whether the system trusts the CA.
- Chromium was launched with `--ignore-certificate-errors-spki-list=<base64 sha256 of the leaf SPKI>`. That flag ignores certificate errors for that one key. It is a pin on the leaf, not CA trust. Limitation.
- Not verified: Chromium with the CA trusted through the OS, and Chromium without the SPKI flag (no negative control was run).
- Node's `tls.connect` to `127.0.0.1` with `ca` set to the generated CA returned `authorized: true`, `TLSv1.3`, on both starts.

## Dir timing and read mode

- The binary was built at 2026-12-02T00:06:22Z; the plugin dir was written at 2026-12-02T00:14:21Z, after the build.
- The dir is read on each request (`apps/api-gateway/src/serve-blob/disk-asset.source.ts`). The source does not cache the dir or its files. Each request reads the file into memory and computes its ETag (sha256 of the bytes, first 32 hex chars).
- Not verified: performance of per-request reads and hashing for large remotes.

## Not verified

- Stage 2, a real Angular Native Federation remote (not built: it waits for this P1 result).
- P2 to P6, the phone, and Tauri. P6 (phone trust of the private CA) was not checked.
- Restart beyond one stop and start per run; supervisor SIGKILL while the remote is loaded.
- Behavior on Windows and Linux.

## Would this block stage 2?

Measured: nothing in the probe blocked this shape. Same-origin `import()` of a `text/javascript` file, a JSON manifest served `no-cache`, and an html page under `/plugins/` all worked. Not verified, and needed by stage 2: how Angular Native Federation's runtime requests `remoteEntry.json` and its chunks, and whether hashed chunk names need the immutable cache rule (the probe uses no hashed names).

## Probe interface

`run.sh` creates the scratch directory outside the repository and runs everything under `env -i`: `node probe.ts <scratchDir> <playwrightEntryFile> <gatewayBinary>`. The plugin directory is created after the binary was copied from the build output. Chromium is launched with `--ignore-certificate-errors-spki-list` taking base64(sha256(SPKI)) of the leaf key, so the generated CA is not what the browser trusted. The gateway is stopped by closing stdin (the supervisor's EOF shutdown), with SIGKILL only if it does not exit in 15 s. Node's TLS client sends no SNI for an IP host.
