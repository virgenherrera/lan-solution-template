#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/e6 (linux-arm64 compiled binary, scan-worker.ts as a second entrypoint) and copies measure.sh.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-e6-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out"

(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/e6.ts" "$here/scan-worker.ts" \
  --outfile "$out/e6" --no-compile-autoload-dotenv --no-compile-autoload-bunfig)
cp "$here/measure.sh" "$out/measure.sh"
