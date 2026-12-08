#!/usr/bin/env bash
# Usage: calibrate.sh [seconds per run, default 20]. Builds the sysbench image, runs the calibration points 3 times each and prints the table.
# Needs a quiet machine: run nothing else while it runs.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$here/lib.sh"
# shellcheck source=profile.sh
source "$here/profile.sh"
secs="${1:-20}"
dp_build_image
echo "sysbench: $(docker run --rm --platform linux/arm64 "$DP_IMAGE" sysbench --version) (reference 1.0.20)"
echo "docker: $(docker info --format '{{.NCPU}} CPUs, {{.MemTotal}} bytes, {{.OperatingSystem}} {{.ServerVersion}}'); containers running now: $(docker ps -q | wc -l | tr -d ' ')"
nocap="$(dp_events 1 "$secs" --platform linux/arm64 --cpuset-cpus=0-3)"
nocap4="$(dp_events 4 "$secs" --platform linux/arm64 --cpuset-cpus=0-3)"
echo "unthrottled (cpuset 0-3): 1 thread $nocap events/s, 4 threads $nocap4 events/s (4 free cores if ~4x)"
# linear prediction: quota = target / unthrottled * period
lin_pi4="$(awk -v t=1478 -v n="$nocap" 'BEGIN{printf "%d", t/n*100000}')"
lin_pz="$(awk -v t=490 -v n="$nocap" 'BEGIN{printf "%d", t/n*100000}')"
LIN4=(--platform linux/arm64 --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota="$lin_pi4")
LINZ=(--platform linux/arm64 --cpuset-cpus=0-3 --cpu-period=100000 --cpu-quota="$lin_pz")
printf '\n%-26s %-8s %-8s %-30s %-8s %-8s %-6s\n' point threads target "runs (events/s)" median err% verdict
point() { # name threads target tolerance% flags...
  local name="$1" t="$2" target="$3" tol="$4"; shift 4
  local r=() i
  for i in 1 2 3; do r+=("$(dp_events "$t" "$secs" "$@")"); done
  local m; m="$(dp_median "${r[@]}")"
  awk -v n="$name" -v t="$t" -v tg="$target" -v tol="$tol" -v m="$m" -v r="${r[*]}" 'BEGIN{e=(m-tg)/tg*100; v=(e<=tol&&e>=-tol)?"PASS":"FAIL"; printf "%-26s %-8s %-8s %-30s %-8s %-8.1f %-6s\n", n, t, tg, r, m, e, v}'
}
point "pi4 profile" 1 1478 10 "${PI4_FLAGS[@]}"
point "pi4 profile" 4 5901 15 "${PI4_FLAGS[@]}"
point "pi4 4T quota" 1 1478 10 "${PI4_FLAGS_4T[@]}"
point "pi4 4T quota" 4 5901 15 "${PI4_FLAGS_4T[@]}"
point "pizero (ESTIMATED)" 1 490 10 "${PIZERO_FLAGS[@]}"
point "linear pi4 q=$lin_pi4" 1 1478 10 "${LIN4[@]}"
point "linear pizero q=$lin_pz" 1 490 10 "${LINZ[@]}"
