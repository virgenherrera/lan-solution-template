#!/usr/bin/env bash
# Runs inside the linux/arm64 container with the build output at /w. Usage: measure.sh <base|ctl> <run>
# base = E3b v3 supervisor unchanged (control for PSS), ctl = v3 + unix-socket control channel.
set -uo pipefail
v="$1"; run="$2"; port=3000
R="/w/$v/runtime"
export CTL_SOCK=/tmp/lan-ctl.sock
cd "/w/$v"
./runtime > "/w/$v.$run.log" 2>&1 &
sup=$!
now() { date +%s%3N; }
http_status() {
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf 'GET /api/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n' >&3
  head -n 1 <&3
  exec 3<&-
}
find_pid() { # glob on the space-joined cmdline, skip $2
  local d p cmd
  for d in /proc/[0-9]*; do
    p="${d#/proc/}"
    cmd="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null || true)"
    case "$cmd" in $1) [ "$p" != "${2:-}" ] && { echo "$p"; return 0; } ;; esac
  done
  return 1
}
kb() { awk -v k="$2:" '$1==k{print $2}' "/proc/$1/smaps_rollup" 2>/dev/null || echo 0; }
wait_new() { # <glob> <old pid> <timeout_ms> -> prints new pid and elapsed
  local t0 n; t0=$(now)
  while [ $(( $(now) - t0 )) -lt "$3" ]; do
    n="$(find_pid "$1" "$2" 2>/dev/null || true)"
    [ -n "$n" ] && { echo "$n"; return 0; }
    sleep 0.02
  done
  return 1
}

st=""
for _ in $(seq 1 150); do st="$(http_status 2>/dev/null || true)"; [ -n "$st" ] && break; sleep 0.2; done
sleep 5
st2="$(http_status 2>/dev/null || true)"
eh="$(find_pid '*--service extension-host *')"; gw="$(find_pid '*--service gateway *')"
tp=0; for p in $sup $gw $eh; do tp=$((tp + $(kb "$p" Pss))); done
echo "RESULT $v run=$run health='${st:-none}' health2='${st2:-none}' sup_pss=$(kb $sup Pss) gw_pss=$(kb $gw Pss) eh_pss=$(kb $eh Pss) total_pss=$tp"

if [ "$v" = ctl ]; then
  echo "SOCK $(ls -l $CTL_SOCK 2>&1)"
  echo "STATUS initial $("$R" ctl status)"
  for svc in extension-host gateway; do
    old="$(find_pid "*--service $svc *")"
    t0=$(now); out="$("$R" ctl restart $svc)"; rc=$?; t1=$(now)
    new="$(find_pid "*--service $svc *" || echo none)"
    line="CTL restart $svc rc=$rc out='$out' old=$old new_by_proc=$new pid_changed=$([ "$new" != "$old" ] && [ "$new" != none ] && echo yes || echo no) ctl_ms=$((t1 - t0))"
    if [ "$svc" = gateway ]; then
      h=""; while [ $(( $(now) - t0 )) -lt 30000 ]; do h="$(http_status 2>/dev/null || true)"; case "$h" in *' 200 '*) break ;; esac; h=""; sleep 0.02; done
      line="$line health_status='${h:-none}' health_ms_from_call=$(( $(now) - t0 ))"
    fi
    echo "$line"
  done
  sleep 1
  echo "STATUS after_two_restarts $("$R" ctl status)"
  eh0="$(find_pid '*--service extension-host *')"; gw0="$(find_pid '*--service gateway *')"
  s0="$("$R" ctl status)"
  out="$("$R" ctl restart nope)"; rc=$?
  s1="$("$R" ctl status)"
  echo "NOPE rc=$rc out='$out' status_unchanged=$([ "$s0" = "$s1" ] && echo yes || echo no) eh_pid_unchanged=$([ "$eh0" = "$(find_pid '*--service extension-host *')" ] && echo yes || echo no) gw_pid_unchanged=$([ "$gw0" = "$(find_pid '*--service gateway *')" ] && echo yes || echo no)"
  out="$("$R" ctl bogus)"; echo "BOGUS rc=$? out='$out'"
  for i in 1 2 3 4 5 6; do out="$("$R" ctl restart extension-host)"; echo "ONDEMAND $i rc=$? out='$out'"; done
  echo "STATUS after_8_ondemand $("$R" ctl status)"
  restarted=0
  for i in 1 2 3 4 5 6 7 8; do
    old="$(find_pid '*--service extension-host *' || true)"
    [ -z "$old" ] && { echo "CRASH $i no extension-host process"; break; }
    kill -9 "$old"; t0=$(now)
    new="$(wait_new '*--service extension-host *' "$old" 3000 || true)"
    if [ -n "$new" ]; then restarted=$((restarted + 1)); echo "CRASH $i restarted=yes old=$old new=$new ms=$(( $(now) - t0 ))"; else echo "CRASH $i restarted=no old=$old after_ms=$(( $(now) - t0 ))"; break; fi
  done
  echo "CRASHES restarted_before_exhaustion=$restarted (budget max 5 per 60 s; expect 5 if the 8 on-demand restarts took none)"
  echo "STATUS end $("$R" ctl status)"
  echo "SOCK_after_exit_check"
fi

kill -TERM "$sup"; wait "$sup" 2>/dev/null
echo "EXIT $v run=$run supervisor_exit=$? sock_left=$([ -e $CTL_SOCK ] && echo yes || echo no)"
echo "--- $v run $run log"
cat "/w/$v.$run.log"
