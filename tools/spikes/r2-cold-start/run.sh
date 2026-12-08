#!/usr/bin/env bash
# Usage: run.sh <results dir> [runs per cell, default 5]. Builds a,b,c,d once, then for each CPU profile and each run
# starts one container per variant, strictly one at a time, interleaved (a b c d a b c d ...). Raw output in <results dir>.
# Host load gate: before each container wait (up to GATE_MAX_S, default 30) for load1 < 2; load1 before and after is recorded; > 4 is NOISY.
set -euo pipefail

image="debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
results="${1:?usage: run.sh <results dir> [runs]}"
runs="${2:-5}"
gate_max="${GATE_MAX_S:-30}"
mkdir -p "$results"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/r2-cold-start.XXXXXX")"
echo "scratch: $scratch" | tee "$results/scratch.txt"
had_image="$(docker image ls -q "$image" | wc -l | tr -d ' ')"
echo "had_image=$had_image" >> "$results/scratch.txt"

load1() { uptime | sed 's/.*load averages*: *//' | awk '{gsub(",","",$1); print $1}'; }

df -h / | tail -1 | sed 's/^/df before: /' | tee "$results/df.txt"
bash "$here/build.sh" "$scratch" > "$results/build.log" 2>&1
cp "$here/measure.sh" "$scratch/measure.sh"
for v in a b c d; do
  if [ "$v" = a ]; then main=api-gateway; else main=runtime; fi
  echo "SIZE $v $main $(stat -f%z "$scratch/$v/$main") services_bytes=$( [ -d "$scratch/$v/services" ] && du -sk "$scratch/$v/services" | awk '{print $1*1024}' || echo 0 ) total_kb=$(du -sk "$scratch/$v" | awk '{print $1}')"
done | tee "$results/sizes.txt"
du -sk "$scratch"/*/ | tee -a "$results/sizes.txt"
ls -lR "$scratch/a" "$scratch/b" "$scratch/c" "$scratch/d" | grep -v '^total' >> "$results/sizes.txt"

# name|docker run flags
profiles=("cpus2|--cpus=2" "cpus1|--cpus=1" "cpus0.5|--cpus=0.5" "pi4quota|--cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota=26000")
out="$results/runs.txt"
: > "$out"
for p in "${profiles[@]}"; do
  name="${p%%|*}"; flags="${p#*|}"
  for run in $(seq 1 "$runs"); do
    for v in a b c d; do
      waited=0
      while [ "$(echo "$(load1) >= 2" | bc)" = 1 ] && [ "$waited" -lt "$gate_max" ]; do sleep 2; waited=$((waited + 2)); done
      l_before="$(load1)"
      # shellcheck disable=SC2086
      docker run --rm --platform linux/arm64 --memory=512m $flags -v "$scratch:/w" "$image" bash /w/measure.sh "$v" "$run" > "$results/raw-$name-$v-$run.txt" 2>&1 || echo "docker exit $? for $name $v $run" >&2
      l_after="$(load1)"
      line="$(grep -m1 '^RESULT ' "$results/raw-$name-$v-$run.txt" || echo "RESULT $v run=$run NO RESULT LINE")"
      noisy=""; [ "$(echo "$l_before > 4 || $l_after > 4" | bc)" = 1 ] && noisy=NOISY
      echo "$name $line load1_before=$l_before load1_after=$l_after gate_waited_s=$waited $noisy" | tee -a "$out"
    done
  done
done
df -h / | tail -1 | sed 's/^/df after: /' | tee -a "$results/df.txt"
