#!/usr/bin/env bash
# Usage: report.sh <results dir>. Prints PSS tables (all runs, median, growth per plugin) from results-<mode>.tsv.
set -euo pipefail
dir="${1:?usage: report.sh <results dir>}"
for mode in a b c d; do
  f="$dir/results-$mode.tsv"
  [ -f "$f" ] || continue
  echo "### mode $mode"
  echo "| K | total PSS kB run1 / run2 / run3 | median total | median gateway | median host | median children (sum) | growth per plugin vs K=0 (kB) | marginal per plugin vs previous K (kB) |"
  echo "|---|---|---|---|---|---|---|---|"
  awk -F'\t' -v mode="$mode" '
    function med(a, n,   i, j, t, b) { for (i = 1; i <= n; i++) b[i] = a[i]; for (i = 1; i <= n; i++) for (j = i + 1; j <= n; j++) if (b[j] < b[i]) { t = b[i]; b[i] = b[j]; b[j] = t } return b[int((n + 1) / 2)] }
    $1 == "MEM" { k = $4; n[k]++; tot[k, n[k]] = $5; gw[k, n[k]] = $6; ho[k, n[k]] = $7; ch[k, n[k]] = $8 }
    END {
      split("0 1 5 20", ks, " ")
      for (x = 1; x <= 4; x++) {
        k = ks[x]; m = n[k]
        for (i = 1; i <= m; i++) { a[i] = tot[k, i]; g[i] = gw[k, i]; h[i] = ho[k, i]; c[i] = ch[k, i] }
        mt[k] = med(a, m)
        runs = a[1]; for (i = 2; i <= m; i++) runs = runs " / " tot[k, i]
        growth = (k == 0) ? "-" : sprintf("%.0f", (mt[k] - mt[0]) / k)
        marg = (k == 0) ? "-" : sprintf("%.0f", (mt[k] - mt[prev]) / (k - prev)); prev = k
        printf "| %s | %s | %d | %d | %d | %d | %s | %s |\n", k, runs, mt[k], med(g, m), med(h, m), med(c, m), growth, marg
      }
    }' "$f"
  echo
done
