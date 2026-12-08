#!/usr/bin/env bash
# Usage: run.sh. Builds all variants, measures them in a linux/arm64 container (3 runs each), prints tables, removes scratch and image.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
variants="${VARIANTS:-V0 V1 V2 V3 V4 V1c}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-bytecode.XXXXXX")"
trap 'rm -rf "$scratch"; docker rmi -f "$image" >/dev/null 2>&1 || echo "warn: could not remove $image" >&2' EXIT

echo "df before:"; df -h / | tail -1
bash "$here/build.sh" "$scratch"
cp "$here/measure.sh" "$scratch/measure.sh"
echo "sizes (bytes):"
for v in $variants; do
  for f in "$scratch/$v/runtime" "$scratch/$v/services/"*; do echo "S $v $(basename "$f") $(stat -f%z "$f")"; done
done
docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v "$scratch:/w" "$image" bash /w/measure.sh "$variants" 3 | tee "$scratch/raw.txt"
echo "=== tables"
bash "$here/report.sh" "$scratch/raw.txt" "$variants"
echo "df after:"; df -h / | tail -1
