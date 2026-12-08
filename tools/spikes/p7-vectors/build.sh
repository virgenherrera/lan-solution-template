#!/usr/bin/env bash
set -euo pipefail

target="${1:?usage: build.sh <darwin-arm64|linux-arm64|linux-x64> <out-dir>}"
out="${2:?usage: build.sh <darwin-arm64|linux-arm64|linux-x64> <out-dir>}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pins="$here/pins/natives.json"

case "$target" in
  darwin-arm64) bun_target=bun-darwin-arm64; ext=dylib ;;
  linux-arm64) bun_target=bun-linux-arm64; ext=so ;;
  linux-x64) bun_target=bun-linux-x64; ext=so ;;
  *) echo "unknown target: $target" >&2; exit 2 ;;
esac

work="$(mktemp -d "${TMPDIR:-/tmp}/p7-build.XXXXXX")"
trap 'rm -rf "$work"' EXIT

build="$work/build"
mkdir -p "$build/src" "$build/pins" "$build/native" "$out"
cp "$here"/src/*.ts "$build/src/"
cp "$pins" "$here/pins/expected.json" "$build/pins/"

bun "$here/fetch-natives.ts" "$pins" "sqlite-vector@1.1.2" "$target" "$build/native/vector.$ext"
if [ "$target" = darwin-arm64 ]; then
  bun "$here/fetch-natives.ts" "$pins" "@effect-native/libsqlite@3.51.0" "$target" "$build/native/libsqlite3.dylib"
  cat > "$build/entry-with-extension.ts" <<EOF
import expected from './pins/expected.json' with { type: 'json' };
import natives from './pins/natives.json' with { type: 'json' };
import vector from './native/vector.dylib' with { type: 'file' };
import sqlite from './native/libsqlite3.dylib' with { type: 'file' };
import { runMain } from './src/main.ts';

process.exit(
  await runMain({
    expected,
    extension: {
      vector: { ...natives['sqlite-vector@1.1.2'].platforms['darwin-arm64'], embedded: vector },
      sqlite: { ...natives['@effect-native/libsqlite@3.51.0'].platforms['darwin-arm64'], embedded: sqlite },
    },
  }),
);
EOF
else
  cat > "$build/entry-with-extension.ts" <<EOF
import expected from './pins/expected.json' with { type: 'json' };
import natives from './pins/natives.json' with { type: 'json' };
import vector from './native/vector.$ext' with { type: 'file' };
import { runMain } from './src/main.ts';

process.exit(
  await runMain({
    expected,
    extension: {
      vector: { ...natives['sqlite-vector@1.1.2'].platforms['$target'], embedded: vector },
    },
  }),
);
EOF
fi

cat > "$build/entry-ts-only.ts" <<'EOF'
import expected from './pins/expected.json' with { type: 'json' };
import { runMain } from './src/main.ts';

process.exit(await runMain({ expected }));
EOF

(cd "$build" && bun build --compile --target="$bun_target" ./entry-with-extension.ts --outfile "$out/p7-vectors")
(cd "$build" && bun build --compile --target="$bun_target" ./entry-ts-only.ts --outfile "$out/p7-vectors-ts-only")
