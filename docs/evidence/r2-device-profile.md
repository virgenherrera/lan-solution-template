# R2 E0: Docker profile of a small device (Pi 4 and Pi Zero 2 W)

Date: 2026-12-04. Spec: `odd/tasks/r2-experiments.md` (T9, S1-S6). Spike: `tools/spikes/r2-device-profile/` (`profile.sh`, `calibrate.sh`, `io.sh`, `sweep.sh`, `lib.sh`). Nothing under `apps/` or `libs/` changed.

## Verdict

| criterion | verdict |
|---|---|
| S6a CPU, 1 thread (pi4 1478 +-10%, pizero 490 +-10% ESTIMATED) | NOT REPRODUCIBLE: PASS at the edge in the first run (-9.5%, +9.6%), FAIL in an independent re-run (-11.5%, +55.1%); see "Independent re-run" |
| S6a CPU, 4 threads (pi4 5901 +-15%) | NO with the same quota as the 1-thread point (-87%); PASS only with a different quota that breaks the 1-thread point (see "The two CPU points conflict") |
| S6b I/O throttle | PASS on the whole disk `/dev/vda` of the VM (random 4k read 2737 vs 2742, write 1099 vs 1107); `/dev/vda1` is refused |
| S6c memory, swap, pids | PASS (cgroup files show the values) |

## Environment

- Docker Desktop 29.10.1 on macOS, VM: 8 CPUs, 8,319,705,088 bytes, kernel `7.0.14-linuxkit` aarch64, cgroup v2, `CONFIG_HZ=1000`. Containers are native arm64 (`--platform linux/arm64` is a no-op on this VM; no emulation).
- Image: `debian@sha256:e67eeead...49ce0e` (bookworm) plus `apt-get update` and `apt-get install sysbench fio` (the image has no package index and no sysbench). Built as a local derived image `r2-device-profile:tools` by `lib.sh` (`dp_build_image`).
- sysbench: `1.0.20`, the same version as the reference (leoncode.co.uk, `sysbench cpu --cpu-max-prime=10000 --threads=N`). The version does not differ, so no version effect on the numbers. The calibration runs use `--time=20` (the reference used 60): the metric is events per second, a rate, not verified whether 20 s vs 60 s changes it. fio: 3.33.
- Machine state: no other container ran (`docker ps` = 0 before each run; `calibrate.sh` prints it). Host: the macOS load average was 4.6 (1 min) just before the calibration and 19.8 once during the sweep (the `docker build` had just finished); I did not identify other host processes and the host showed ~80% idle in `top`. The host load is a noise risk that I could not remove; the repeatability below is the evidence of how large the noise was.
- Four free cores: unthrottled with `--cpuset-cpus=0-3`, 1 thread = 8286 events/s and 4 threads = 32,304 events/s (3.9x), so the cpuset gives four cores that scale (the 8-thread run, uncapped, gave 48,167 = 5.8x, so the 8 vCPUs are not eight equal cores: not investigated).
- df before: `/dev/disk3s1s1 460Gi 13Gi 34Gi 28% 487k 355M 0%`; df after: `/dev/disk3s1s1 460Gi 13Gi 34Gi 28% 487k 352M 0%` (the filesystem report shows no visible change at this precision).

## CPU

### The method: sweep of `--cpu-quota`

`sweep.sh` (1 run per point, 10 s, `--cpuset-cpus=0-3 --cpu-period=10000`). The point is the quota out of 10000 us:

| quota (period 10000) | 1 thread events/s | 4 threads events/s |
|---|---|---|
| 1000 | 141 | 132 |
| 1500 | 208 | 183 |
| 1840 (linear guess for 1478) | 256 | 218 |
| 2000 | 420 | 294 |
| 2500 | 468 | 341 |
| 4000 | 2538 | 701 |
| 6000 | 4818 | 4225 |
| 7000 | 5835 | 5035 |
| 7340 | 6259 | 5638 |
| 8000 | 6869 | 6359 |
| 10000 | 8351 | 6256 |
| 20000 | 7633 | 16032 |
| 40000 | 8169 | 32121 |
| none | 8428 | 30226 |

