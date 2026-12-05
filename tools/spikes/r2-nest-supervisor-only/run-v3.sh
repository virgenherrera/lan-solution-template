#!/usr/bin/env bash
# Usage: run-v3.sh <results dir>. Follow-up variant v3 (no Nest in the binary, supervisor.js bundle): 3 runs, one container at a time.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
results="${1:?usage: run-v3.sh <results dir>}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-sup3.XXXXXX")"
build="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-sup3-build.XXXXXX")"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
cleanup() {
  rm -rf "$scratch" "$build" || echo "warn: scratch left at $scratch $build" >&2
  if [ "$had_image" = 0 ]; then docker rmi "$image" > /dev/null 2>&1 || echo "warn: could not remove $image" >&2; fi
}
trap cleanup EXIT

df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df-v3.txt"
bash "$here/../r1-js-services/build.sh" "$scratch/v3"
ext=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
(cd "$build" && bun build --target=bun --format=esm "$here/supervisor.ts" --outfile "$scratch/v3/services/supervisor.js" \
  --tsconfig-override "$repo/apps/api-gateway/tsconfig.json" --minify-syntax --minify-whitespace "${ext[@]}")
rm "$scratch/v3/runtime"
(cd "$build" && bun build --compile --target=bun-linux-arm64 "$here/runtime-v3.ts" --outfile "$scratch/v3/runtime" \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace)
cp "$here/measure.sh" "$scratch/measure.sh"
ls -l "$scratch/v3/runtime" "$scratch/v3/services" | tee "$results/sizes-v3.txt"
for run in 1 2 3; do
  docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v "$scratch:/w" "$image" bash /w/measure.sh v3 "$run" > "$results/stdout-v3-$run.txt" 2>&1
  grep -E '^(RESULT|KILL|EXIT) ' "$results/stdout-v3-$run.txt" || { echo "NO RESULT LINES in stdout-v3-$run.txt" >&2; cat "$results/stdout-v3-$run.txt" >&2; }
done
df -h / | tail -1 | sed 's/^/df after: /' | tee -a "$results/df-v3.txt"
