#!/usr/bin/env bash
# K1.6 helper (owner step): serve the probe page on the LAN IP and tail reports. Ctrl-C stops it.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ip="$(ipconfig getifaddr en0)"
port="${1:-$((20000 + RANDOM % 20000))}"
work="$(mktemp -d)"
: > "$work/reports.jsonl"
pid=""
cleanup() { [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT INT TERM
bun "$here/server.ts" "$port" "$work/reports.jsonl" &
pid=$!
echo "K1.6 open on the phone (same Wi-Fi): http://$ip:$port/?run=k1.6"
echo "reports appear below (Ctrl-C to stop)"
tail -f "$work/reports.jsonl"
