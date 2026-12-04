#!/usr/bin/env bash
# Usage: build.sh <outdir>. r2-plugin-hosting build (unedited), then the E3b Nest-supervisor runtime as ./runtime
# (it restarts a child that exits), the E10b host and plugins/fault-oom.js.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-oom-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

bash "$here/../r2-plugin-hosting/build.sh" "$out"
rm -f "$out/runtime"
(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/../r2-nest-supervisor-only/runtime.ts" \
  --outfile "$out/runtime" --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
(cd "$scratch" && bun build --target=bun --format=esm "$here/host.ts" --outfile "$out/services/extension-host.js")
bun "$here/gen-oom.ts" "$out/plugins"
ls -l "$out/runtime" "$out/services" "$out/plugins/fault-oom.js"
