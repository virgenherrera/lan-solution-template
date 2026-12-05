#!/usr/bin/env bash
# Usage: run.sh. Builds, runs the measurement in a linux/arm64 container, removes scratch and the image.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-microservice.XXXXXX")"
trap 'rm -rf "$scratch"; docker rmi -f "$image" >/dev/null 2>&1 || echo "warn: could not remove $image" >&2' EXIT

bash "$here/build.sh" "$scratch"
cp "$here/measure.sh" "$scratch/measure.sh"
ls -l "$scratch"/*/services
du -sh "$scratch"
docker run --rm --platform linux/arm64 --memory=512m --cpus=2 -v "$scratch:/w" "$image" bash /w/measure.sh
