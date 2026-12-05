#!/usr/bin/env bash
# Usage: build.sh <outdir>. <outdir>/runtime = r1 runtime unchanged, <outdir>/services/extension-host.js = e4b.ts, plus measure.sh.
set -euo pipefail
out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-e4b-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out/services"
(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/../r1-js-services/runtime.ts" --outfile "$out/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace)
(cd "$scratch" && bun build --target=bun --format=esm "$here/e4b.ts" --outfile "$out/services/extension-host.js")
cp "$here/measure.sh" "$out/measure.sh"
