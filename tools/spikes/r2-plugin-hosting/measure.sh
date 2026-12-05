#!/usr/bin/env bash
# Runs inside the linux/arm64 container (mounted at /w). Usage: measure.sh <a|b|c|d>.
set -uo pipefail

mode="${1:?mode}"
export MODE="$mode"
runs="${RUNS:-3}"
res=/w/results.tsv
mkdir -p /w/logs
: > "$res"

ctl() { # <command> <timeout s>; prints the reply, returns the read status (>128 = timeout)
  local fd out=""
  exec {fd}<>/dev/tcp/127.0.0.1/4000 || return 1
  printf '%s\n' "$1" >&"$fd"
  IFS= read -r -t "${2:-5}" out <&"$fd"
  local rc=$?
  exec {fd}>&-
  printf '%s' "$out"
  return "$rc"
}

health() { # prints the status line or empty
  local fd out=""
  exec {fd}<>/dev/tcp/127.0.0.1/3000 || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&"$fd"
  IFS= read -r -t 3 out <&"$fd"
  exec {fd}>&-
  printf '%s' "${out%$'\r'}"
}

procs() { # "pid role" for every runtime process
  local d pid cmd role
  for d in /proc/[0-9]*; do
    pid="${d#/proc/}"
    cmd="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null)" || continue
    case "$cmd" in /w/runtime*) ;; *) continue ;; esac
    case "$cmd" in
      *"--service gateway"*) role=gateway ;;
      *"--service extension-host"*)
        if tr '\0' '\n' < "$d/environ" 2>/dev/null | grep -qx PLUGIN_ROLE=child; then role=child; else role=host; fi ;;
      *) role=supervisor ;;
    esac
    echo "$pid $role"
  done
}

pss() { awk '/^Pss:/{print $2}' "/proc/$1/smaps_rollup" 2>/dev/null || echo 0; }
oom() { awk '/^oom_kill /{print $2}' /sys/fs/cgroup/memory.events 2>/dev/null || echo na; }

start() { # <logfile>
  /w/runtime > "$1" 2>&1 &
  SUP=$!
  local i
  for i in $(seq 1 150); do
    [ "$(health 2>/dev/null)" = "HTTP/1.1 200 OK" ] && [ "$(ctl ping 2 2>/dev/null)" = pong ] && return 0
    sleep 0.2
  done
  echo "WARN start failed $1" >&2
  return 1
}

stop_all() {
  local pid
  for pid in $(procs | awk '{print $1}'); do kill -9 "$pid" 2>/dev/null; done
  wait "$SUP" 2>/dev/null
  sleep 0.5
}

snapshot() { # <run> <K>
  local pid role total=0 gw=0 host=0 child=0 sup=0 n=0 v
  while read -r pid role; do
    v="$(pss "$pid")"
    total=$((total + v))
    case "$role" in
      gateway) gw=$v ;;
      host) host=$v ;;
      child) child=$((child + v)); n=$((n + 1)) ;;
      supervisor) sup=$v ;;
    esac
  done < <(procs)
  printf 'MEM\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$mode" "$1" "$2" "$total" "$gw" "$host" "$child" "$n" "$sup" >> "$res"
}

scenario_mem() { # <run>
  start "/w/logs/mem-$mode-$1.log" || { stop_all; return; }
  local k
  for k in 0 1 5 20; do
    if [ "$k" -gt 0 ]; then ctl "load $k" 90 > /dev/null; fi
    sleep 2
    snapshot "$1" "$k"
    printf 'HEALTH\t%s\t%s\t%s\t%s\n' "$mode" "$1" "$k" "$(health)" >> "$res"
  done
  stop_all
}

alive() { [ -d "/proc/$1" ] && ! grep -q '^State:.*Z' "/proc/$1/status" 2>/dev/null; }

scenario_fault() { # <kind> <run>
  local kind="$1" run="$2" log="/w/logs/fault-$mode-$1-$2.log"
  start "$log" || { stop_all; return; }
  ctl "load 20" 90 > /dev/null
  ctl "loadfault $kind" 30 > /dev/null
  local hostpid
  if [ "$mode" = d ]; then hostpid="$(procs | awk '$2=="gateway"{print $1}')"; else hostpid="$(procs | awk '$2=="host"{print $1}')"; fi
  local before oom0
  before="$(procs | awk '{print $2}' | sort | uniq -c | tr -s ' \n' ' ')"
  oom0="$(oom)"
  local reply
  reply="$(ctl "fault $kind" 5)"; local frc=$?
  sleep 2
  local ok=0 i r
  for i in $(seq 0 19); do
    r="$(ctl "call $i" 3)"; local rc=$?
    if [ "$r" = "ok {\"id\":\"p$i\",\"y\":$((2 * i + 1))}" ]; then ok=$((ok + 1)); fi
    if [ "$rc" -gt 128 ]; then break; fi
  done
  local hostalive=no ping hl after
  alive "$hostpid" && hostalive=yes
  ping="$(ctl ping 3)"
  hl="$(health)"
  after="$(procs | awk '{print $2}' | sort | uniq -c | tr -s ' \n' ' ')"
  local exits
  exits="$(grep -E 'exited code|exit event|error event|Error|error:|Killed|panic' "$log" | head -n 6 | tr '\t' ' ' | paste -sd'|' -)"
  printf 'FAULT\t%s\t%s\t%s\t%s/20\t%s\t%s\t%s\t%s\toom+%s\t[%s]\t[%s]\t%s\n' "$mode" "$kind" "$run" "$ok" "$hostalive" "${ping:-none}" "${hl:-none}" "fault-reply=${reply:-none}(rc=$frc)" "$(( $(oom) - oom0 ))" "$before" "$after" "$exits" >> "$res"
  stop_all
}

phase="${PHASE:-all}"
echo "mode $mode: $(uname -m), $(grep -m1 MemTotal /proc/meminfo)" >> "$res"
if [ "$phase" != fault ]; then for run in $(seq 1 "$runs"); do scenario_mem "$run"; done; fi
for kind in $( [ "$phase" = mem ] && echo "" || echo throw async loop mem ); do
  for run in $(seq 1 "$runs"); do scenario_fault "$kind" "$run"; done
done
echo DONE >> "$res"