Fine sweep around the 1-thread target (period 10000), listed one by one because they repeat the same quota:

| quota | 1 thread events/s |
|---|---|
| 3000 (3 runs) | 694, 549, 543 |
| 3410-3490 (9 values) | 929, 742, 812, 822, 746, 815, 1022, 788, 772 |
| 3495, 3500, 3505, 3510 | 820, 852, 895, 831 |
| 3500 (earlier, 3 runs) | 1632, 1710, 1657 |
| 3520-3560 | 1983, 1867, 1937, 2118, 1789 |
| 3600 (2 runs) / 3700 (3 runs) | 1788, 1805 / 2023, 2026, 1995 |

Findings:

1. Throughput is NOT linear in the quota. The CPU time used is correct (container `cpu.stat` for quota 1840: `usage_usec` 1.87 s in 10 s = 18.7% of a core, as asked), but sysbench gets about 5x fewer events per CPU second: 322 events/s instead of the 1520 that 18.4% of 8286 would give. A throttled vCPU that runs in short bursts is much slower than the same time unthrottled. I did not find the cause (a guess, not verified: the host scheduler or the hypervisor clocks down a vCPU that is mostly idle). The "linear" quota computed from one unthrottled measurement fails in the final table below (-60% and -78%).
2. At period 10000 the result is bistable: quota 3500 gave 1632/1710/1657 in one run and 852 in another; 3495 and 3510 gave ~820-830, 3520 gave 1983. A step between about 3500 and 3520 with a mixed zone. A quota in that zone is not repeatable, so I did not use period 10000 for the 1-thread profile.
3. Period 100000 gave a smoother curve (quota -> events/s): 20000 -> 711, 25000 -> 1147, 26000 -> 1460, 27000 -> 1812/1668/1678, 28000 -> 1647/1724/1614, 30000 -> 1888, 35000 -> 2382, 40000 -> 2927. Period 50000: 10000 -> 472, 12500 -> 1165, 15000 -> 2011, 17500 -> 2383, 20000 -> 2850. The profile therefore uses period 100000, not the short 10 ms period that S6 suggests: a throttled thread stops for up to 74 ms in a row (period 100 ms, 26 ms of quota). That is a worse latency stall than at 10 ms, and it is a cost of this profile (latency distribution: not verified, see below).

### The calibration (`calibrate.sh 20`, 3 runs per point, median used)

Unthrottled in that run: 1 thread 8286, 4 threads 32,304 events/s.

| point | flags | threads | target | 3 runs (events/s) | median | error | verdict |
|---|---|---|---|---|---|---|---|
| pi4 profile | period 100000, quota 26000 | 1 | 1478 +-10% | 1336.91, 1338.73, 1315.59 | 1336.91 | -9.5% | PASS (edge) |
| pi4 profile | same | 4 | 5901 +-15% | 740.87, 766.16, 747.61 | 747.61 | -87.3% | FAIL |
| pi4 4T quota | period 10000, quota 7600 | 1 | 1478 +-10% | 6373.64, 6431.62, 6425.02 | 6425.02 | +334.7% | FAIL |
| pi4 4T quota | same | 4 | 5901 +-15% | 6042.03, 5844.69, 5716.29 | 5844.69 | -1.0% | PASS |
| pizero (ESTIMATED) | period 100000, quota 17500 | 1 | 490 +-10% | 583.31, 534.85, 537.16 | 537.16 | +9.6% | PASS (edge) |
| linear pi4 | period 100000, quota 17837 | 1 | 1478 +-10% | 589.99, 571.31, 608.76 | 589.99 | -60.1% | FAIL |
| linear pizero | period 100000, quota 5913 | 1 | 490 +-10% | 106.27, 110.57, 105.54 | 106.27 | -78.3% | FAIL |

