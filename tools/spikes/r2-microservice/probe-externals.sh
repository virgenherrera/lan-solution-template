#!/usr/bin/env bash
# Usage: probe-externals.sh. Bundles both hosts with NO externals and prints the distinct resolve errors (expected: exit 1).
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-probe.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
for entry in host-ipc host-tcp; do
  echo "== $entry (no externals)"
  (cd "$scratch" && bun build --target=bun --format=esm "$here/$entry.ts" \
    --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
    --outfile "$scratch/$entry.js" 2>&1 | grep -E '^error:' | sort | uniq -c)
  echo "bun exit: ${PIPESTATUS[0]}"
done
