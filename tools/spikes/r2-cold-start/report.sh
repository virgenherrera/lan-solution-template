#!/usr/bin/env bash
# Usage: report.sh <runs.txt>. Prints per profile and variant: the 5 runs (health_ms), min/median/max, ratio of medians to variant a; same for ready_ms. Noisy runs (load1 > 4) are excluded.
set -euo pipefail
f="${1:?usage: report.sh <runs.txt>}"
for metric in health_ms ready_ms; do
  echo "== $metric (ms)"
  for prof in cpus2 cpus1 cpus0.5 pi4quota; do
    ma=""
    for v in a b c d; do
      vals="$(grep "^$prof RESULT $v " "$f" | grep -v NOISY | sed -n "s/.* $metric=\([0-9]*\).*/\1/p" | tr '\n' ' ')"
      sorted="$(echo "$vals" | tr ' ' '\n' | grep . | sort -n | tr '\n' ' ')"
      n="$(echo $sorted | wc -w | tr -d ' ')"
      [ "$n" = 0 ] && { echo "$prof $v: no numbers"; continue; }
      min="$(echo $sorted | cut -d' ' -f1)"; max="$(echo $sorted | awk '{print $NF}')"; med="$(echo $sorted | awk '{print $(int((NF+1)/2))}')"
      [ "$v" = a ] && ma="$med"
      echo "$prof $v: runs[$vals] n=$n min=$min median=$med max=$max ratio_to_a=$(echo "scale=2; $med / $ma" | bc)"
    done
  done
done
