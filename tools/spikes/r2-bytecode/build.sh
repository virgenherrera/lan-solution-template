#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/V0..V4 (+ V1c) and prints their commands.
# V0 control (r1 build) | V1 gateway --bytecode | V2 runtime --bytecode | V3 both | V4 gateway --minify | V1c gateway cjs, no bytecode.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
r1="$here/../r1-js-services"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out"

externals=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
tsc_override=(--tsconfig-override "$repo/apps/api-gateway/tsconfig.json")

bun_run() { echo "+ (cd scratch) bun build $*" >&2; (cd "$scratch" && bun build "$@"); }

runtime() { # runtime <outfile> [extra flags]
  local o="$1"; shift
  bun_run --compile --target=bun-linux-arm64 "$r1/runtime.ts" --outfile "$o" \
    --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
    --format=esm --minify-syntax --minify-whitespace "$@"
}

runtime "$out/rt-plain"
runtime "$out/rt-bytecode" --bytecode

for v in V0 V1 V2 V3 V4 V1c; do mkdir -p "$out/$v/services" "$out/$v/config"; done

for v in V0 V1 V4 V1c; do cp "$out/rt-plain" "$out/$v/runtime"; done
for v in V2 V3; do cp "$out/rt-bytecode" "$out/$v/runtime"; done
rm "$out/rt-plain" "$out/rt-bytecode"

for v in V0 V1 V2 V3 V4 V1c; do
  bun_run --target=bun --format=esm "$r1/extension-host.ts" --outfile "$out/$v/services/extension-host.js"
  bun_run --target=bun --format=esm "$r1/migrate-entry.ts" "${tsc_override[@]}" \
    --outfile "$out/$v/services/migrate.js" --minify-syntax --minify-whitespace "${externals[@]}"
  jq '.net.port = 3000' "$repo/apps/api-gateway/config/config.json" > "$out/$v/config/config.json"
done

# V0, V2: r1 gateway (esm, TLA entry, no bytecode). V2 differs only by the runtime.
for v in V0 V2; do
  bun_run --target=bun --format=esm "$r1/gateway-entry.ts" "${tsc_override[@]}" \
    --outfile "$out/$v/services/gateway.js" --minify-syntax --minify-whitespace "${externals[@]}"
done
# V1, V3: cjs + --bytecode (outdir, because bytecode also emits gateway.jsc).
for v in V1 V3; do
  bun_run --target=bun --format=cjs --bytecode "$here/gateway-entry.ts" "${tsc_override[@]}" \
    --outdir "$out/$v/services" --entry-naming gateway.js --minify-syntax --minify-whitespace "${externals[@]}"
done
# V1c: the cjs bundle without bytecode (attribution: format change vs bytecode).
bun_run --target=bun --format=cjs "$here/gateway-entry.ts" "${tsc_override[@]}" \
  --outfile "$out/V1c/services/gateway.js" --minify-syntax --minify-whitespace "${externals[@]}"
# V4: --minify (syntax + whitespace + identifiers), esm like V0.
bun_run --target=bun --format=esm "$r1/gateway-entry.ts" "${tsc_override[@]}" \
  --outfile "$out/V4/services/gateway.js" --minify "${externals[@]}"
