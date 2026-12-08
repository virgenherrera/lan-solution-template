#!/usr/bin/env bash
# Rust security echo for the desktop project (run through `nx run desktop:securityCheck`).
# 1. exact pins: every direct dependency version requirement in src-tauri/Cargo.toml starts with "=".
# 2. advisories: cargo deny with src-tauri/deny.toml, --locked (Cargo.lock decides the graph). Needs network for the advisory database.
# 3. prints the cargo-deny version.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
app="$here/../src-tauri"
manifest="$app/Cargo.toml"
export CARGO_TARGET_DIR="${TMPDIR:-/tmp}/lan-desktop-target"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR%/}"

# Direct dependency tables: [dependencies], [build-dependencies], [dev-dependencies] and their [target.<cfg>.*] forms.
# A requirement is the string form (name = "1") or the version key of an inline table (name = { version = "1" }).
# Path and git dependencies without a version key are not registry requirements and are skipped.
bad="$(awk '
  /^[[:space:]]*\[/ {
    insec = ($0 ~ /^[[:space:]]*\[(build-|dev-)?dependencies\][[:space:]]*$/ || $0 ~ /^[[:space:]]*\[target\..+\.(build-|dev-)?dependencies\][[:space:]]*$/)
    next
  }
  insec && /^[[:space:]]*[A-Za-z0-9_.-]+[[:space:]]*=/ {
    line = $0
    sub(/[[:space:]]*#.*$/, "", line)
    val = line
    sub(/^[^=]*=[[:space:]]*/, "", val)
    if (val ~ /^"/) {
      req = val
    } else if (match(val, /version[[:space:]]*=[[:space:]]*"[^"]*"/)) {
      req = substr(val, RSTART, RLENGTH)
    } else {
      next
    }
    match(req, /"[^"]*"/)
    req = substr(req, RSTART + 1, RLENGTH - 2)
    n++
    if (req !~ /^=/) {
      print FILENAME ":" FNR ": " $0
    }
  }
  END {
    printf "exact pins: %d direct version requirements checked\n", n > "/dev/stderr"
    if (n == 0) {
      print "exact pins: no direct dependency found in " FILENAME > "/dev/stderr"
      exit 1
    }
  }
' "$manifest")"

if [ -n "$bad" ]; then
  echo "$bad"
  echo "security: direct dependency requirements must start with '=' (exact pin)" >&2
  exit 1
fi

EXPECTED_DENY="0.19.4"
actual="$(cargo deny --version | awk "{print \$2}")"
echo "cargo-deny $actual"
if [ "$actual" != "$EXPECTED_DENY" ]; then
  echo "security: cargo-deny $EXPECTED_DENY is required (found $actual); install it with: cargo install --locked cargo-deny --version $EXPECTED_DENY" >&2
  exit 1
fi
cargo deny --locked --manifest-path "$manifest" check --config "$app/deny.toml" advisories
