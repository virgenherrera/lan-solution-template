# P7 result: SQLite vector search in a compiled Bun binary (correctness, no timing)

Date: 2026-12-01. Spec: `odd/tasks/extension-probes.md`, T6 harness part, S1, S4, S5, S6 (P7), S8. Code: `tools/spikes/p7-vectors/`. Nothing committed.

## Question

Can the compiled single binary ship SQLite vector search on macOS arm64 and linux arm64/amd64, with the pure TypeScript exact scan or with the sqlite-vector 1.1.2 extension, with identical top-k results?

## Verdict

| Target | Binary | Exit | Top-k identical (a) vs (b), 20 queries, k=10 | (a) equals pinned value | `env -i` from empty dir |
|---|---|---|---|---|---|
| darwin-arm64 (host) | with-extension | 0 | 20/20 | yes | yes (empty before and after) |
| darwin-arm64 (host) | ts-only | 0 | not applicable | yes | yes |
| linux-arm64 (docker, `linux/arm64`) | with-extension | 0 | 20/20 | yes | yes |
| linux-arm64 (docker, `linux/arm64`) | ts-only | 0 | not applicable | yes | yes |
| linux-x64 (docker, `linux/amd64`, emulated) | with-extension | 0 | 20/20 | yes | yes |
| linux-x64 (docker, `linux/amd64`, emulated) | ts-only | 0 | not applicable | yes | yes |

PASS on all three targets under S6, for the TS scan and for the extension.

- The extension loaded on every target. On macOS it needed the G1 workaround (`setCustomSQLite` with the embedded `libsqlite3.dylib`). On linux it loaded with Bun's default SQLite and no `setCustomSQLite`.
- (a) gives the same top-k on all three targets, checked against the pinned value.

## Commands

Each line below was run from the repo root:

```
tools/spikes/p7-vectors/run.sh darwin-arm64
tools/spikes/p7-vectors/run.sh linux-arm64
tools/spikes/p7-vectors/run.sh linux-x64
tools/spikes/p7-vectors/run.sh darwin-arm64 --n 200 --d 1536 --k 5
```

Each run prints the harness table for two binaries (with-extension and ts-only), the binary sizes and sha256s, and a final exit table. Exit is non-zero on any mismatch. The harness takes no timings.

Negative check (exit path): a scratch copy of `tools/spikes/p7-vectors` with a wrong pin in `pins/expected.json` (first 16 hex digits replaced by zeros), run with `run.sh darwin-arm64`. Observed: `(a) equals pinned fixture value | no (pinned 0000...)`, `verdict (a) ts | FAIL`, `exit | 1`, `run.sh exit=1`. The scratch copy could not be deleted by this session's safety hook (see Housekeeping).

## Results (final runs, fixture n=1000 d=384 k=10, 20 queries, seed 42)

| Target | Bun | SQLite runtime (with-extension) | SQLite runtime (ts-only) | sqlite-vector | Route for loadExtension | (a) ts top-k sha256 | (b) identical to (a) | First differing query |
|---|---|---|---|---|---|---|---|---|
| darwin-arm64 | 1.4.5 | 3.50.2 (embedded `libsqlite3.dylib`, `setCustomSQLite`) | 3.54.0 (Apple, bundled by Bun) | 1.1.2 | `setCustomSQLite` (G1 workaround) | `1774118599100c6d220a7505d644a385ed5025e6050b114b9e752207ef9bd396` | 20/20 | none |
| linux-arm64 | 1.4.5 | 3.54.1 | 3.54.1 | 1.1.2 | default `bun:sqlite`, no `setCustomSQLite`: `loadExtension ok` | same | 20/20 | none |
| linux-x64 | 1.4.5 | 3.54.1 | 3.54.1 | 1.1.2 | default `bun:sqlite`, no `setCustomSQLite`: `loadExtension ok` | same | 20/20 | none |

Top-1 agreement with the query's cluster (evidence only, not a pass criterion): 20/20 on every target.

Non-fixture run (`--n 200 --d 1536 --k 5`, darwin-arm64): exit 0, `loadExtension ok`, (b) 20/20 identical to (a), fixture pin not applicable.

## Binaries

Sizes in bytes, sha256 from the final runs (`shasum -a 256` on the compiled file):

