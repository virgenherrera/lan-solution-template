#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/runtime (linux-arm64 binary) and <outdir>/services/{gateway,extension-host}.js.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r1-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$out/services" "$out/config"

(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/runtime.ts" \
  --outfile "$out/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --format=esm --minify-syntax --minify-whitespace)

(cd "$scratch" && bun build --target=bun --format=esm "$here/extension-host.ts" \
  --outfile "$out/services/extension-host.js")

(cd "$scratch" && bun build --target=bun --format=esm "$here/migrate-entry.ts" \
  --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
  --outfile "$out/services/migrate.js" \
  --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)

(cd "$scratch" && bun build --target=bun --format=esm "$here/gateway-entry.ts" \
  --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
  --outfile "$out/services/gateway.js" \
  --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)

jq '.net.port = 3000' "$repo/apps/api-gateway/config/config.json" > "$out/config/config.json"
