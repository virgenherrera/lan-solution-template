#!/usr/bin/env bash
# K2 manual server: serves the built host and remote on the LAN IP and tails the reports. Needs the scratch builds (run.sh with K2_KEEP=1).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="${K2_SCRATCH:-${TMPDIR:-/tmp}/k2-native-federation-scratch}"
port="${K2_PORT:-4290}"
[ -f "$scratch/ws/dist/host/browser/index.html" ] || bash "$here/make.sh"

lan_ip="$(ipconfig getifaddr en0)"
[ -n "$lan_ip" ] || { echo "no LAN IP on en0" >&2; exit 1; }
reports="$scratch/reports-manual.jsonl"
: > "$reports"

bun "$here/server.ts" "$port" "$scratch/ws/dist/host/browser" "$scratch/ws/dist/k2-remote/browser" "$reports" &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
echo "open: http://$lan_ip:$port/?run=manual"
echo "reports: $reports"
tail -f "$reports"
