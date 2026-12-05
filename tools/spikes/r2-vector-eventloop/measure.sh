#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output at /w and the dataset volume at /data.
# Usage: measure.sh <variant: nc|pc|v0|v1> <size: 10000|50000> <duration_ms>
# Prints raw lines: the server log, one JSON line per client, PSS of the server, and a final "RUN ..." line.
set -uo pipefail

variant="$1"; size="$2"; dur="$3"
port=3100
db="/data/v$size.db"

pss() { awk '/^Pss:/{print $2}' "/proc/$1/smaps_rollup"; }

/w/e6 server "$variant" "$db" "$port" > /tmp/server.log 2>&1 &
srv=$!
for _ in $(seq 1 300); do
  grep -q '^ready' /tmp/server.log 2>/dev/null && break
  sleep 0.1
done
grep -q '^ready' /tmp/server.log || { echo "server not ready"; cat /tmp/server.log; exit 2; }
sleep 1
pss_idle="$(pss "$srv")"

start=$(( $(date +%s%3N) + 2000 ))
if [ "$variant" = v0 ] || [ "$variant" = v1 ]; then
  /w/e6 load "$port" "$start" "$dur" > /tmp/load.out 2>&1 &
  ld=$!
fi
/w/e6 health "$port" "$start" "$dur" > /tmp/health.out 2>&1 &
hl=$!
sleep $(( (dur + 2000) / 1000 ))
pss_end="$(pss "$srv")"
wait "$hl"
[ -n "${ld:-}" ] && wait "$ld"

echo "--- server.log"; cat /tmp/server.log
echo "--- load.out"; cat /tmp/load.out 2>/dev/null || echo "(no load client)"
echo "--- health.out"; cat /tmp/health.out
echo "RUN variant=$variant size=$size pss_idle_kb=$pss_idle pss_end_kb=$pss_end"
kill -TERM "$srv"; wait "$srv" 2>/dev/null
