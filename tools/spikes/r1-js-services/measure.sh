#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output mounted at /w.
set -uo pipefail

port=3000
/w/runtime > /w/runtime.log 2>&1 &
sup=$!

http_status() {
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&3
  head -n 1 <&3
  exec 3<&-
}

status=""
for _ in $(seq 1 100); do
  status="$(http_status 2>/dev/null || true)"
  [ -n "$status" ] && break
  sleep 0.2
done
sleep 5
echo "health: ${status:-no response}"
status2="$(http_status 2>/dev/null || true)"
echo "health after settle: ${status2:-no response}"

total_pss=0
total_rss=0
echo "| pid | role | PSS kB | RSS kB |"
echo "|---|---|---|---|"
for dir in /proc/[0-9]*; do
  pid="${dir#/proc/}"
  cmd="$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null || true)"
  case "$cmd" in /w/runtime*) ;; *) continue ;; esac
  case "$cmd" in
    *"--service gateway"*) role=gateway ;;
    *"--service extension-host"*) role=extension-host ;;
    *) role=supervisor ;;
  esac
  pss="$(awk '/^Pss:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
  rss="$(awk '/^Rss:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
  total_pss=$((total_pss + pss))
  total_rss=$((total_rss + rss))
  echo "| $pid | $role | $pss | $rss |"
done
echo "total PSS kB: $total_pss ($((total_pss / 1024)) MB)"
echo "total RSS kB: $total_rss ($((total_rss / 1024)) MB)"

kill -TERM "$sup"
wait "$sup" 2>/dev/null
echo "supervisor exit: $?"
echo "--- runtime.log"
cat /w/runtime.log
