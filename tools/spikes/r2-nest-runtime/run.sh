#!/usr/bin/env bash
# Usage: run.sh. Builds, runs 3 runs per variant in linux/arm64 containers, removes scratch and the image if this run pulled it.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-nest-runtime.XXXXXX")"
pulled=0
docker image inspect "$image" >/dev/null 2>&1 || pulled=1
cleanup() {
  rm -rf "$scratch" || echo "warn: scratch left at $scratch" >&2
  if [ "$pulled" = 1 ]; then docker rmi "$image" >/dev/null 2>&1 || echo "warn: could not remove $image" >&2; fi
}
trap cleanup EXIT

df -h / | tail -1
bash "$here/build.sh" "$scratch"
cp "$here/measure.sh" "$scratch/measure.sh"
ls -l "$scratch"/v*/runtime "$scratch"/v0/services
du -sh "$scratch"
for v in v0 v1; do
  for run in 1 2 3; do
    docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v "$scratch:/w" "$image" bash /w/measure.sh "$v" "$run"
  done
done
