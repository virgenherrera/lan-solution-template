#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/{stub,ipc,tcp}/{runtime,services/*.js} with the UNCHANGED r1 runtime.
# stub = r1 extension-host.ts (control), ipc = custom transport (a), tcp = TCP transport (b).
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
r1="$here/../r1-js-services"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out"

(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$r1/runtime.ts" \
  --outfile "$out/runtime.master" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --format=esm --minify-syntax --minify-whitespace)

source "$here/externals.sh"
bundle() { # <entry> <outfile> [bun args]; @nestjs/microservices is bundled, never external
  (cd "$scratch" && bun build --target=bun --format=esm "$1" \
    --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
    --outfile "$2" "${@:3}")
}

for variant in stub ipc tcp; do
  mkdir -p "$out/$variant/services"
  # hard link when possible: the r1 runtime resolves services/ next to its own binary
  ln "$out/runtime.master" "$out/$variant/runtime" 2>/dev/null || cp "$out/runtime.master" "$out/$variant/runtime"
  bundle "$here/idle.ts" "$out/$variant/services/gateway.js"
  bundle "$here/noop.ts" "$out/$variant/services/migrate.js"
done
bundle "$r1/extension-host.ts" "$out/stub/services/extension-host.js"
bundle "$here/host-ipc.ts" "$out/ipc/services/extension-host.js" "${r2_externals[@]}"
bundle "$here/host-tcp.ts" "$out/tcp/services/extension-host.js" "${r2_externals[@]}"
