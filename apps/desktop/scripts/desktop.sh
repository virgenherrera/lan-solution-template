#!/usr/bin/env bash
# Desktop shell helper (run through `nx run desktop:*`).
# sidecar: copy dist/api-gateway to src-tauri/binaries/api-gateway-<host triple> (Tauri externalBin naming).
# check:   cargo check. build: cargo build. Cargo target dir is outside the repo: $TMPDIR/lan-desktop-target.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
app="$here/../src-tauri"
export CARGO_TARGET_DIR="${TMPDIR:-/tmp}/lan-desktop-target"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR%/}"

case "${1:-}" in
  sidecar)
    triple="$(rustc -vV | sed -n 's/^host: //p')"
    src="$repo/dist/api-gateway"
    [ -f "$src" ] || { echo "missing $src: run nx run api-gateway:build first" >&2; exit 1; }
    mkdir -p "$app/binaries"
    cp "$src" "$app/binaries/api-gateway-$triple"
    echo "sidecar: src-tauri/binaries/api-gateway-$triple $(du -h "$app/binaries/api-gateway-$triple" | cut -f1)"
    ;;
  check)
    cargo check --locked --manifest-path "$app/Cargo.toml"
    ;;
  build)
    cargo build --locked --manifest-path "$app/Cargo.toml"
    echo "target dir: $CARGO_TARGET_DIR $(du -sh "$CARGO_TARGET_DIR" | cut -f1)"
    bin="$CARGO_TARGET_DIR/debug/lan-desktop"
    real="$(cd "$(dirname "$bin")" && pwd -P)/$(basename "$bin")"
    echo "binary: $real $(du -h "$real" | cut -f1)"
    echo "run by hand: copy lan-desktop, api-gateway (dist/api-gateway) and config/config.json into one real directory (no symlinked path component), then run that copy of lan-desktop; it refuses symlinked paths"
    ;;
  *)
    echo "usage: desktop.sh sidecar|check|build" >&2
    exit 2
    ;;
esac
df -h "$repo" | tail -1
