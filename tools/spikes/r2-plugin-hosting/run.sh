#!/usr/bin/env bash
# Usage: run.sh <outdir for result files>. Builds, runs the four modes in four linux/arm64 containers, removes scratch.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
results="${1:?usage: run.sh <results dir>}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-plugin-hosting.XXXXXX")"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
cleanup() {
  rm -rf "$scratch"
  if [ "$had_image" = 0 ]; then docker rmi "$image" > /dev/null 2>&1 || echo "warn: could not remove $image" >&2; fi
}
trap cleanup EXIT

df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df.txt"
bash "$here/build.sh" "$scratch/base"
cp "$here/measure.sh" "$scratch/base/measure.sh"
for mode in a b c d; do cp -al "$scratch/base" "$scratch/$mode"; done

# SEQ=1 runs one container at a time (PSS is shared-page aware: concurrent containers that map the same
# runtime file lower each other's PSS, so the memory phase must be sequential). PHASE=mem|fault|all.
for mode in ${MODES:-a b c d}; do
  docker run --rm --name "r2-plugin-hosting-$mode" --platform linux/arm64 --memory=512m --cpus=2 \
    -e "PHASE=${PHASE:-all}" -v "$scratch/$mode:/w" "$image" bash /w/measure.sh "$mode" > "$results/stdout-$mode.txt" 2>&1 &
  if [ "${SEQ:-0}" = 1 ]; then wait; fi
done
wait
for mode in ${MODES:-a b c d}; do
  cp "$scratch/$mode/results.tsv" "$results/results-$mode.tsv"
  mkdir -p "$results/logs-$mode"
  cp "$scratch/$mode/logs/"* "$results/logs-$mode/"
done
du -sk "$scratch" | sed 's/^/scratch kB: /' | tee -a "$results/df.txt"
