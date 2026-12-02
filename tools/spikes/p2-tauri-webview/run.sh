#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo="$(cd "$here/../../.." && pwd -P)"
app="$repo/apps/desktop"
gateway="$repo/dist/api-gateway"
tauri_conf="$app/src-tauri/tauri.conf.json"
guarded=(
  apps/desktop/src-tauri/tauri.conf.json
  apps/desktop/src-tauri/capabilities/default.json
  apps/desktop/src-tauri/src/lib.rs
  apps/desktop/src-tauri/src/sidecar.rs
)
wait_s="${P2_WAIT_S:-90}"

fail() { echo "p2: $*" >&2; exit 5; }

sha_of() {
  (cd "$repo" && node -e 'const c=require("crypto"),f=require("fs");for(const p of process.argv.slice(1))console.log(c.createHash("sha256").update(f.readFileSync(p)).digest("hex")+"  "+p)' "$@")
}

command -v bun >/dev/null || fail "bun missing"
command -v node >/dev/null || fail "node missing"
command -v cargo >/dev/null || fail "cargo missing"
[ -x "$gateway" ] || fail "missing $gateway: the real gateway binary (nx run api-gateway:build) is needed for --generate-certs"
[ -f "$app/src-tauri/binaries/api-gateway-aarch64-apple-darwin" ] || fail "missing the Tauri externalBin placeholder (run desktop.sh sidecar)"
if pgrep -x lan-desktop >/dev/null 2>&1; then
  echo "p2: a lan-desktop process is already running (single-instance guard); quit it from the tray and rerun" >&2
  exit 3
fi

echo "== df before"
df -h "$repo" | tail -1

if [ -n "${P2_WORK:-}" ]; then
  work="$(cd "$P2_WORK" && pwd -P)"
else
  work="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/p2-tauri-webview.XXXXXX")" && pwd -P)"
fi
stage="$work/stage"
mkdir -p "$stage"
echo "== work dir: $work"

echo "== product sha256 before"
sha_before="$(sha_of "${guarded[@]}")"
echo "$sha_before"

if [ ! -x "$stage/lan-desktop" ]; then
  echo "== build host (desktop.sh build, target under the work dir)"
  mkdir -p "$work/tmp"
  TMPDIR="$work/tmp" bash "$app/scripts/desktop.sh" build
  cp "$work/tmp/lan-desktop-target/debug/lan-desktop" "$stage/lan-desktop"
  rm -rf "$work/tmp"
fi
echo "host sha256: $(sha_of "$stage/lan-desktop" | cut -d' ' -f1)"

config_json='{"net":{"bind":"127.0.0.1","httpPort":3000,"httpsPort":3443},"tls":{"extraNames":[]},"db":{"engine":"sqlite","file":"app.sqlite"},"supervisor":{"readyTimeoutMs":30000,"restartBackoffBaseMs":1000,"restartWindowMs":300000,"maxRestarts":5,"stableResetMs":60000,"stopGraceMs":10000,"certCheckIntervalMs":86400000}}'

if [ ! -f "$stage/certs/leaf.crt" ]; then
  echo "== certs from the real gateway (--generate-certs, env -i)"
  mkdir -p "$stage/gw/config"
  cp "$gateway" "$stage/gw/api-gateway"
  printf '%s\n' "$config_json" > "$stage/gw/config/config.json"
  env -i "$stage/gw/api-gateway" --generate-certs > "$stage/gw/generate.json"
  cat "$stage/gw/generate.json"
  cp -R "$stage/gw/certs" "$stage/certs"
  cp "$stage/gw/generate.json" "$work/generate-certs.json"
  rm -rf "$stage/gw"
fi
node -e 'const {X509Certificate}=require("crypto"),f=require("fs");const c=new X509Certificate(f.readFileSync(process.argv[1]));console.log("leaf SAN: "+c.subjectAltName);console.log("leaf sha256: "+c.fingerprint256)' "$stage/certs/leaf.crt"

echo "== stand-in compile (sidecar name the host expects)"
mkdir -p "$stage/config"
printf '%s\n' "$config_json" > "$stage/config/config.json"
rm -rf "$stage/site"
cp -R "$here/site" "$stage/site"
bun build --compile "$here/stand-in.ts" --outfile "$stage/api-gateway"
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));fs.writeFileSync(process.argv[2],c.app.security.csp+"\n")' "$tauri_conf" "$stage/csp.txt"
echo "csp.txt sha256: $(sha_of "$stage/csp.txt" | cut -d' ' -f1)"

mkdir -p "$stage/recorder"
rm -f "$stage/recorder/"*.jsonl

echo "== launch host (background; window and tray stay for the human)"
(cd "$stage" && exec ./lan-desktop) >"$work/host.stdout" 2>"$work/host.stderr" &
host_pid=$!
echo "host pid: $host_pid"

waited=0
while [ "$waited" -lt "$wait_s" ]; do
  if ! kill -0 "$host_pid" 2>/dev/null; then break; fi
  if [ -s "$stage/recorder/report.jsonl" ]; then break; fi
  sleep 1
  waited=$((waited + 1))
done

verdict_status=0
bun "$here/verdict.ts" "$stage/recorder" "$stage/csp.txt" | tee "$work/verdict.json" || verdict_status=$?

echo "== product sha256 after"
sha_after="$(sha_of "${guarded[@]}")"
echo "$sha_after"
if [ "$sha_before" != "$sha_after" ]; then
  echo "p2: a guarded product file changed during the run" >&2
  exit 4
fi

echo "== host stderr"
cat "$work/host.stderr"
echo "== df after"
df -h "$repo" | tail -1
echo "== work dir kept for the human run: $work"
echo "== see tools/spikes/p2-tauri-webview/README.md for the checklist"
exit "$verdict_status"
