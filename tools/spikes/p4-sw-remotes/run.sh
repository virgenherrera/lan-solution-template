#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
binary="$repo/dist/api-gateway"
playwright_version="1.65.1"
tls_mode="${1:-spki}"

case "$tls_mode" in
  spki|localhost|all) ;;
  *) echo "unknown tls mode: $tls_mode (spki|localhost|all)" >&2; exit 1 ;;
esac
[ -x "$binary" ] || { echo "missing $binary" >&2; exit 1; }
pkg="$(cd "$repo/apps/web" && node -p "require('path').dirname(require.resolve('@angular/service-worker/package.json'))")"

scratch="$(mktemp -d "${TMPDIR:-/tmp}/p4-sw-remotes.XXXXXX")"
cleanup() { rm -rf "$scratch"; }
trap cleanup EXIT

export PLAYWRIGHT_BROWSERS_PATH="$scratch/browsers"
cd "$scratch"
printf '{"name":"p4-scratch","private":true,"type":"module"}\n' > package.json
pnpm add --save-exact "playwright@$playwright_version"
pnpm dlx "playwright@$playwright_version" install chromium
node "$here/probe.ts" "$scratch" "$scratch/node_modules/playwright/index.mjs" "$binary" "$pkg" "$here" "$tls_mode"
