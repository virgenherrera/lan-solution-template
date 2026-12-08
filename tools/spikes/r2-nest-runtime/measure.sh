#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output mounted at /w. Usage: measure.sh <variant> <run>
set -uo pipefail
v="$1"; run="$2"; port=3000
cd "/w/$v"
./runtime > "/w/$v.$run.log" 2>&1 &
sup=$!

http_status() {
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&3
  head -n 1 <&3
  exec 3<&-
}
# pid of the first process whose cmdline is "<arg>" (NUL separated joined by space), skipping $2 if set
find_pid() {
  local d p cmd
  for d in /proc/[0-9]*; do
    p="${d#/proc/}"
    cmd="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null || true)"
    case "$cmd" in $1) [ "$p" != "${2:-}" ] && { echo "$p"; return 0; } ;; esac
  done
  return 1
}
kb() { awk -v k="$2:" '$1==k{print $2}' "/proc/$1/smaps_rollup" 2>/dev/null || echo 0; }

status=""
for _ in $(seq 1 150); do
  status="$(http_status 2>/dev/null || true)"
  [ -n "$status" ] && break
  sleep 0.2
done
sleep 5
status2="$(http_status 2>/dev/null || true)"

eh="$(find_pid '*--service extension-host *')"
gw="$(find_pid '*--service gateway *')"
sp="$sup"
tp=0; tr_=0
for p in $sp $gw $eh; do tp=$((tp + $(kb "$p" Pss))); tr_=$((tr_ + $(kb "$p" Rss))); done
echo "RESULT $v run=$run health='${status:-none}' health2='${status2:-none}' sup_pss=$(kb $sp Pss) sup_rss=$(kb $sp Rss) gw_pss=$(kb $gw Pss) eh_pss=$(kb $eh Pss) total_pss=$tp total_rss=$tr_"

# SIGKILL the extension host, wait for a new extension-host pid (poll 20 ms)
t0=$(date +%s%N)
kill -9 "$eh"
new=""
for _ in $(seq 1 500); do
  new="$(find_pid '*--service extension-host *' "$eh" 2>/dev/null || true)"
  [ -n "$new" ] && break
  sleep 0.02
done
t1=$(date +%s%N)
if [ -n "$new" ]; then echo "KILL $v run=$run restarted=yes old=$eh new=$new ms=$(( (t1 - t0) / 1000000 ))"; else echo "KILL $v run=$run restarted=no old=$eh ms=$(( (t1 - t0) / 1000000 ))"; fi
sleep 2
echo "KILL $v run=$run health_after='$(http_status 2>/dev/null || echo none)' eh_pids_after=$(find_pid '*--service extension-host *' || echo none)"

kill -TERM "$sup"
wait "$sup" 2>/dev/null
echo "EXIT $v run=$run supervisor_exit=$?"
echo "--- $v run $run log"
cat "/w/$v.$run.log"
