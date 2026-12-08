#!/usr/bin/env bash
# P1 smoke runner. Needs dist/api-gateway (nx run api-gateway:build). All state lives in a mktemp dir outside the repo,
# removed on exit. Playwright is pinned to 1.65.1: 1.65.2 was published less than minimumReleaseAge (1440 min) before the run.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
binary="$repo/dist/api-gateway"
playwright_version="1.65.1"

[ -x "$binary" ] || { echo "missing $binary: run nx run api-gateway:build first" >&2; exit 1; }

scratch="$(mktemp -d "${TMPDIR:-/tmp}/p1-disk-remote.XXXXXX")"
cleanup() { rm -rf "$scratch"; }
trap cleanup EXIT

export PLAYWRIGHT_BROWSERS_PATH="$scratch/browsers"
cd "$scratch"
printf '{"name":"p1-scratch","private":true,"type":"module"}\n' > package.json
pnpm add --save-exact "playwright@$playwright_version"
pnpm dlx "playwright@$playwright_version" install chromium
node "$here/probe.ts" "$scratch" "$scratch/node_modules/playwright/index.mjs" "$binary"
