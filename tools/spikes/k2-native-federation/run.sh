#!/usr/bin/env bash
# K2 runner. Builds (make.sh) when missing, starts the server on the LAN IP, drives Playwright Chromium and WebKit.
# Scratch dir is deleted on exit unless K2_KEEP=1. Playwright pinned to 1.65.1 (same pin as p1-disk-remote/run.sh).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="${K2_SCRATCH:-${TMPDIR:-/tmp}/k2-native-federation-scratch}"
playwright_version="1.65.1"
export K2_SCRATCH="$scratch"

cleanup() {
  if [ "${K2_KEEP:-0}" = "1" ]; then echo "K2_KEEP=1: scratch kept at $scratch"; else rm -rf "$scratch"; fi
}
trap cleanup EXIT

df -h / | tail -1 | sed 's/^/df before: /'
[ -f "$scratch/ws/dist/host/browser/index.html" ] && [ -f "$scratch/ws/dist/k2-remote/browser/remoteEntry.json" ] || bash "$here/make.sh"

lan_ip="$(ipconfig getifaddr en0)"
[ -n "$lan_ip" ] || { echo "no LAN IP on en0" >&2; exit 1; }

export PLAYWRIGHT_BROWSERS_PATH="$scratch/browsers"
mkdir -p "$scratch/pw"
cd "$scratch/pw"
printf '{"name":"k2-pw-scratch","private":true,"type":"module"}\n' > package.json
pnpm add --save-exact "playwright@$playwright_version"
pnpm dlx "playwright@$playwright_version" install chromium
webkit=1
pnpm dlx "playwright@$playwright_version" install webkit || webkit=0

status=0
K2_WEBKIT="$webkit" node "$here/probe.mjs" "$scratch" "$scratch/pw/node_modules/playwright/index.mjs" "$lan_ip" "$here/server.ts" || status=$?
df -h / | tail -1 | sed 's/^/df after (scratch still present): /'
exit "$status"
