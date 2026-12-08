#!/usr/bin/env bash
# Usage: run.sh <results dir> [cycles=3]. One container at a time, load1 gate before each, interleaved base/ctl.
set -euo pipefail
image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
results="${1:?usage: run.sh <results dir> [cycles]}"; cycles="${2:-3}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-ctl.XXXXXX")"; build="$(mktemp -d "${TMPDIR:-/tmp}/r2-ctl-build.XXXXXX")"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
cleanup() { rm -rf "$scratch" "$build" || echo "warn: scratch left $scratch $build" >&2
  if [ "$had_image" = 0 ]; then docker rmi "$image" > /dev/null 2>&1 || echo "warn: image not removed" >&2; fi; }
trap cleanup EXIT
load1() { sysctl -n vm.loadavg | awk '{print $2}'; }
gate() { local t0; t0=$(date +%s); while [ "$(load1 | awk '{print ($1<2)?0:1}')" = 1 ] && [ $(( $(date +%s) - t0 )) -lt 300 ]; do sleep 5; done; echo $(( $(date +%s) - t0 )); }
df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df.txt"
ext=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
sup=(--tsconfig-override "$repo/apps/api-gateway/tsconfig.json" --minify-syntax --minify-whitespace "${ext[@]}")
rt=(--compile --target=bun-linux-arm64 --no-compile-autoload-dotenv --no-compile-autoload-bunfig --format=esm --minify-syntax --minify-whitespace)
sp="$here/../r2-nest-supervisor-only"
for v in base ctl; do
  bash "$here/../r1-js-services/build.sh" "$scratch/$v" > /dev/null
  if [ $v = base ]; then s="$sp/supervisor.ts"; r="$sp/runtime-v3.ts"; else s="$here/supervisor.ts"; r="$here/runtime-ctl.ts"; fi
  (cd "$build" && bun build --target=bun --format=esm "$s" --outfile "$scratch/$v/services/supervisor.js" "${sup[@]}")
  rm "$scratch/$v/runtime"
  (cd "$build" && bun build "${rt[@]}" "$r" --outfile "$scratch/$v/runtime")
done
cp "$here/measure.sh" "$scratch/measure.sh"
ls -l "$scratch"/*/runtime "$scratch"/*/services | tee "$results/sizes.txt"
: > "$results/index.txt"
n=0
for c in $(seq 1 "$cycles"); do
  for spec in "base unthrottled" "ctl unthrottled" "ctl onethread"; do
    set -- $spec; v=$1; prof=$2; n=$((n+1))
    if [ "$prof" = unthrottled ]; then flags=(--memory=512m --cpus=2); else flags=(--memory=512m --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000); fi
    id="run$(printf %02d $n)-c$c-$v-$prof"
    w=$(gate); b=$(load1)
    docker run --rm --platform linux/arm64 "${flags[@]}" -v "$scratch:/w" "$image" bash /w/measure.sh "$v" "$c" > "$results/$id.txt" 2>&1 || echo "docker exit $?" >> "$results/$id.txt"
    a=$(load1)
    echo "$id waited_s=$w load1_before=$b load1_after=$a lines=$(wc -l < "$results/$id.txt") result_lines=$(grep -c '^RESULT ' "$results/$id.txt" || true)" | tee -a "$results/index.txt"
    if [ $n = 1 ] && ! grep -q '^RESULT ' "$results/$id.txt"; then echo "first container printed no numbers"; cat "$results/$id.txt"; exit 1; fi
  done
done
df -h / | tail -1 | sed 's/^/df after: /' | tee -a "$results/df.txt"
