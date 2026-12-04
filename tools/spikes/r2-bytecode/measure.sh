#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output mounted at /w.
# Usage: measure.sh "<variants>" <runs>. Prints raw lines: H/R/E/X records parsed by run.sh.
set -uo pipefail
variants="${1:?variants}"; runs="${2:-3}"
port=3000

http_status() {
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&3
  head -n 1 <&3 | tr -d '\r'
  exec 3<&-
}

for v in $variants; do
  for run in $(seq 1 "$runs"); do
    /w/$v/runtime > /w/$v.$run.log 2>&1 &
    sup=$!
    status=""
    for _ in $(seq 1 150); do
      status="$(http_status 2>/dev/null || true)"
      [ -n "$status" ] && break
      sleep 0.2
    done
    sleep 5
    status2="$(http_status 2>/dev/null || true)"
    echo "H $v $run |${status:-no response}|${status2:-no response}|"
    for dir in /proc/[0-9]*; do
      pid="${dir#/proc/}"
      cmd="$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null || true)"
      case "$cmd" in /w/$v/runtime*) ;; *) continue ;; esac
      case "$cmd" in
        *"--service gateway"*) role=gateway ;;
        *"--service extension-host"*) role=extension-host ;;
        *) role=supervisor ;;
      esac
      pss="$(awk '/^Pss:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
      rss="$(awk '/^Rss:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
      anon="$(awk '/^Pss_Anon:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
      file="$(awk '/^Pss_File:/{print $2}' "$dir/smaps_rollup" 2>/dev/null || echo 0)"
      echo "R $v $run $role $pss $rss $anon $file"
    done
    kill -TERM "$sup"
    wait "$sup" 2>/dev/null
    echo "X $v $run supervisor_exit=$?"
    sed "s/^/L $v $run /" /w/$v.$run.log
    sleep 1
  done
done
