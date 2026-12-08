#!/usr/bin/env bash
# usage: build-app.sh <default|local|arbitrary> <outDir>
# Builds the probe bundle (tauri CLI via pnpm dlx, debug profile like apps/desktop) with the Info.plist of the variant,
# copies k1-probe.app to <outDir>/<variant>/. Cargo target dir is fixed: ${TMPDIR:-/tmp}/lan-k1-target (reused by every variant).
set -euo pipefail
variant="${1:?variant}"
out="${2:?outDir}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tauri="src-tauri"
export CARGO_TARGET_DIR="${TMPDIR:-/tmp}/lan-k1-target"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR%/}"
plist="$here/app/$tauri/Info.plist"
ats() {
  cat > "$plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSAppTransportSecurity</key>
	<dict>
		<key>$1</key>
		<true/>
	</dict>
</dict>
</plist>
P
}
case "$variant" in
  default) : > /dev/null ;;
  local) ats NSAllowsLocalNetworking ;;
  arbitrary) ats NSAllowsArbitraryLoads ;;
  *) echo "unknown variant $variant" >&2; exit 2 ;;
esac
trap 'rm -f "$plist"' EXIT
rm -f "$plist.keep" 2>/dev/null || true
[ "$variant" = default ] && rm -f "$plist"
(cd "$here/app" && pnpm dlx @tauri-apps/cli@2.12.6 build --debug --bundles app)
mkdir -p "$out/$variant"
cp -R "$CARGO_TARGET_DIR/debug/bundle/macos/k1-probe.app" "$out/$variant/"
echo "built $variant: $out/$variant/k1-probe.app"
