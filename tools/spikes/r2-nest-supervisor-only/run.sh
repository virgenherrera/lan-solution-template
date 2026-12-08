#!/usr/bin/env bash
# Usage: run.sh <results dir>. Builds, then runs v0 v1 v2 x 3 runs, STRICTLY one container at a time (docker run in the foreground).
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
results="${1:?usage: run.sh <results dir>}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-sup.XXXXXX")"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
cleanup() {
  rm -rf "$scratch" || echo "warn: scratch left at $scratch" >&2
  if [ "$had_image" = 0 ]; then docker rmi "$image" > /dev/null 2>&1 || echo "warn: could not remove $image" >&2; fi
}
trap cleanup EXIT

df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df.txt"
bash "$here/build.sh" "$scratch"
cp "$here/measure.sh" "$scratch/measure.sh"
ls -l "$scratch"/v*/runtime "$scratch"/v0/services | tee "$results/sizes.txt"
du -sh "$scratch" | tee -a "$results/df.txt"
for v in v0 v1 v2; do
  for run in 1 2 3; do
    docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v "$scratch:/w" "$image" bash /w/measure.sh "$v" "$run" > "$results/stdout-$v-$run.txt" 2>&1
    grep -E '^(RESULT|KILL|EXIT) ' "$results/stdout-$v-$run.txt" || { echo "NO RESULT LINES in stdout-$v-$run.txt" >&2; cat "$results/stdout-$v-$run.txt" >&2; }
  done
done
df -h / | tail -1 | sed 's/^/df after: /' | tee -a "$results/df.txt"
