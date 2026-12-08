#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/runtime (the r1 runtime.ts, unchanged, same flags as r1 build.sh), <outdir>/services/extension-host.js (e4.ts) and copies measure.sh.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-e4-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out/services"

(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/../r1-js-services/runtime.ts" \
  --outfile "$out/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --format=esm --minify-syntax --minify-whitespace)

(cd "$scratch" && bun build --target=bun --format=esm "$here/e4.ts" \
  --outfile "$out/services/extension-host.js")

cp "$here/measure.sh" "$out/measure.sh"
