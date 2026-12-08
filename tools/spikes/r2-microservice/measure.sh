#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output mounted at /w (stub/, ipc/, tcp/, each with runtime + services/).
# For each variant, 3 runs: start the unchanged r1 runtime (supervisor), wait for the extension host "ready", settle, ping, read PSS/RSS.
set -uo pipefail

runs=3
port=4000

tcp_ping() { # Nest TCP frame: <byte length>#<json>
  local body='{"pattern":"ping","data":{},"id":"1"}'
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf '%s#%s' "${#body}" "$body" >&3
  local reply=""
  IFS= read -r -t 3 -n 80 reply <&3 || true
  exec 3<&-
  echo "$reply"
}

echo "| variant | run | pid | PSS kB | RSS kB | ready | ping/pong |"
echo "|---|---|---|---|---|---|---|"
for variant in stub ipc tcp; do
  for run in $(seq 1 "$runs"); do
    log="/w/$variant/run-$run.log"
    "/w/$variant/runtime" > "$log" 2>&1 &
    sup=$!
    ready=no
    for _ in $(seq 1 100); do
      grep -q 'extension-host ready' "$log" && { ready=yes; break; }
      sleep 0.2
    done
    sleep 5
    pong=no
    if [ "$variant" = tcp ]; then
      reply="$(tcp_ping 2>&1)"
      case "$reply" in *'"response":"pong"'*) pong="yes ($reply)" ;; *) pong="no ($reply)" ;; esac
    else
      grep -q 'extension-host pong' "$log" && pong=yes
    fi
    pid=""
    pss=0
    rss=0
    for dir in /proc/[0-9]*; do
      cmd="$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null || true)"
      case "$cmd" in "/w/$variant/runtime --service extension-host"*) ;; *) continue ;; esac
      pid="${dir#/proc/}"
      pss="$(awk '/^Pss:/{print $2}' "$dir/smaps_rollup")"
      rss="$(awk '/^Rss:/{print $2}' "$dir/smaps_rollup")"
    done
    echo "| $variant | $run | ${pid:-none} | $pss | $rss | $ready | $pong |"
    kill -TERM "$sup"
    wait "$sup" 2>/dev/null
    echo "$variant run $run supervisor exit: $?" >&2
  done
done
for variant in stub ipc tcp; do
  echo "--- $variant/run-1.log"
  cat "/w/$variant/run-1.log"
done
