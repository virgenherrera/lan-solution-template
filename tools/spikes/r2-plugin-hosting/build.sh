#!/usr/bin/env bash
# Usage: build.sh <outdir>. r1 build (unedited) plus the E10 services and plugins.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-plugin-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

bash "$here/../r1-js-services/build.sh" "$out"
mv "$out/services/gateway.js" "$out/services/gateway-r1.js"
for entry in extension-host gateway worker-entry; do
  (cd "$scratch" && bun build --target=bun --format=esm "$here/$entry.ts" --outfile "$out/services/$entry.js")
done
bun "$here/gen-plugins.ts" "$out/plugins"
ls -l "$out/plugins" | head -4
