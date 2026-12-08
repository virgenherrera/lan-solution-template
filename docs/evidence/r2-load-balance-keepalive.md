# R2 E4b: load balance with keep-alive connections (S11)

Question (S11): with clients that keep their connection, do (b) cluster with `BUN_BE_BUN=1`, (c) a TCP proxy and (d) `Bun.serve` `reusePort` still split requests evenly across two instances? Reuses `docs/evidence/r2-load-balance.md` (E4, connection-per-request clients, `connection: close`).

## Method

- Spike: `tools/spikes/r2-load-balance-keepalive/` (`drive.ts`, `build.sh`, `measure.sh`, `e4b.ts`, `report.ts`; raw output and `report.md` in `results/`). `e4b.ts` is a copy of `tools/spikes/r2-load-balance/e4.ts` with: servers omit `connection: close` when `E4_KA=1`, and a new `client-ka` mode (N persistent sockets, each sending its requests sequentially on its own socket and parsing `content-length`). `r2-load-balance/` and `apps/`, `libs/` were not edited. Same r1 runtime binary and extension-host bundle mechanism as E4.
- Phases per variant: 8 connections x 125 requests, and 64 connections x 15-16 requests (1000 total each). Per run: split per instance and per connection (which instance each persistent connection saw).
- Variants: b cluster (2 workers, `BUN_BE_BUN=1`), c TCP proxy (round robin per accepted connection) + 2 backends, d `Bun.serve` `reusePort` x2, all keep-alive. Controls: `ctl` = one instance (negative/positive control for the measurement: must show 1000/0), `dclose` = d with `connection: close` and one connection per request (the E4 behavior, same session).
- 5 cycles, order rotated per cycle (interleaved), each container runs all 5 variants, once at `--memory=512m --cpus=2` and once at the one-thread bracket `--cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000`; 10 containers, one at a time. Load1 gate (wait up to 5 min for < 2) before each: `waited_ms` 0 in every run; load1 before/after 1.33-1.99, none above 4, none excluded (`results/index.jsonl`).
- df before and after: 13Gi used, 36Gi avail both times (`results/df.txt`). No container left; image `debian@sha256:e67eeead...` (not present before) removed. Scratch `.../T/gpSpVMU3/gau0rwNR/r2-e4b.pJfZuh` could not be removed by the writer (`rm` is blocked): the parent must delete it.

## Results (larger/smaller instance share of 1000 per run, 5 runs; `results/report.md`)

| profile | variant | 8 conns: runs | 8 conns median larger | 64 conns: runs | 64 conns median larger | within 400..600 at 64 |
|---|---|---|---|---|---|---|
| unthrottled | ctl (1 instance) | 1000/0 x5 | 1000 | 1000/0 x5 | 1000 | 0/5 |
| unthrottled | b cluster | 625/375, 625/375, 625/375, 750/250, 625/375 | 625 | 517/483, 513/487, 625/375, 579/421, 515/485 | 517 | 4/5 |
| unthrottled | c proxy | 500/500 x5 | 500 | 500/500 x5 | 500 | 5/5 |
| unthrottled | d Bun reusePort | 750/250, 625/375, 500/500, 500/500, 875/125 | 625 | 564/436, 535/465, 548/452, 672/328, 564/436 | 564 | 4/5 |
| unthrottled | dclose (E4 behavior) | 515/485, 511/489, 506/494, 530/470, 515/485 (1000 connections) | 515 | - | - | 5/5 |
| one-thread | ctl | 1000/0 x5 | 1000 | 1000/0 x5 | 1000 | 0/5 |
| one-thread | b cluster | 500/500, 625/375, 625/375, 625/375, 750/250 | 625 | 530/470, 562/438, 514/486, 608/392, 516/484 | 530 | 4/5 |
| one-thread | c proxy | 500/500 x5 | 500 | 500/500 x5 | 500 | 5/5 |
| one-thread | d Bun reusePort | 750/250, 625/375, 625/375, 625/375, 500/500 | 625 | 592/408, 578/422, 642/358, 546/454, 576/424 | 578 | 4/5 |
| one-thread | dclose | 523/477, 506/494, 505/495, 504/496, 505/495 | 505 | - | - | 5/5 |

Per connection: in every run, every persistent connection saw exactly one instance (0 connections saw more than one), so the split is a split of connections: 8 connections give 5/3, 6/2, 4/4 connections per instance in b and d, always 4/4 in c (round robin); 64 connections give about 33/31 (b), 36/28 (d), 32/32 (c). Lines used: `RESULT` lines of `results/run*.txt`, aggregated by `report.ts`.

## Verdicts (S11 words)

- PASS if (d) and (b) give within +-20% of 500/500 with 64 connections: PASS on the median (b 517, d 564 unthrottled; b 530, d 578 one-thread; all inside 400..600) but not on every run: 1 of 5 runs of each variant falls outside in each profile (b 625/375 unthrottled and 608/392 one-thread; d 672/328 unthrottled and 642/358 one-thread). Reported as PASS by median, 4/5 by run; a single run is not guaranteed even.
- Split with 8 connections, as it is: not even for b and d. Median larger share 625 (+25% over 500), range 500 to 875 (d unthrottled 875/125); within +-20% in 2/5 (d unthrottled), 1/5 (b one-thread, d one-thread), 0/5 (b unthrottled) runs. With 8 persistent connections the kernel/cluster picks an instance per connection, so granularity is 1/8 of the load (12.5%) and a 5/3 split is already 625/375.
- Proxy (c) is exactly 500/500 in 20/20 runs because it assigns round robin per connection (4/4 and 32/32). Caveat: it balances connections, not requests; a connection that sends more requests would skew it (not tested: every connection here sends the same number).
- Controls: negative/positive `ctl` 1000/0 in 20/20 phases (the measurement sees a total imbalance); `dclose` reproduces E4 (505-530 larger share), so the keep-alive effect comes from the client and not from the environment. The controls are valid.
- Errors: 0 in all runs and phases.

## Not verified

- Request-level balancing with unequal work per connection or long-lived idle connections; requests of different cost.
- The effect on a real LAN client (browsers open 6 connections per origin with HTTP/1.1, HTTP/2 uses 1): not tested; only the synthetic clients above.
- Real device performance (the one-thread profile is an uncalibrated bracket), memory growth under keep-alive, behavior when one instance dies mid-connection (E4 killed instances, not repeated here).
- Node `reusePort` (variant a of E4) with keep-alive, `SO_REUSEPORT` on a kernel other than Docker Desktop's.
