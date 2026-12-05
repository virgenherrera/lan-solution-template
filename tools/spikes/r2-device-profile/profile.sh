#!/usr/bin/env bash
# Source me: `source tools/spikes/r2-device-profile/profile.sh`. Defines the bash arrays PI4_FLAGS and PIZERO_FLAGS (flags for `docker run`).
# Bash cannot pass arrays to child processes, so source this file in the script that calls docker.
# Usage: docker run --rm "${PI4_FLAGS[@]}" -v <named-volume>:/data <image> ...
# CPU: CFS quota calibrated on Docker Desktop 29.10.1 (macOS, 8 vCPU VM) with sysbench 1.0.20, see docs/evidence/r2-device-profile.md.
# I/O: throttle on the whole disk /dev/vda of the Docker VM (it backs every named volume); /dev/vda1 is refused by the VM.
# Re-calibrate (quota depends on the host CPU and its load) with calibrate.sh before trusting a number.

DP_BLKDEV="${DP_BLKDEV:-/dev/vda}"

# Pi 4 (4x A72 1.5 GHz, 2 GB): 1 thread = 1478 events/s (sysbench cpu), A2 microSD 2742 read / 1107 write IOPS.
PI4_FLAGS=(
  --platform linux/arm64
  --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000
  --memory=2g --memory-swap=2g --pids-limit 512
  --device-read-iops "$DP_BLKDEV:2742" --device-write-iops "$DP_BLKDEV:1107"
  --device-read-bps "$DP_BLKDEV:50mb" --device-write-bps "$DP_BLKDEV:30mb"
)

# Alternative CPU quota for multi-thread work on the Pi 4 profile: 4 threads land near 5901 events/s (but 1 thread then runs near 6000, not 1478).
PI4_FLAGS_4T=(
  --platform linux/arm64
  --cpuset-cpus=0-3 --cpu-period=10000 --cpu-quota=7600
  --memory=2g --memory-swap=2g --pids-limit 512
  --device-read-iops "$DP_BLKDEV:2742" --device-write-iops "$DP_BLKDEV:1107"
  --device-read-bps "$DP_BLKDEV:50mb" --device-write-bps "$DP_BLKDEV:30mb"
)

# Pi Zero 2 W (4x A53 1.0 GHz, 512 MB): CPU target 490 events/s is ESTIMATED; I/O reuses the Pi 4 card numbers (no published figure, not measured separately).
PIZERO_FLAGS=(
  --platform linux/arm64
  --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=17500
  --memory=512m --memory-swap=512m --pids-limit 512
  --device-read-iops "$DP_BLKDEV:2742" --device-write-iops "$DP_BLKDEV:1107"
  --device-read-bps "$DP_BLKDEV:50mb" --device-write-bps "$DP_BLKDEV:30mb"
)