| Target | with-extension bytes | with-extension sha256 | ts-only bytes | ts-only sha256 | Difference (with minus ts-only) |
|---|---|---|---|---|---|
| darwin-arm64 | 91191042 | `13f977801d6b6e5e80e681a30d2cce978f88e3983f8f948eea168d2262b92c55` | 89160066 | `b5155feacbbb34cce12b8a6ec3ef176f801d9bcb9db231ed3ecda422db7d7208` | 2030976 (embeds `libsqlite3.dylib` 1812800 + `vector.dylib` 190736) |
| linux-arm64 | 109431800 | `3a3ee37e75c7eb2ad2d217cba0e716655e78601a83235b5738b645bfa4828514` | 109300728 | `ce199c7d568cb88819e984f05a416ab33884031b71e8085d7985fd6c1b6fe839` | 131072 (embeds `vector.so` 146032) |
| linux-x64 | 109467824 | `14b51a0bc6b1117af8dda9964b79a6be4049a61c4af1a49a3cf51662ca06e412` | 109217968 | `cb286326f42c882aca6c150aaea49bbe1143c850ce726d01c0e4a0c4e2227f95` | 249856 (embeds `vector.so` 248760) |

Repeated linux builds gave the same sha256 (linux-x64 `14b51a0b...` appeared in two full runs; linux-arm64 `3a3ee37e...` in two). The darwin binary sha changed once, when the harness source changed. Linux sizes differ slightly from the raw asset sizes because of Bun's embedding; the cause is not verified.

## Pins and provenance

`pins/natives.json`, verified by `fetch-natives.ts` on every run:

| Asset | Tarball integrity (sha512) | Library sha256 | Source of pin |
|---|---|---|---|
| `@sqliteai/sqlite-vector-darwin-arm64@1.1.2`, `vector.dylib` | verified, `sha512-9BkSBlrT...` | `51e3346e...1848` | copied from `archive/pre-bun-reset:tools/vector/sqlite-vector-1.1.2.json` |
| `@sqliteai/sqlite-vector-linux-arm64@1.1.2`, `vector.so` | verified, `sha512-waRqD9Ov...` | `3c485977...5668` | same archive file |
| `@sqliteai/sqlite-vector-linux-x86_64@1.1.2`, `vector.so` | verified, `sha512-dIvF3i+L...` | `0ce75607...1d51b` | same archive file |
| `@effect-native/libsqlite@3.51.0`, `darwin-aarch64/libsqlite3.dylib` | verified, `sha512-7zRhTgNp...` (same integrity as G1.2b, re-checked here) | `9d588804...2dd4ec9d60` (same as G1) | G1.2b |

The darwin pins are the same values G1 used. The linux sqlite-vector pins are the archive values; the linux tarballs were fetched and checked against them. Linux `libsqlite` was not used.

`pins/expected.json` pins the fixture result: sha256 of `JSON.stringify(top-10 id lists for 20 queries)` = `1774118599100c6d220a7505d644a385ed5025e6050b114b9e752207ef9bd396`. The value was observed from the first darwin-arm64 run, then pinned. Linux runs compare against it, so cross-target identity of (a) is enforced by the exit code.

## Harness design (facts from the code)

- Dataset: `documents (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, text TEXT NOT NULL, embedding BLOB NOT NULL)`, `bun:sqlite`, strict mode.
- id: 26-character Crockford base32 ULID. Time part = fixed epoch (2026-01-01 UTC, milliseconds) plus row index, so ids sort by index. Random part = first 10 bytes of `sha256("42|ulid|<index>")`.
- text: `document <index padded to 6> group <index mod 8>`. tenant_id: `tenant-<index mod 4>`.
- embedding: 384 float32 (or `--d`) little-endian; 8 centroids from `labelStream("centroid|g")`; row = centroid + sigma * uniform noise, sigma = 0.6 / sqrt(d), noise stream seeded from `sha256("42|text|<text>")`; normalized to unit length.
- The generator uses only integer ops (xorshift32), `+ - * /`, `Math.sqrt` and `Math.fround`. No `sin`, `cos`, `log` or `exp`, because transcendental results can differ across libm implementations. This is why the same top-k is expected on all targets.
- Queries: 20 vectors, `group = j mod 8`, label `"42|query|<j>"`.
- (a) `nearestTs` replicates `nearestNow` in `apps/api-gateway/src/db/sqlite/sqlite.adapter.ts`: `ORDER BY id`, per-row dot / (norm * qNorm), insertion top-k with `score <= top[k-1]` skip. Ties keep the lower id, because rows are visited in id order.
- (b) `nearestVector`: `vector_full_scan('documents', 'embedding', ?, ?)` joined to `documents` on rowid, `ORDER BY distance, id`. `k` and the query are bound parameters. The query is raw float32 bytes; the table is raw float32 BLOBs (no `vector_as_f32` on insert).
- `vector_init('documents', 'embedding', 'dimension=<d>,type=FLOAT32,distance=COSINE')`.
- The harness embeds natives with `with { type: 'file' }`, checks each embedded sha256 against the pin, extracts to a `mkdtemp` directory under `os.tmpdir()`, and removes that directory at the end.
- Generated entry files (`entry-with-extension.ts`, `entry-ts-only.ts`) and the staged copies live in the run's `mktemp` directory outside the repo. The repo contains only the sources, pins, Dockerfile and `run.sh`.