The quotas 26000 and 17500 were picked from the sweep (single 10 s runs); I verified them once, as listed, and did not tune them further (time-box set by the owner). Both medians sit at the edge of the tolerance; the second run of the 1-thread pi4 point differs from the 10 s sweep value (1460) by under 10% but the next calibration on another day or load can cross the tolerance. The pizero quota 17500 was interpolated from the pi4 curve (not swept for 490).

### The two CPU points conflict

A CFS quota caps the sum of all the threads of the container. A Pi 4 has 4 cores at 1478 events/s each. A quota that makes one thread run at 1478 (about 0.26 of a core-period) caps 4 threads at about 750 events/s. A quota that lets 4 threads reach 5901 (0.76 of a core-period at period 10000) lets 1 thread run at 6425. The two S6a points cannot both hold with one quota. `profile.sh` exports `PI4_FLAGS` (1 thread calibrated, the primary criterion) and an extra `PI4_FLAGS_4T` (4 threads calibrated). An experiment that needs a faithful multi-thread device uses `PI4_FLAGS_4T` and knows its single threads are 4x too fast. Per-core slowing without a cap on the sum was not found with the flags allowed here (not verified for other mechanisms).

## I/O

Block device: a named volume mounted in a `--privileged --pid=host` container (needed only to read `/proc/self/mountinfo` of the volume; the normal runs are unprivileged) shows `/docker/volumes/<name>/_data ... ext4 /dev/vda1` (254:1). `/sys/dev/block` lists `254:0` (`vda`, 460.4 GB, the whole disk) and `254:1` (`vda1`).

- Throttle on `/dev/vda1`: refused. Exact error: `error setting cgroup config for procHooks process: failed to write "254:1 riops=2742": write /sys/fs/cgroup/docker/<id>/io.max: no such device` (cgroup io.max accepts only whole disks).
- Throttle on `/dev/vda`: accepted. Inside the container `/sys/fs/cgroup/io.max` = `254:0 rbps=52428800 wbps=31457280 riops=2742 wiops=1107`. The limit applies to the whole disk and so to every container filesystem access to it (named volumes and the container root), not only to the volume.

Measured with `io.sh` (fio 4k `--direct=1 --ioengine=psync`, queue depth 1, 8 s each, file 128 MB pre-filled; dd direct with 1 MiB blocks), flags `--device-read-iops /dev/vda:2742 --device-write-iops /dev/vda:1107 --device-read-bps /dev/vda:50mb --device-write-bps /dev/vda:30mb`:

| test | target | measured (3 runs / 1 run) | verdict |
|---|---|---|---|
| fio randread 4k | 2742 IOPS | 2737, 2736, 2738 | PASS (-0.2%) |
| fio randwrite 4k | 1107 IOPS | 1099, 1099, 1099 | PASS (-0.7%) |
| dd iflag=direct 1 MiB | 50 MB/s cap (mine, not a published figure) | 53.0 MB/s (dd counts 1 MB = 10^6 against `50mb` = 50 MiB: 52.4 MB/s) | PASS |
| dd oflag=direct 1 MiB | 30 MB/s cap (mine) | 31.7 MB/s (30 MiB = 31.5 MB/s) | PASS |
| unthrottled fio randread 4k (reference run) | none | about 21,900 IOPS | n/a |

Pitfall found: a read test on a sparse file (written only by `fio randwrite`) showed 20,900 IOPS under the same throttle, because reads of holes never reach the device. The file must be fully written first (as `io.sh` does).

The bps caps (50 MB/s read, 30 MB/s write) are my choice for a card of that class; the only published figures are the two IOPS numbers, so they are not calibrated (not verified). The Pi Zero 2 W profile reuses the Pi 4 card flags: no published figure for it, not measured separately.

## Memory and pids

