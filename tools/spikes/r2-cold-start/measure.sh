#!/usr/bin/env bash
# Inside the linux/arm64 container, build output at /w. Usage: measure.sh <variant> <run>. One cold start per container.
# Prints RESULT: health_ms = exec -> first "HTTP/1.1 200" on /api/health; ready_ms = exec -> log line "gateway ready" (b-d only).
set -uo pipefail
v="$1"; run="$2"; port=3000
cd "/w/$v"
find . -name '*.sqlite*' -delete 2>/dev/null
rm -rf data logs
bin=./runtime; [ "$v" = a ] && bin=./api-gateway
log="/w/$v.$run.log"
t0=$(date +%s%N)
# stdin stays open (the single binary stops on stdin EOF, sidecar protocol); same for every variant
tail -f /dev/null | "$bin" > "$log" 2>&1 &
sup=$!
tready=""
tok=""
for _ in $(seq 1 100000); do
  if [ -z "$tready" ] && [[ "$(<"$log")" == *"gateway ready"* || "$(<"$log")" == *'"state":"running"'* ]]; then tready=$(date +%s%N); fi
  if { exec 3<>"/dev/tcp/127.0.0.1/$port"; } 2>/dev/null; then
    printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&3
    line=""; read -r line <&3 2>/dev/null
    exec 3<&-
    case "$line" in HTTP/1.1\ 200*) tok=$(date +%s%N); break ;; esac
  fi
  [ $(( $(date +%s%N) - t0 )) -gt 60000000000 ] && break
done
# after the first 200, wait up to 3 s more for the supervisor log line "gateway ready" (b-d)
for _ in $(seq 1 300); do [ -n "$tready" ] && break; [[ "$(<"$log")" == *"gateway ready"* || "$(<"$log")" == *'"state":"running"'* ]] && tready=$(date +%s%N) && break; sleep 0.01; done
if [ -n "$tok" ]; then echo "RESULT $v run=$run health_ms=$(( (tok - t0) / 1000000 )) ready_ms=${tready:+$(( (tready - t0) / 1000000 ))}"; else echo "RESULT $v run=$run health_ms=none (timeout 60 s)"; fi
kill -9 "$sup" 2>/dev/null
echo "--- $v run $run log"
cat "$log"
