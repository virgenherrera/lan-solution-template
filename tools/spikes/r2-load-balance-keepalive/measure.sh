#!/usr/bin/env bash
# Runs inside the linux/arm64 container, build at /w (read-only). Usage: measure.sh <variant>...
# Variants (all servers keep-alive unless named close): b cluster BUN_BE_BUN=1, c tcp proxy + 2 backends, d Bun.serve reusePort x2,
# dclose d with `connection: close` servers and per-request connections (E4 behavior = control), ctl single instance (negative control: all on one).
# Each variant runs two phases: 8 connections x 125 requests, 64 connections x ~16 (1000 total each).
set -uo pipefail
R=/w/runtime; PORT=3000; PIDS=(); LAST=0; ARGS=(--service extension-host)
start_inst() { local log="$1"; shift; env "$@" "$R" "${ARGS[@]}" > "$log" 2>&1 & LAST=$!; PIDS+=("$LAST"); }
wait_ready() { for _ in $(seq 1 60); do grep -qE "$3" "$1" 2>/dev/null && return 0; kill -0 "$2" 2>/dev/null || return 1; sleep 0.1; done; return 2; }
show() { echo "--- $1"; cat "$1"; }
teardown() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill -KILL "$p" 2>/dev/null; done; for p in "${PIDS[@]:-}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done; PIDS=(); sleep 0.5; }
ka() { # <phase> <conns>
  E4_MODE=client-ka E4_PORT=$PORT E4_N=1000 E4_CONNS="$2" E4_PHASE="$1" "$R" --service extension-host; echo "client $1 exit=$?"
}
both() { ka "$1-c8" 8; ka "$1-c64" 64; }
variant_d() { # <label> <ka 0|1>
  start_inst "$1-1.log" E4_MODE=bun E4_ID="${1}1" E4_PORT=$PORT E4_KA="$2"; local p1=$LAST
  wait_ready "$1-1.log" "$p1" '^(listening|error)'
  start_inst "$1-2.log" E4_MODE=bun E4_ID="${1}2" E4_PORT=$PORT E4_KA="$2"; local p2=$LAST
  wait_ready "$1-2.log" "$p2" '^(listening|error)'; sleep 0.5; show "$1-1.log"; show "$1-2.log"
  if [ "$2" = 1 ]; then both "$1"; else E4_MODE=client E4_PORT=$PORT E4_N=1000 E4_C=8 E4_PHASE="$1-close" "$R" --service extension-host; fi
  teardown
}
variant_b() {
  ARGS=(/w/services/extension-host.js)
  start_inst b.log E4_MODE=cluster E4_PORT=$PORT E4_KA=1 BUN_BE_BUN=1; local primary=$LAST
  wait_ready b.log "$primary" '^(listening primary|worker id=[0-9]+ exit)'; sleep 0.5; show b.log
  both b; show b.log; teardown; ARGS=(--service extension-host)
}
variant_c() {
  start_inst c-b1.log E4_MODE=http E4_ID=c-b1 E4_PORT=3101 E4_REUSE=0 E4_KA=1; local b1=$LAST
  start_inst c-b2.log E4_MODE=http E4_ID=c-b2 E4_PORT=3102 E4_REUSE=0 E4_KA=1; local b2=$LAST
  wait_ready c-b1.log "$b1" '^(listening|error)'; wait_ready c-b2.log "$b2" '^(listening|error)'
  start_inst c-p.log E4_MODE=proxy E4_ID=proxy E4_PORT=$PORT E4_BACKENDS=3101,3102; local px=$LAST
  wait_ready c-p.log "$px" '^(listening|error)'; sleep 0.5; show c-b1.log; show c-b2.log; show c-p.log
  both c; teardown
}
variant_ctl() {
  start_inst ctl.log E4_MODE=http E4_ID=ctl1 E4_PORT=$PORT E4_REUSE=0 E4_KA=1; local p=$LAST
  wait_ready ctl.log "$p" '^(listening|error)'; show ctl.log; both ctl; teardown
}
echo "ENV kernel=$(uname -r) arch=$(uname -m) nproc=$(nproc) cgroup_cpu_max=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null) mem_max=$(cat /sys/fs/cgroup/memory.max 2>/dev/null)"
for v in "$@"; do
  echo "VARIANT $v begin $(date +%s%3N)"
  case "$v" in
    b) variant_b ;; c) variant_c ;; d) variant_d d 1 ;; dclose) variant_d dclose 0 ;; ctl) variant_ctl ;;
    *) echo "unknown variant $v" ;;
  esac
  echo "VARIANT $v end $(date +%s%3N)"
done
