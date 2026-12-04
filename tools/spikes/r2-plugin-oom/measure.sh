#!/usr/bin/env bash
# Runs inside the linux/arm64 container (mounted at /w). Usage: measure.sh <a|b|c|d> <run>
set -uo pipefail

mode="${1:?mode}"; run="${2:?run}"
export MODE="$mode"
log="/w/oom-$mode-$run.log"

ctl() { # <command> <timeout s>; prints the reply, returns the read status (>128 = timeout, 1 = closed)
  local fd out=""
  exec {fd}<>/dev/tcp/127.0.0.1/4000 || return 1
  printf '%s\n' "$1" >&"$fd"
  IFS= read -r -t "${2:-5}" out <&"$fd"
  local rc=$?
  exec {fd}>&-
  printf '%s' "$out"
  return "$rc"
}
health() {
  local fd out=""
  exec {fd}<>/dev/tcp/127.0.0.1/3000 || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&"$fd"
  IFS= read -r -t 3 out <&"$fd"
  exec {fd}>&-
  printf '%s' "${out%$'\r'}"
}
procs() { # "role:pid" list for every runtime process (not zombies)
  local d pid cmd role out=""
  for d in /proc/[0-9]*; do
    pid="${d#/proc/}"
    cmd="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null)" || continue
    case "$cmd" in /w/runtime*) ;; *) continue ;; esac
    grep -q '^State:.*Z' "$d/status" 2>/dev/null && continue
    case "$cmd" in
      *"--service gateway"*) role=gateway ;;
      *"--service extension-host"*)
        if tr '\0' '\n' < "$d/environ" 2>/dev/null | grep -qx PLUGIN_ROLE=child; then role=child; else role=host; fi ;;
      *) role=supervisor ;;
    esac
    out="$out $role:$pid"
  done
  printf '%s' "${out# }"
}
ev() { awk -v k="$1" '$1==k{print $2}' /sys/fs/cgroup/memory.events 2>/dev/null || echo na; }

echo "CGROUP mode=$mode run=$run memory.max=$(cat /sys/fs/cgroup/memory.max 2>&1) memory.swap.max=$(cat /sys/fs/cgroup/memory.swap.max 2>&1) oom_group=$(cat /sys/fs/cgroup/memory.oom.group 2>&1)"

/w/runtime > "$log" 2>&1 &
SUP=$!
ok=0
for _ in $(seq 1 150); do
  if [ "$(health 2>/dev/null)" = "HTTP/1.1 200 OK" ] && [ "$(ctl ping 2 2>/dev/null)" = pong ]; then ok=1; break; fi
  sleep 0.2
done
[ "$ok" = 1 ] || echo "WARN start failed mode=$mode run=$run"
loaded="$(ctl 'loadfault oom' 60)"
before="$(procs)"
h0="$(health)"
oom0="$(ev oom_kill)"
reply="$(ctl 'fault oom' 40)"; frc=$?
sleep 3
after1="$(procs)"; h1="$(health)"; p1="$(ctl ping 3)"; oom1="$(ev oom_kill)"
sleep 10
after2="$(procs)"; h2="$(health)"; p2="$(ctl ping 3)"; oom2="$(ev oom_kill)"
echo "OOM mode=$mode run=$run loaded='${loaded:-none}' health_before='${h0:-none}' fault_reply='${reply:-none}'(rc=$frc)"
echo "OOM mode=$mode run=$run before=[$before]"
echo "OOM mode=$mode run=$run after_3s=[$after1] health='${h1:-none}' ping='${p1:-none}' oom_kill_delta=$((oom1 - oom0))"
echo "OOM mode=$mode run=$run after_13s=[$after2] health='${h2:-none}' ping='${p2:-none}' oom_kill_delta=$((oom2 - oom0))"
echo "OOM mode=$mode run=$run memory.events: $(tr '\n' ' ' < /sys/fs/cgroup/memory.events)"
echo "OOM mode=$mode run=$run supervisor_log: $(grep -E 'exited code|restart|budget|exit event|Killed|error' "$log" | head -n 12 | paste -sd'|' -)"
for pid in $(procs | tr ' ' '\n' | cut -d: -f2); do kill -9 "$pid" 2>/dev/null; done
wait "$SUP" 2>/dev/null
echo "--- full log"
cat "$log"
