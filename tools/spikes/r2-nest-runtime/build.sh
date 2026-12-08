#!/usr/bin/env bash
# Usage: build.sh <outdir>. Builds <outdir>/v0 (r1 bare runtime, unchanged) and <outdir>/v1 (Nest standalone runtime), same r1 service bundles in both.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

bash "$here/../r1-js-services/build.sh" "$out/v0"
mkdir -p "$out/v1"
cp -R "$out/v0/services" "$out/v0/config" "$out/v1/"

# optional peers of @nestjs/common, @nestjs/core and @nestjs/websockets, loaded lazily; same list as ADR-001 R1
(cd "$scratch" && bun build --compile --target=bun-linux-arm64 "$here/nest-runtime.ts" \
  --outfile "$out/v1/runtime" \
  --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --format=esm --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
