#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
source_binary="$repo/dist/api-gateway"
pointer="${TMPDIR:-/tmp}/p6-lan-devices.current"
http_port="${P6_HTTP_PORT:-3080}"
https_port="${P6_HTTPS_PORT:-3443}"
emulator_alias="10.0.2.2"
page_path="/plugins/p6/index.html"

alive() {
  [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null
}

lan_ip() {
  local ip iface
  ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
  if [ -z "$ip" ]; then
    iface="$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')"
    ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
  fi
  printf '%s' "$ip"
}

read_state() {
  [ -f "$pointer" ] || { echo "no run state at $pointer: run up first" >&2; exit 1; }
  root="$(cat "$pointer")"
  base="$root/base"
  run="$root/run"
  . "$run/state.env"
}

cmd_up() {
  [ -x "$source_binary" ] || { echo "missing $source_binary: the parent owns the build" >&2; exit 1; }
  local root base run ip mac pid code https_code
  if [ -f "$pointer" ]; then
    root="$(cat "$pointer")"
  else
    root="$(mktemp -d "${TMPDIR:-/tmp}/p6-lan-devices.XXXXXX")"
    printf '%s\n' "$root" > "$pointer"
  fi
  base="$root/base"
  run="$root/run"
  mkdir -p "$base/config" "$run" "$base/plugins"

  if [ -f "$run/gateway.pid" ] && alive "$(cat "$run/gateway.pid")"; then
    echo "already up: pid $(cat "$run/gateway.pid")" >&2
    exit 1
  fi
  for port in "$http_port" "$https_port"; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "port $port is busy; set P6_HTTP_PORT and P6_HTTPS_PORT to another pair" >&2
      exit 1
    fi
  done

  ip="$(lan_ip)"
  [ -n "$ip" ] || { echo "no LAN IPv4 on en0 or the default route interface" >&2; exit 1; }
  mac="$(scutil --get LocalHostName | tr '[:upper:]' '[:lower:]')"

  cp -f "$source_binary" "$base/api-gateway"
  chmod 755 "$base/api-gateway"

  cat > "$base/config/config.json" <<JSON
{
  "net": { "bind": "0.0.0.0", "httpPort": $http_port, "httpsPort": $https_port },
  "tls": { "extraNames": ["$ip", "$emulator_alias", "$mac.local"] },
  "db": { "engine": "sqlite", "file": "app.sqlite" },
  "supervisor": {
    "readyTimeoutMs": 30000,
    "restartBackoffBaseMs": 50,
    "restartWindowMs": 300000,
    "maxRestarts": 5,
    "stableResetMs": 60000,
    "stopGraceMs": 5000,
    "certCheckIntervalMs": 86400000
  }
}
JSON

  (cd "$run" && env -i "$base/api-gateway" --generate-certs) > "$run/generate-certs.json" 2> "$run/generate-certs.err"
  cat "$run/generate-certs.json"

  cp -R "$here/app/." "$base/plugins/"

  [ -p "$run/stdin.fifo" ] || mkfifo "$run/stdin.fifo"
  sleep 604800 > "$run/stdin.fifo" 2>/dev/null &
  printf '%s\n' "$!" > "$run/holder.pid"
  env -i "$base/api-gateway" < "$run/stdin.fifo" > "$run/gateway.log" 2>&1 &
  printf '%s\n' "$!" > "$run/gateway.pid"

  printf 'root=%s\nbase=%s\nrun=%s\nip=%s\nmac=%s\nhttp_port=%s\nhttps_port=%s\n' \
    "$root" "$base" "$run" "$ip" "$mac" "$http_port" "$https_port" > "$run/state.env"

  code=000
  for _ in $(seq 1 150); do
    code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$http_port/" || true)"
    [ "$code" = 308 ] && break
    sleep 0.2
  done
  echo "http redirect probe 127.0.0.1:$http_port -> $code"
  if [ "$code" != 308 ]; then
    echo "gateway not ready; log:" >&2
    cat "$run/gateway.log" >&2
    exit 1
  fi

  https_code="$(curl -sS -o /dev/null -w '%{http_code}' --cacert "$base/certs/ca.crt" "https://$ip:$https_port$page_path" 2>"$run/curl-lan.err" || true)"
  echo "https probe https://$ip:$https_port$page_path with ca.crt -> $https_code"
  echo "gateway pid $(cat "$run/gateway.pid") up; base=$base"
}

cmd_down() {
  read_state
  local pid i holder
  pid="$(cat "$run/gateway.pid" 2>/dev/null || true)"
  if alive "$pid"; then
    kill -TERM "$pid"
    for i in $(seq 1 75); do
      alive "$pid" || break
      sleep 0.2
    done
    if alive "$pid"; then
      kill -KILL "$pid"
      echo "gateway pid $pid still alive after 15 s: sent SIGKILL"
    else
      echo "gateway pid $pid stopped"
    fi
  else
    echo "gateway not running"
  fi
  for holder in $(pgrep -f -- "$base/api-gateway" 2>/dev/null || true); do
    kill -TERM "$holder" 2>/dev/null || true
    echo "leftover gateway process $holder signalled"
  done
  holder="$(cat "$run/holder.pid" 2>/dev/null || true)"
  if alive "$holder"; then
    kill "$holder" 2>/dev/null || true
    echo "stdin holder $holder stopped"
  fi
  if curl -sS -o /dev/null --max-time 3 "https://127.0.0.1:$https_port$page_path" 2>/dev/null; then
    echo "https port $https_port still answers"
  else
    echo "https port $https_port closed"
  fi
  echo "gateway log tail:"
  tail -n 5 "$run/gateway.log" || true
}

cmd_info() {
  read_state
  local pid status ca_sha
  pid="$(cat "$run/gateway.pid" 2>/dev/null || true)"
  if alive "$pid"; then status="up pid $pid"; else status="down"; fi
  ca_sha="$(shasum -a 256 "$base/certs/ca.crt" | awk '{print $1}')"
  cat <<INFO
state: gateway $status
LAN URL (iPhone, Safari): https://$ip:$https_port$page_path
LAN name URL (alternative): https://$mac.local:$https_port$page_path
emulator URL (Android, 10.0.2.2 is the host alias): https://$emulator_alias:$https_port$page_path
redirect URL (http, 308 to https): http://$ip:$http_port/
CA certificate (copy to the phone): $base/certs/ca.crt
CA certificate sha256: $ca_sha
gateway binary (the firewall prompt names this path): $base/api-gateway
firewall: the first time the binary listens on 0.0.0.0, macOS may ask "Do you want the application api-gateway to accept incoming network connections?". Choose Allow once. This harness does not change firewall settings.
INFO
}

[ "$#" -eq 1 ] || { echo "usage: run.sh up|down|info" >&2; exit 2; }
case "$1" in
  up) cmd_up ;;
  down) cmd_down ;;
  info) cmd_info ;;
  *) echo "usage: run.sh up|down|info" >&2; exit 2 ;;
esac