`docker inspect` of one container started with `"${PI4_FLAGS[@]}"`: `Memory=2147483648 MemorySwap=2147483648 PidsLimit=512 CpusetCpus=0-3 CpuPeriod=100000 CpuQuota=26000`. Inside: `memory.max` 2147483648, `memory.swap.max` 0 (no swap), `pids.max` 512, `cpu.max` `26000 100000`. `PIZERO_FLAGS` is the same with `--memory=512m --memory-swap=512m`. An out-of-memory kill with these limits was not run (not verified).

## Reproduce

```
bash tools/spikes/r2-device-profile/calibrate.sh 20   # builds the image (sysbench, fio via apt-get), prints the CPU table
bash tools/spikes/r2-device-profile/io.sh             # creates and removes its own volume, prints the I/O table
bash tools/spikes/r2-device-profile/sweep.sh 10       # quota sweep (QUOTAS="..." PERIOD=... to change it)
source tools/spikes/r2-device-profile/profile.sh      # PI4_FLAGS, PI4_FLAGS_4T, PIZERO_FLAGS
```

Neither script removes the `r2-device-profile:tools` image; remove it with `docker rmi r2-device-profile:tools` when done (I did, together with the volume `r2dp-vol` I created by hand for the first I/O attempts and the pulled debian digest image; all containers of my runs used `--rm`).

## Consequences for the later experiments

- Use `PI4_FLAGS` for single-thread-dominated work (a Bun process, the gateway) and read every timing as "throttled in bursts of up to 74 ms", not as a smooth slow core.
- Re-run `calibrate.sh` before each timing wave: the quota depends on the host and the sysbench points sit at the edge of the tolerance.
- A bistable region exists at period 10000; avoid short periods unless they are calibrated again.

## Not verified

- The latency distribution of a throttled slow core (quota throttling matches throughput, not a real slow core; the stalls here are up to 74 ms).
- Thermal throttling.
- SD card latency spikes and wear.
- Memory bandwidth (sysbench memory on a Pi 4 is not compared).
- Real hardware: no number here was compared with a real Pi 4 or Pi Zero 2 W; the Pi Zero 2 W CPU target (490) is an estimate from the Pi 3+.
- Why a throttled vCPU yields fewer events per CPU second (host scheduling or clocking is a guess).
- The 4-thread point and the 1-thread point at the same time (conflict above); the repeatability on other days or under other host load; the 60 s run of the reference vs the 20 s runs used here.
- The other published Pi 4 figure (429 events/s, older sysbench, other settings) is not comparable and was not used for calibration.

## Independent re-run (parent, 2026-12-04, `bash calibrate.sh`, sysbench 1.0.20, 3 runs per point, 10 s)

| Point | Target | Runs (events/s) | Median | Error | Verdict |
|---|---|---|---|---|---|
| pi4 profile, 1 thread | 1478 | 1308.58, 1334.72, 1289.90 | 1308.58 | -11.5% | FAIL |
| pi4 profile, 4 threads | 5901 | 716.81, 665.15, 701.57 | 701.57 | -88.1% | FAIL |
| pi4 4T quota, 1 thread | 1478 | 6407.45, 6448.94, 6422.57 | 6422.57 | +334.5% | FAIL |
| pi4 4T quota, 4 threads | 5901 | 5720.44, 6049.16, 5740.12 | 5740.12 | -2.7% | PASS |
| pizero (ESTIMATED), 1 thread | 490 | 775.63, 759.77, 558.38 | 759.77 | +55.1% | FAIL |

Unthrottled in that run: 1 thread 8471 events/s, 4 threads 32591.

Reading: the 1-thread CPU calibration does not hold within +-10% across two runs; the pizero point moved by 39% inside one run (558 to 776). Use these profiles for relative comparisons only: every variant in the same session, interleaved, several runs, reporting ratios and the spread, never as "the time on a Raspberry Pi". The memory (`--memory`, no swap, pids) and the I/O throttle (read and write IOPS on `/dev/vda`) are not affected by this finding; the I/O numbers of the first run were not re-run here.
