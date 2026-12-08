#!/usr/bin/env bash
# Usage: io.sh. Verifies the I/O throttle of PI4_FLAGS on a named volume (created and removed here): fio 4k direct random read/write, dd direct 1 MiB.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$here/lib.sh"
# shellcheck source=profile.sh
source "$here/profile.sh"
vol="r2dp-io-$$"
trap 'docker volume rm "$vol" >/dev/null 2>&1 || echo "warn: could not remove $vol" >&2' EXIT
docker volume create "$vol" >/dev/null
echo "mount backing the volume (privileged, pid=host, only to read mountinfo):"
docker run --rm --privileged --pid=host -v "$vol:/data" "$DP_IMAGE" sh -c 'grep " /data " /proc/self/mountinfo'
for dev in "$DP_BLKDEV" /dev/vda1; do
  echo "throttle on $dev:"
  docker run --rm --platform linux/arm64 -v "$vol:/data" --device-read-iops "$dev:2742" --device-write-iops "$dev:1107" \
    "$DP_IMAGE" cat /sys/fs/cgroup/io.max 2>&1 | tail -3 || true
done
docker run --rm "${PI4_FLAGS[@]}" -v "$vol:/data" "$DP_IMAGE" sh -c '
  cd /data
  echo "io.max: $(cat /sys/fs/cgroup/io.max)"
  dd if=/dev/urandom of=f bs=1M count=128 oflag=direct 2>&1 | tail -1 | sed "s|^|dd seq write (target 30 MB/s): |"
  dd if=f of=/dev/null bs=1M iflag=direct 2>&1 | tail -1 | sed "s|^|dd seq read (target 50 MB/s): |"
  for n in 1 2 3; do
    fio --name=w --filename=f --size=128m --rw=randwrite --bs=4k --direct=1 --ioengine=psync --runtime=8 --time_based | grep -E "^ +write:" | sed "s/^/fio randwrite 4k run $n (target 1107): /"
  done
  for n in 1 2 3; do
    fio --name=r --filename=f --size=128m --rw=randread --bs=4k --direct=1 --ioengine=psync --runtime=8 --time_based | grep -E "^ +read:" | sed "s/^/fio randread 4k run $n (target 2742): /"
  done
  rm -f f'