## Docker

- Base: `debian:bookworm-slim`, pinned by index digest `sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` (from `docker image inspect`, RepoDigests). The image has only the base layers plus `COPY p7-vectors /usr/local/bin/p7-vectors` and `WORKDIR /srv/p7-empty`.
- The image is run as `docker run --rm --platform linux/<arch> --entrypoint /usr/bin/env <image> -i /usr/local/bin/p7-vectors ...`. `env -i` clears the environment; the working directory is the empty `/srv/p7-empty`.
- Image IDs from the final run (removed by `run.sh` after each run): with-extension arm64 `sha256:2283f934e672...`, ts-only arm64 `sha256:483fa92029...`, with-extension amd64 `sha256:318904a49e...`, ts-only amd64 `sha256:19a6c42d5a...`.
- Before the working dir was fixed: the first Docker runs used `WORKDIR /run`, which already contained `lock` from Debian. That run exited 0 but is not valid evidence for an empty directory. It was rerun with `WORKDIR /srv/p7-empty`, and the table above is from that rerun.

## Bun and runtime facts

- Bun 1.4.5 on the host; `Bun.version` reports 1.4.5 inside every compiled binary (linux and darwin).
- Linux (both arch): `bun:sqlite` reports SQLite 3.54.1; `loadExtension(vector.so)` succeeds without `setCustomSQLite`. This is the TEST required by item 3 of the spec.
- Darwin: default `bun:sqlite` reports SQLite 3.54.0 (Apple build with `OMIT_LOAD_EXTENSION`, as in G1.2a). The with-extension binary uses the embedded `libsqlite3.dylib` (3.50.2) through `setCustomSQLite`, as in G1.2b.

## Not verified

- Timings: not taken (exclusive timing run is a separate task, per S8). No latency, RSS or cold-start number exists in this evidence.
- Large fixtures: 50,000 x 384 and 10,000 x 1536 were not run. The `--n`/`--d` path was exercised only at 200 x 1536 (darwin, passed).
- Mismatch output: the path that prints `first differing query` was not exercised, because no mismatch occurred. The exit path was exercised with a wrong pin on the (a) check only.
- Quantization: out of scope.
- Linux `setCustomSQLite` behavior: not exercised by the harness. Whether it is needed on linux: not needed for the runs above.
- musl (alpine) and other glibc versions: not verified. Only debian bookworm glibc was used.
- Windows and win32-x64 pin: not verified.
- Linux amd64 with `bun-linux-x64`: ran under Docker Desktop emulation; correctness observed, performance not verified. CPU baseline requirements of `bun-linux-x64` (AVX2) on other hosts: not verified.
- Code signing, notarization, hardened runtime and Gatekeeper behavior for the extracted darwin libraries: not verified (same open items as G1).
- `tsc` / `test:types` over `tools/spikes/**/*.ts` (tsconfig `include: **/*.ts`): not run here; the parent owns the gates. The harness sources were compiled by Bun only.
- `libsqlite3.dylib` provenance: unchanged from G1 (third-party npm package, SQLite 3.50.2, `/nix` install names resolved by dyld to system libraries on this machine).
- Identity of TS results across differing SQLite versions on darwin (3.50.2 and 3.54.0) was observed equal, but the cause of that equality was not investigated.

## Housekeeping

- `df -h /` before the first run: `460Gi 13Gi 38Gi 26%` (487k inodes). After all runs and cleanup: `460Gi 13Gi 35Gi 27%` (487k inodes). Used space stayed at 13Gi; the change in available space (38Gi to 35Gi) is not attributed (other writers were active; not verified).
- Docker: `debian:bookworm-slim` (pulled by this task) and the experimental images `p7-exp:arm64` and `p7-exp:amd64` (scratch Dockerfile, before `run.sh` existed) were removed with `docker rmi`. Containers: `docker ps -a` empty. Pre-existing image not touched: `pgvector/pgvector:pg17`.
- Scratch left in place: the safety hook blocked `rm -rf`, so these paths remain and must be removed by the parent: `/tmp/p7-probe.IPvnwQ` (Linux loadExtension probe, two probe binaries of about 110 MB each, natives, Dockerfiles), `/tmp/p7-neg.8Vrl8H` (negative-check copy), `/tmp/p7-logs` (run logs), `/tmp/p7-scratch-path.txt` (one line). The `run.sh` scratch directories were removed by its trap; none remain under `$TMPDIR`.
