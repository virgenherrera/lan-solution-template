#!/usr/bin/env bash
# Sourced helpers shared by sweep.sh, calibrate.sh and io.sh.
DP_DIGEST="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
DP_IMAGE="r2-device-profile:tools"

# dp_build_image: derived image = the digest image + sysbench + fio installed with apt-get (apt-get update first: the image has no package index).
dp_build_image() {
  local d
  d="$(mktemp -d "${TMPDIR:-/tmp}/r2-dp-img.XXXXXX")"
  printf 'FROM %s\nRUN apt-get update -qq && apt-get install -y -qq --no-install-recommends sysbench fio >/dev/null\n' "$DP_DIGEST" >"$d/Dockerfile"
  docker build -q --platform linux/arm64 -t "$DP_IMAGE" "$d" >/dev/null
  rm "$d/Dockerfile"; rmdir "$d"
}

# dp_events <threads> <seconds> <docker run flags...>: prints events/s of sysbench cpu inside a fresh container.
dp_events() {
  local t="$1" s="$2"; shift 2
  docker run --rm "$@" "$DP_IMAGE" sysbench cpu --cpu-max-prime=10000 --threads="$t" --time="$s" run |
    awk '/events per second/ {print $4}'
}

dp_median() { printf '%s\n' "$@" | sort -n | sed -n '2p'; }
