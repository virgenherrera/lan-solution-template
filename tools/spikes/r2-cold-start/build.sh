#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/{a,b,c,d}, each a self-contained directory (real copies, no hard links):
# a single compiled binary (apps/api-gateway/compile.sh flags, linux-arm64, no web assets) | b r1 runtime + JS bundles
# c r1 with --bytecode (r2-bytecode V3: runtime and gateway bytecode) | d Nest supervisor-only (r2-nest-supervisor-only v3).
# Copies the flags of the existing spike scripts; it does not edit them.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
spikes="$here/.."
r1="$spikes/r1-js-services"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-cold-build.XXXXXX")"
trap 'rm -rf "$scratch" || echo "warn: scratch left at $scratch" >&2' EXIT
mkdir -p "$out"

ext=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
tsc=(--tsconfig-override "$repo/apps/api-gateway/tsconfig.json")
bb() { echo "+ bun build $*" >&2; (cd "$scratch" && bun build "$@"); }

# a: compile.sh flags (bytecode, esm, minify syntax+whitespace), arm64 target, no --asset (web build not part of this question)
mkdir -p "$out/a/config"
bb --compile --target=bun-linux-arm64 "$repo/apps/api-gateway/src/main.ts" "${tsc[@]}" --outfile "$out/a/api-gateway" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --bytecode --format=esm --minify-syntax --minify-whitespace "${ext[@]}"
jq '.net.port = 3000' "$repo/apps/api-gateway/config/config.json" > "$out/a/config/config.json"

# b: r1 build.sh as is
bash "$r1/build.sh" "$out/b"

# c: r2-bytecode V3 recipe: runtime --bytecode, gateway cjs --bytecode, same extension-host and migrate bundles as b
mkdir -p "$out/c/services" "$out/c/config"
bb --compile --target=bun-linux-arm64 "$r1/runtime.ts" --outfile "$out/c/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace --bytecode
bb --target=bun --format=esm "$r1/extension-host.ts" --outfile "$out/c/services/extension-host.js"
bb --target=bun --format=esm "$r1/migrate-entry.ts" "${tsc[@]}" --outfile "$out/c/services/migrate.js" --minify-syntax --minify-whitespace "${ext[@]}"
bb --target=bun --format=cjs --bytecode "$spikes/r2-bytecode/gateway-entry.ts" "${tsc[@]}" \
  --outdir "$out/c/services" --entry-naming gateway.js --minify-syntax --minify-whitespace "${ext[@]}"
jq '.net.port = 3000' "$repo/apps/api-gateway/config/config.json" > "$out/c/config/config.json"

# d: r2-nest-supervisor-only run-v3.sh recipe (r1 build, supervisor.js bundle, runtime-v3 binary without Nest)
sup="$spikes/r2-nest-supervisor-only"
bash "$r1/build.sh" "$out/d"
bb --target=bun --format=esm "$sup/supervisor.ts" --outfile "$out/d/services/supervisor.js" "${tsc[@]}" --minify-syntax --minify-whitespace "${ext[@]}"
rm "$out/d/runtime"
bb --compile --target=bun-linux-arm64 "$sup/runtime-v3.ts" --outfile "$out/d/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace
