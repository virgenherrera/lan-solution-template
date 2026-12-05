#!/usr/bin/env bash
# Usage: run.sh <results dir>. Builds, then modes a b c d x 3 runs, STRICTLY one container at a time (foreground docker run),
# --memory=512m --memory-swap=512m (no swap). Containers are named, not --rm, so docker inspect can read OOMKilled; removed after.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
results="${1:?usage: run.sh <results dir>}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-plugin-oom.XXXXXX")"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
cleanup() {
  rm -rf "$scratch" || echo "warn: scratch left at $scratch" >&2
  if [ "$had_image" = 0 ]; then docker rmi "$image" > /dev/null 2>&1 || echo "warn: could not remove $image" >&2; fi
}
trap cleanup EXIT

df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df.txt"
bash "$here/build.sh" "$scratch"
cp "$here/measure.sh" "$scratch/measure.sh"
du -sh "$scratch" | tee -a "$results/df.txt"
for mode in a b c d; do
  for run in 1 2 3; do
    name="r2-plugin-oom-$mode-$run"
    docker run --name "$name" --platform linux/arm64 --memory=512m --memory-swap=512m --cpus=2 \
      -e "MODE=$mode" -v "$scratch:/w" "$image" bash /w/measure.sh "$mode" "$run" > "$results/stdout-$mode-$run.txt" 2>&1 || true
    docker inspect -f 'DOCKER mode=%s OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}' "$name" 2>&1 | sed "s/%s/$mode run=$run/" >> "$results/stdout-$mode-$run.txt"
    docker rm "$name" > /dev/null
    grep -E '^(OOM|DOCKER|CGROUP) ' "$results/stdout-$mode-$run.txt" || { echo "NO RESULT LINES in stdout-$mode-$run.txt" >&2; cat "$results/stdout-$mode-$run.txt" >&2; }
  done
done
df -h / | tail -1 | sed 's/^/df after: /' | tee -a "$results/df.txt"
