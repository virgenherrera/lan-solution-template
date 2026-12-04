#!/usr/bin/env bash
# Usage: report.sh <raw.txt> "<variants>". Per variant: per-run per-role PSS/RSS, total PSS per run, median.
set -euo pipefail
raw="$1"; variants="$2"
median() { sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}'; }
for v in $variants; do
  echo "--- $v"
  grep "^H $v " "$raw" || true
  for role in supervisor gateway extension-host; do
    pss=$(awk -v v="$v" -v r="$role" '$1=="R"&&$2==v&&$4==r{print $5}' "$raw" | paste -sd, -)
    rss=$(awk -v v="$v" -v r="$role" '$1=="R"&&$2==v&&$4==r{print $6}' "$raw" | paste -sd, -)
    mp=$(awk -v v="$v" -v r="$role" '$1=="R"&&$2==v&&$4==r{print $5}' "$raw" | median)
    mr=$(awk -v v="$v" -v r="$role" '$1=="R"&&$2==v&&$4==r{print $6}' "$raw" | median)
    echo "$role PSS [$pss] median ${mp:-n/a} | RSS [$rss] median ${mr:-n/a}"
  done
  tp=$(awk -v v="$v" '$1=="R"&&$2==v{p[$3]+=$5} END{for(k in p)print p[k]}' "$raw" | sort -n | paste -sd, -)
  tr=$(awk -v v="$v" '$1=="R"&&$2==v{p[$3]+=$6} END{for(k in p)print p[k]}' "$raw" | sort -n | paste -sd, -)
  echo "total PSS [$tp] median $(echo "$tp" | tr ',' '\n' | median) | total RSS [$tr] median $(echo "$tr" | tr ',' '\n' | median)"
  grep "^X $v " "$raw" || true
done
echo "=== gateway PSS split (kB): Pss_Anon / Pss_File, medians"
for v in $variants; do
  a=$(awk -v v="$v" '$1=="R"&&$2==v&&$4=="gateway"{print $7}' "$raw" | median)
  f=$(awk -v v="$v" '$1=="R"&&$2==v&&$4=="gateway"{print $8}' "$raw" | median)
  echo "$v anon ${a:-n/a} file ${f:-n/a}"
done
