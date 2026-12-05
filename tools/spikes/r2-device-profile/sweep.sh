#!/usr/bin/env bash
# Usage: sweep.sh [seconds]. Sweeps --cpu-quota (period 10000, cpuset 0-3) and prints quota, 1-thread and 4-thread events/s (one run per point).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$here/lib.sh"
secs="${1:-10}"
printf '%-8s %-12s %-12s\n' quota ev_1thread ev_4threads
for q in ${QUOTAS:-400 600 1000 1500 1700 1840 2000 2500 4000 6000 7000 7340 8000 10000 20000 40000}; do
  f=(--platform linux/arm64 --cpuset-cpus="${CPUSET:-0-3}" --cpu-period="${PERIOD:-10000}" --cpu-quota="$q")
  printf '%-8s %-12s %-12s\n' "$q" "$(dp_events 1 "$secs" "${f[@]}")" "$(dp_events 4 "$secs" "${f[@]}")"
done
printf '%-8s %-12s %-12s\n' nocap "$(dp_events 1 "$secs" --platform linux/arm64 --cpuset-cpus=0-3)" "$(dp_events 4 "$secs" --platform linux/arm64 --cpuset-cpus=0-3)"
