#!/usr/bin/env bash
# K2 maker: generates an Angular 22.3.0 workspace (host + remote) with native federation in a fixed scratch dir outside the repo,
# copies the overlays in and builds both for production. Repo workspace and lockfile are untouched.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
scratch="${K2_SCRATCH:-${TMPDIR:-/tmp}/k2-native-federation-scratch}"
ng_version="22.3.0"
nf_version="22.3.0"
ws="$scratch/ws"

mkdir -p "$scratch"
cd "$scratch"
rm -rf "$ws"
{
  pnpm dlx "@angular/cli@$ng_version" new ws --create-application=false --skip-git --package-manager=pnpm --defaults --skip-install --ai-config=none --skip-tests
  cd ws
  for app in host k2-remote; do
    pnpm dlx "@angular/cli@$ng_version" generate application "$app" --routing=false --style=css --ssr=false --skip-tests --skip-install --defaults
  done
  # pin every range the Angular CLI wrote to the exact versions this repo catalog uses
  sed -i '' -E 's/"\^22\.3\.0"/"22.3.0"/; s/"~7\.8\.0"/"7.8.2"/; s/"\^2\.3\.0"/"2.9.1"/; s/"\^3\.8\.1"/"3.6.2"/; s/"~6\.0\.2"/"6.0.3"/' package.json
  pnpm install
  pnpm add -D --save-exact "@angular-architects/native-federation@$nf_version"
  pnpm exec ng generate @angular-architects/native-federation:init --help
  pnpm exec ng generate @angular-architects/native-federation:init host --type dynamic-host --port 4200 --defaults --interactive=false
  pnpm exec ng generate @angular-architects/native-federation:init k2-remote --type remote --port 4201 --defaults --interactive=false
}

cd "$ws"
build_id="k2-$(date +%Y%m%d%H%M%S)"
# overlays: hand-written files, small, kept in the spike folder
sed "s/__BUILD_ID__/$build_id/" "$here/overlay/remote/marker.ts.in" > projects/k2-remote/src/app/marker.ts
cp "$here/overlay/host/app.ts.in" projects/host/src/app/app.ts
cp "$here/overlay/host/app.html.in" projects/host/src/app/app.html
cp "$here/overlay/host/federation.manifest.json.in" projects/host/public/federation.manifest.json
# the only edit to a generated file: point the remote's single expose at the marker component
sed -i '' "s#projects/k2-remote/src/app/app.ts#projects/k2-remote/src/app/marker.ts#" projects/k2-remote/federation.config.mjs
grep -n "marker.ts" projects/k2-remote/federation.config.mjs

pnpm exec ng build host --configuration production
pnpm exec ng build k2-remote --configuration production
echo "$build_id" > "$scratch/build-id.txt"
ls dist/host dist/k2-remote
