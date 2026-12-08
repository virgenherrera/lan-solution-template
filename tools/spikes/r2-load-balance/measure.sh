#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output at /w (read-only). Usage: measure.sh <variant>...
# Variants: a (http reusePort x2), b (cluster x2), c (tcp proxy + 2 backends), d (Bun.serve reusePort x2), ctl (single instance),
# sql-del, sql-wal. Prints raw lines only (log files, RESULT/SETUP/WRITER/CHECK lines, VARIANT markers).
set -uo pipefail

R=/w/runtime
PORT=3000
PIDS=()
LAST=0
ARGS=(--service extension-host)

start_inst() { # <log> <env assignments...>; sets LAST
  local log="$1"; shift
  env "$@" "$R" "${ARGS[@]}" > "$log" 2>&1 &
  LAST=$!
  PIDS+=("$LAST")
}

wait_ready() { # <log> <pid> <pattern>
  for _ in $(seq 1 60); do
    grep -qE "$3" "$1" 2>/dev/null && return 0
    kill -0 "$2" 2>/dev/null || return 1
    sleep 0.1
  done
  return 2
}

show() { echo "--- $1"; cat "$1"; }

alive() { kill -0 "$1" 2>/dev/null && echo yes || echo no; }

client() { # <phase>
  E4_MODE=client E4_PORT=$PORT E4_N=1000 E4_C=8 E4_PHASE="$1" "$R" --service extension-host
  echo "client $1 exit=$?"
}

teardown() {
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill -KILL "$p" 2>/dev/null; done
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  PIDS=()
  sleep 0.5
}

two_http() { # <label> <mode> -> starts two same-port instances, reports readiness; sets P1 P2
  local label="$1" m="$2"
  start_inst "$label-1.log" E4_MODE="$m" E4_ID="${label}1" E4_PORT=$PORT E4_REUSE=1; P1=$LAST
  wait_ready "$label-1.log" "$P1" '^(listening|error)'; echo "ready $label-1 rc=$? alive=$(alive "$P1")"
  start_inst "$label-2.log" E4_MODE="$m" E4_ID="${label}2" E4_PORT=$PORT E4_REUSE=1; P2=$LAST
  wait_ready "$label-2.log" "$P2" '^(listening|error)'; echo "ready $label-2 rc=$? alive=$(alive "$P2")"
  sleep 0.5
  show "$label-1.log"; show "$label-2.log"
  echo "alive $label-1=$(alive "$P1") $label-2=$(alive "$P2")"
}

variant_a() { two_http a http; client a-balanced; kill -KILL "$P2" 2>/dev/null; wait "$P2" 2>/dev/null; sleep 0.3; echo "killed a-2 (alive=$(alive "$P2"))"; client a-negctl; teardown; }
variant_d() { two_http d bun;  client d-balanced; kill -KILL "$P2" 2>/dev/null; wait "$P2" 2>/dev/null; sleep 0.3; echo "killed d-2 (alive=$(alive "$P2"))"; client d-negctl; teardown; }

variant_b() { # <setup 0|1> <label>
  local setup="$1" l="$2"
  # setup=1: BUN_BE_BUN=1 makes the runtime binary behave as the bun CLI, so cluster workers (fork of process.execPath + script) work.
  if [ "$setup" = 1 ]; then ARGS=(/w/services/extension-host.js); else ARGS=(--service extension-host); fi
  start_inst "$l.log" E4_MODE=cluster E4_PORT=$PORT BUN_BE_BUN="$setup"; local primary=$LAST
  wait_ready "$l.log" "$primary" '^(listening primary|worker id=[0-9]+ exit)'; echo "ready $l rc=$? alive=$(alive "$primary")"
  sleep 0.5; show "$l.log"
  client "$l-balanced"
  local w2; w2="$(sed -n 's/^worker id=2 pid=\([0-9]*\) listening.*/\1/p' "$l.log" | head -n1)"
  if [ -n "$w2" ]; then kill -KILL "$w2" 2>/dev/null; sleep 0.5; echo "killed $l worker id=2 pid=$w2"; else echo "no worker id=2 pid in log"; fi
  client "$l-negctl"; show "$l.log"; teardown; ARGS=(--service extension-host)
}

variant_c() {
  start_inst c-b1.log E4_MODE=http E4_ID=c-b1 E4_PORT=3101 E4_REUSE=0; local b1=$LAST
  start_inst c-b2.log E4_MODE=http E4_ID=c-b2 E4_PORT=3102 E4_REUSE=0; local b2=$LAST
  wait_ready c-b1.log "$b1" '^(listening|error)'; wait_ready c-b2.log "$b2" '^(listening|error)'
  start_inst c-p.log E4_MODE=proxy E4_ID=proxy E4_PORT=$PORT E4_BACKENDS=3101,3102; local px=$LAST
  wait_ready c-p.log "$px" '^(listening|error)'; echo "ready c rc=$?"
  sleep 0.5; show c-b1.log; show c-b2.log; show c-p.log
  client c-balanced
  kill -KILL "$b2" 2>/dev/null; wait "$b2" 2>/dev/null; sleep 0.3; echo "killed c-b2 (alive=$(alive "$b2"))"
  client c-negctl; show c-p.log; teardown
}

variant_ctl() {
  start_inst ctl.log E4_MODE=http E4_ID=ctl1 E4_PORT=$PORT E4_REUSE=0; local p=$LAST
  wait_ready ctl.log "$p" '^(listening|error)'; echo "ready ctl rc=$?"
  show ctl.log; client ctl-single; teardown
}

sql() { # <name> <wal 0|1>
  local name="$1" wal="$2" db="/tmp/$1.db"
  rm -f "$db" "$db-wal" "$db-shm" "$db-journal"
  env E4_MODE=sqlite-setup E4_DB="$db" E4_WAL="$wal" "$R" --service extension-host; echo "setup exit=$?"
  local start=$(( $(date +%s%3N) + 1500 ))
  env E4_MODE=sqlite-writer E4_ID=w1 E4_DB="$db" E4_START=$start E4_N=1000 "$R" --service extension-host > "$name-w1.out" 2>&1 & local p1=$!
  env E4_MODE=sqlite-writer E4_ID=w2 E4_DB="$db" E4_START=$start E4_N=1000 "$R" --service extension-host > "$name-w2.out" 2>&1 & local p2=$!
  wait "$p1"; echo "writer w1 exit=$?"; wait "$p2"; echo "writer w2 exit=$?"
  show "$name-w1.out"; show "$name-w2.out"
  env E4_MODE=sqlite-check E4_DB="$db" "$R" --service extension-host; echo "check exit=$?"
  ls -l "$db"*
}

echo "ENV kernel=$(uname -r) arch=$(uname -m) nproc=$(nproc) cgroup_cpu_max=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null) mem_max=$(cat /sys/fs/cgroup/memory.max 2>/dev/null)"
for v in "$@"; do
  echo "VARIANT $v begin $(date +%s%3N)"
  case "$v" in
    a) variant_a ;; b0) variant_b 0 b0 ;; b) variant_b 1 b ;; c) variant_c ;; d) variant_d ;; ctl) variant_ctl ;;
    sql-del) sql sql-del 0 ;; sql-wal) sql sql-wal 1 ;;
    *) echo "unknown variant $v" ;;
  esac
  echo "VARIANT $v end $(date +%s%3N)"
done
