#!/usr/bin/env bash
# G4.2 driver. Usage: run-g42.sh <scratchDir>   (scratch must be a mktemp -d outside the repo)
set -u
SCR=$1
S=$(cd "$(dirname "$0")" && pwd)
EXT="--external @nestjs/microservices --external @nestjs/microservices/* --external @nestjs/websockets --external @nestjs/websockets/* --external class-transformer --external class-validator"
mkdir -p "$SCR/empty" "$SCR/bin"
echo "## build"
( cd "$SCR/empty" && bun build --compile $EXT "$S/src/https-server.ts" --outfile "$SCR/bin/https-server" 2>&1 | tail -3 )
ls -l "$SCR/bin/https-server" | awk '{print "size_bytes=" $5}'
run() { # label kind port cwd cmd...
  local label=$1 kind=$2 port=$3 cwd=$4; shift 4
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "port $port busy"; return; fi
  local out="$SCR/tls-$label-$kind" err="$SCR/$label-$kind.err"
  ( cd "$cwd" && exec "$@" "$kind" "$port" "$out" ) 2> "$err" &
  local pid=$!
  for _ in $(seq 1 100); do grep -q READY "$err" 2>/dev/null && break; sleep 0.1; done
  echo "=== $label adapter=$kind port=$port"; cat "$err"
  echo "[1 curl --cacert https://localhost]"; curl -sS --cacert "$out/ca.crt" -w '\nhttp=%{http_code} ssl_verify_result=%{ssl_verify_result} http_version=%{http_version}\n' "https://localhost:$port/api/health"; echo "curl_exit=$?"
  echo "[2 curl --cacert https://127.0.0.1]"; curl -sS --cacert "$out/ca.crt" -o /dev/null -w 'http=%{http_code} ssl_verify_result=%{ssl_verify_result}\n' "https://127.0.0.1:$port/api/health"; echo "curl_exit=$?"
  echo "[3 curl without --cacert: must fail]"; curl -sS -o /dev/null "https://localhost:$port/api/health"; echo "curl_exit=$?"
  echo "[4 curl --cacert foreign CA: must fail]"; curl -sS -o /dev/null --cacert "$SCR/certs/foreign-ca.crt" "https://localhost:$port/api/health"; echo "curl_exit=$?"
  echo "[5 unknown route]"; curl -sS --cacert "$out/ca.crt" -o /dev/null -w 'http=%{http_code}\n' "https://localhost:$port/api/nope"
  echo "[6 openssl s_client]"; echo | openssl s_client -connect "127.0.0.1:$port" -servername localhost -CAfile "$out/ca.crt" -verify_return_error 2>/dev/null | grep -E 'Verify return code|^New,|Protocol  *:'
  kill -TERM "$pid"; wait "$pid" 2>/dev/null; echo "server_exit_after_SIGTERM=$?"
}
run bunrun express 42017 "$S" bun src/https-server.ts
run bunrun node 42018 "$S" bun src/https-server.ts
run binary express 42019 "$SCR/empty" env -i "$SCR/bin/https-server"
run binary node 42020 "$SCR/empty" env -i "$SCR/bin/https-server"
lsof -nP -iTCP:42017-42020 -sTCP:LISTEN; echo "listeners_left_exit=$? (1 = none)"
