#!/usr/bin/env bash
# K1 probe runner. Output per row: ID | expected | observed | PASS|FAIL|RECORDED. Exit 1 if a required row fails.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ip="$(ipconfig getifaddr en0)"
[ -n "$ip" ] || { echo "no LAN IP on en0" >&2; exit 2; }
port="${K1_PORT:-$((20000 + RANDOM % 20000))}"
secs="${K1_SECONDS:-10}"
work="$(mktemp -d)"
reports="$work/reports.jsonl"
: > "$reports"
srv=""
fail=0
stop_server() { [ -n "$srv" ] && kill "$srv" 2>/dev/null; wait "$srv" 2>/dev/null; srv=""; return 0; }
start_server() { bun "$here/server.ts" "$port" "$reports" > "$work/server.log" 2>&1 & srv=$!; sleep 1; }
cleanup() { stop_server; pkill -f "$work/.*k1-probe" 2>/dev/null; rm -rf "$work"; }
trap cleanup EXIT INT TERM
echo "lan ip $ip port $port (scratch $work)"

row_run() { # variant url -> runs the bundle executable until it exits
  K1_URL="$2" K1_SECONDS="$secs" "$work/apps/$1/k1-probe.app/Contents/MacOS/k1-probe" > "$work/app-$1.log" 2>&1
  echo "exit=$?" >> "$work/app-$1.log"
}
report_of() { grep "\"run\":\"$1\"" "$reports" | tail -1; }
field() { bun -e 'const r=JSON.parse(await Bun.stdin.text());console.log(r[process.argv[1]])' "$1"; }
row() { printf '%s | %s | %s | %s\n' "$1" "$2" "$3" "$4"; }

for v in default local; do
  bash "$here/build-app.sh" "$v" "$work/apps" > "$work/build-$v.log" 2>&1 || { echo "build $v failed, see:"; tail -20 "$work/build-$v.log"; exit 2; }
done
tail -1 "$work/build-local.log"
start_server

row_run default "http://127.0.0.1:$port/?run=k1.1"
r="$(report_of k1.1)"
if [ -n "$r" ]; then row K1.1 "report arrives (default plist, 127.0.0.1)" "arrived" PASS; else row K1.1 "report arrives (default plist, 127.0.0.1)" "no report" FAIL; fail=1; fi

row_run default "http://$ip:$port/?run=k1.2"
r="$(report_of k1.2)"
if [ -n "$r" ]; then row K1.2 "recorded (default plist, LAN IP)" "arrived" RECORDED; else row K1.2 "recorded (default plist, LAN IP)" "no report" RECORDED; fi

row_run local "http://$ip:$port/?run=k1.3"
r3="$(report_of k1.3)"
fb=""
if [ -n "$r3" ]; then
  row K1.3 "report arrives (NSAllowsLocalNetworking, LAN IP)" "arrived" PASS
else
  row K1.3 "report arrives (NSAllowsLocalNetworking, LAN IP)" "no report" FAIL; fail=1
  bash "$here/build-app.sh" arbitrary "$work/apps" > "$work/build-arbitrary.log" 2>&1 || { echo "build arbitrary failed"; tail -20 "$work/build-arbitrary.log"; }
  row_run arbitrary "http://$ip:$port/?run=k1.3b"
  fb="$(report_of k1.3b)"
  if [ -n "$fb" ]; then row K1.3b "weaker fallback (NSAllowsArbitraryLoads, LAN IP)" "arrived" RECORDED; r3="$fb"; else row K1.3b "weaker fallback (NSAllowsArbitraryLoads, LAN IP)" "no report" RECORDED; fi
fi

if [ -n "$r3" ] && [ "$(echo "$r3" | field fetchOk)" = true ] && [ "$(echo "$r3" | field importOk)" = true ]; then
  row K1.4 "fetchOk and importOk true on LAN IP" "fetchOk=true importOk=true" PASS
else
  row K1.4 "fetchOk and importOk true on LAN IP" "${r3:-no report}" FAIL; fail=1
fi
for k in k1.1 k1.2 k1.3 k1.3b; do
  rr="$(report_of $k)"; [ -n "$rr" ] && echo "K1.4 recorded $k: $rr"
done

stop_server
row_run local "http://$ip:$port/?run=k1.5"
if [ -z "$(report_of k1.5)" ]; then row K1.5 "no report with server stopped" "no report (server was stopped; negative control holds)" PASS; else row K1.5 "no report with server stopped" "report arrived" FAIL; fail=1; fi

echo "K1.6 not run (owner phone step: bash $here/serve-for-phone.sh)"
cp "$reports" "${K1_REPORTS_OUT:-/dev/null}" 2>/dev/null
[ "$fail" = 0 ] && echo "K1 RESULT PASS" || echo "K1 RESULT FAIL"
exit "$fail"
