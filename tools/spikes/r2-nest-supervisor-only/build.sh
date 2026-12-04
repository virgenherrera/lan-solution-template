#!/usr/bin/env bash
# Usage: build.sh <outdir>. <outdir>/v0 = r1 bare runtime (unchanged build), v1 = E3 Nest in every role (r2-nest-runtime source),
# v2 = E3b Nest only in the supervisor role. Real copies of the services per variant, no hard links.
set -euo pipefail

out="${1:?usage: build.sh <outdir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-sup-build.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

bash "$here/../r1-js-services/build.sh" "$out/v0"
for v in v1 v2; do mkdir -p "$out/$v"; cp -R "$out/v0/services" "$out/v0/config" "$out/$v/"; done

# same optional-peer externals as ADR-001 R1 and the E3 build
ext=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
common=(--compile --target=bun-linux-arm64 --tsconfig-override "$repo/apps/api-gateway/tsconfig.json"
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace)
(cd "$scratch" && bun build "${common[@]}" "$here/../r2-nest-runtime/nest-runtime.ts" --outfile "$out/v1/runtime" "${ext[@]}")
(cd "$scratch" && bun build "${common[@]}" "$here/runtime.ts" --outfile "$out/v2/runtime" "${ext[@]}")
