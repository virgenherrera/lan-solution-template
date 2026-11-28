#!/usr/bin/env bash
# Compiles the gateway plus the Angular build into one binary: dist/api-gateway.
# Usage: compile.sh (run through `nx run api-gateway:compile`; web:build must have run first).
# Rules: ADR-001 R1 (optional Nest packages external), R3 (scratch cwd outside the repo),
# R4 (--bytecode needs --format=esm), R5 (no --minify), R6 (--asset=<dir> keeps nested names).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
assets="$repo/apps/web/dist/web/browser"
out="$repo/dist/api-gateway"

[ -f "$assets/index.html" ] || { echo "missing $assets/index.html: run web:build first" >&2; exit 1; }

scratch="$(mktemp -d "${TMPDIR:-/tmp}/api-gateway-compile.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$repo/dist"

(cd "$scratch" && bun build --compile "$here/src/main.ts" \
  --tsconfig-override "$here/tsconfig.json" \
  --outfile "$out" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --bytecode --format=esm \
  --minify-syntax --minify-whitespace \
  -e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer \
  --asset="$assets")
