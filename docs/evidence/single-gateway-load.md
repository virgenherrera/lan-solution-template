# One gateway under load: requests per second and CPU

Date: 2026-12-07. Question left open by [edge-pos-market-research](edge-pos-market-research.md) and [ADR-008](../architecture/adr/ADR-008-monolithic-sidecar-and-zoneless-ui.md) decision 3: how many requests per second does one gateway sustain, and is it CPU-bound? This is the first run of the experiment named there. It is **not** the target-device run: it ran on a laptop, so it says nothing about a Raspberry Pi class device (not verified).

## Setup

| Item             | Value                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Host             | Apple M1 Pro, 8 cores, 16 GB, macOS 27.2.1                                                                                     |
| Binary           | `pnpm nx run api-gateway:build` at commit 7d2d2cb, `dist/api-gateway`, 98,043,522 bytes                                        |
| Config           | `127.0.0.1:3917`, SQLite file in a temp directory, default `supervisor` block of `apps/api-gateway/config.example.json`        |
| Data             | 5,000 vectors of 128 dimensions (pseudo-random, fixed seed), inserted through `POST /api/vectors`                              |
| Client           | `autocannon@9.0.0` on the same host, over loopback, 1 request in flight per connection                                         |
| Process measured | the `--service gateway` child; `ps -o %cpu,rss` every 2 s (macOS `%cpu` is a decaying average, so read it as an approximation) |

The binary stops when its stdin reaches EOF, so it ran as `tail -f /dev/null | env -i ./api-gateway` from the temp directory.

## Results

| Endpoint                         | Connections | Duration | Requests per second | p50 ms | p97.5 ms     | p99 ms | Errors             | Gateway CPU (avg) |
| -------------------------------- | ----------- | -------- | ------------------- | ------ | ------------ | ------ | ------------------ | ----------------- |
| `GET /api/health`                | 10          | 15 s     | 46,612              | 0      | 0            | 0      | 0                  | 85%               |
| `GET /api/vectors/nearest` (k=5) | 1           | 30 s     | 304                 | 2      | 4            | 4      | 0                  | 105%              |
| same                             | 5           | 30 s     | 311                 | 12     | 26           | 27     | 0                  | 109%              |
| same                             | 10          | 30 s     | 310                 | 29     | 58           | 59     | 0                  | 109%              |
| same                             | 20          | 30 s     | 293                 | 63     | 126          | 138    | 0                  | 107%              |
| `POST /api/vectors` (128 values) | 10          | 15 s     | 2,446               | 3.3    | not measured | 9.2    | 0 of 36,685 failed | 73%               |

The write row comes from a 10-worker `fetch` loop, not from `autocannon`, so its percentiles are not comparable to the others.

## Reading

- The exact vector scan (`GET /api/vectors/nearest`, a scan in TypeScript over every row, see `sqlite.adapter.ts` `nearestNow`) is CPU-bound on one core: about 300 requests per second at any concurrency from 1 to 20, CPU at about 105% of one core from the first connection, and latency growing in proportion to the connections (a queue, not slower work). On this host that is 5,000 rows of 128 values.
- Health and writes are far from that limit on this host (46,612 and 2,446 requests per second). Writes go through one queue in one process (`serial` in `sqlite.adapter.ts`), so they would not scale with a second process anyway (SQLite keeps one writer, [r2-load-balance](r2-load-balance.md)).
- So the case where a second gateway instance could help is the one the verdict named: read-heavy and CPU-bound. The vector scan is that case, and the trigger in ADR-008 decision 3 (one gateway at 90% of one core or more for 60 s or more) is met by this endpoint at any concurrency, in a 30 s run.
- Whether a second instance would double the scan throughput on one machine: not measured. The scan cost also grows with the row count and the dimensions: only 5,000 by 128 was run.

## Not verified

- Any number on a Raspberry Pi class device or other small hardware; this host is far faster, so the real ceiling there is lower (not measured).
- Other row counts and dimensions, and a mixed read and write load.
- A second gateway instance, or the TCP proxy of [r2-load-balance-keepalive](r2-load-balance-keepalive.md), in front of the scan.
- Per-terminal request rates of a real site: no source gives them ([edge-pos-market-research](edge-pos-market-research.md)).
- Runs were done once each; no repeat, so no spread is reported.

## Reproduce

```
pnpm nx run api-gateway:build
base=$(mktemp -d) && mkdir "$base/config" && cp dist/api-gateway "$base/"
echo '{"net":{"bind":"127.0.0.1","port":3917},"db":{"engine":"sqlite","file":"app.sqlite"},"supervisor":{"readyTimeoutMs":30000,"restartBackoffBaseMs":1000,"restartWindowMs":300000,"maxRestarts":5,"stableResetMs":60000,"stopGraceMs":10000}}' > "$base/config/config.json"
(cd "$base" && tail -f /dev/null | env -i ./api-gateway) &
# seed 5000 vectors of 128 values through POST /api/vectors (ids 1..5000), then, from another directory:
q=$(node -e "console.log(Array.from({length:128},(_, i)=>((i*7%13)-6)/10).join(','))")
pnpm dlx autocannon@9.0.0 -c 10 -d 30 -j "http://127.0.0.1:3917/api/vectors/nearest?q=$q&k=5"
```

Stop it by sending SIGTERM to the supervisor process, then remove `$base`.
