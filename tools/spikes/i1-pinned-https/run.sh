#!/usr/bin/env bash
# I1 probe: Rust https client pinning one self-signed server key.
# usage: bash tools/spikes/i1-pinned-https/run.sh
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IP="$(ipconfig getifaddr en0)"
if [ -z "$IP" ]; then echo "I1 FATAL no LAN IP on en0" >&2; exit 2; fi
PORT=$((20000 + RANDOM % 20000))
SCRATCH="$(mktemp -d)"
TARGET="$(mktemp -d)"
SERVER_PID=""
FAILS=0

cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null
  wait 2>/dev/null
  rm -rf "$SCRATCH" "$TARGET"
}
trap cleanup EXIT

start_server() { # $1 = a|b
  bun "$HERE/server.ts" "$PORT" "$SCRATCH/$1" >"$SCRATCH/server-$1.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 100); do
    (exec 3<>"/dev/tcp/$IP/$PORT") 2>/dev/null && return 0
    sleep 0.1
  done
  echo "I1 FATAL server $1 did not listen on $IP:$PORT" >&2
  exit 2
}

stop_server() { kill "$SERVER_PID" 2>/dev/null; wait "$SERVER_PID" 2>/dev/null; SERVER_PID=""; }

echo "I1 lan=$IP port=$PORT"
df -h / | tail -1 | sed 's/^/I1 df before: /'

KEYS="$(bun "$HERE/make-keys.ts" "$SCRATCH")" || exit 2
PIN_A="$(echo "$KEYS" | sed -n 's/^A=//p')"
PIN_B="$(echo "$KEYS" | sed -n 's/^B=//p')"
echo "I1 spki sha256 A=$PIN_A"
echo "I1 spki sha256 B=$PIN_B"

CARGO_TARGET_DIR="$TARGET" cargo build --release --locked --manifest-path "$HERE/client/Cargo.toml" >"$SCRATCH/build.log" 2>&1 \
  || { cat "$SCRATCH/build.log"; exit 2; }
CLIENT="$TARGET/release/client"
echo "I1 client binary bytes: $(wc -c <"$CLIENT" | tr -d ' ')"

OUT=""; CODE=0
run_client() { OUT="$("$CLIENT" "$@" 2>"$SCRATCH/stderr")"; CODE=$?; }

# row ID expected observed-label PASS|FAIL
row() { # $1 id, $2 expected, $3 observed, $4 verdict (0 = pass)
  if [ "$4" -eq 0 ]; then v=PASS; else v=FAIL; FAILS=$((FAILS + 1)); fi
  echo "$1 | $2 | $3 | $v"
  echo "   json: $OUT"
}

describe() { # observed label from $OUT/$CODE
  case "$OUT" in
    *'"ok":true'*) echo "ok $(echo "$OUT" | sed -n 's/.*"status":\([0-9]*\).*/\1/p') $(echo "$OUT" | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')B" ;;
    *) echo "refused exit=$CODE" ;;
  esac
}

URL="https://$IP:$PORT"
start_server a

run_client --url "$URL/ping" --pin "$PIN_A"
case "$OUT" in *'"ok":true'*'"status":200'*) r=0;; *'"status":200'*'"ok":true'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 0 ] || r=1
row R1 "ok 200" "$(describe)" $r

run_client --url "$URL/big" --pin "$PIN_A"
case "$OUT" in *'"bytes":5242880'*'"ok":true'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 0 ] || r=1
row R2 "ok 5242880B" "$(describe)" $r

run_client --url "$URL/ping" --pin "$PIN_B"
case "$OUT" in *'pin mismatch'*'"ok":false'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 1 ] || r=1
row R3 "refused (pin mismatch)" "$(describe)" $r

run_client --url "$URL/ping"
case "$OUT" in *'"ok":false'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 1 ] || r=1
row R4 "refused (default roots)" "$(describe)" $r

stop_server
start_server b
run_client --url "$URL/ping" --pin "$PIN_A"
case "$OUT" in *'pin mismatch'*'"ok":false'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 1 ] || r=1
row R5 "refused (server B, client pins A)" "$(describe)" $r
# positive control: the same restarted server is reachable when pinning B
run_client --url "$URL/ping" --pin "$PIN_B"
case "$OUT" in *'"ok":true'*'"status":200'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 0 ] || r=1
row R5c "ok 200 (control: pin B on server B)" "$(describe)" $r
stop_server
start_server a

UPPER="$(echo "$PIN_A" | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//')"
run_client --url "$URL/ping" --pin "$UPPER"
case "$OUT" in *'"ok":true'*'"status":200'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 0 ] || r=1
row R6 "ok 200 (pin of A, upper case with colons)" "$(describe)" $r

run_client --url "$URL/ping" --pin "not-a-pin"
case "$OUT" in *'malformed --pin'*'"ok":false'*) r=0;; *) r=1;; esac
[ "$CODE" -eq 1 ] || r=1
grep -qi panick "$SCRATCH/stderr" && r=1
row R7 "refused (malformed pin, exit 1, no panic)" "$(describe)" $r

df -h / | tail -1 | sed 's/^/I1 df after: /'
if [ "$FAILS" -ne 0 ]; then echo "I1 RESULT FAIL ($FAILS rows)"; exit 1; fi
echo "I1 RESULT PASS"
