#!/usr/bin/env bash
set -euo pipefail

target="${1:?usage: run.sh <darwin-arm64|linux-arm64|linux-x64> [--n N --d D --k K]}"
shift
if [ $# -eq 0 ]; then set -- --n 1000 --d 384 --k 10; fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pins="$here/pins/natives.json"

case "$target" in
  darwin-arm64) bun_target=bun-darwin-arm64; ext=dylib ;;
  linux-arm64) bun_target=bun-linux-arm64; ext=so; docker_arch=arm64 ;;
  linux-x64) bun_target=bun-linux-x64; ext=so; docker_arch=amd64 ;;
  *) echo "unknown target: $target" >&2; exit 2 ;;
esac

scratch="$(mktemp -d "${TMPDIR:-/tmp}/p7-vectors.XXXXXX")"
images=""
cleanup() {
  for image in $images; do
    docker rmi -f "$image" >/dev/null 2>&1 || echo "warn: could not remove image $image" >&2
  done
  rm -rf "$scratch"
}
trap cleanup EXIT

build="$scratch/build"
mkdir -p "$build/src" "$build/pins" "$build/native" "$build/out"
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
import { runHarness } from './src/harness.ts';

process.exit(
  await runHarness({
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
import { runHarness } from './src/harness.ts';

process.exit(
  await runHarness({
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
import { runHarness } from './src/harness.ts';

process.exit(await runHarness({ expected }));
EOF

(cd "$build" && bun build --compile --target="$bun_target" ./entry-with-extension.ts --outfile "$build/out/p7-vectors")
(cd "$build" && bun build --compile --target="$bun_target" ./entry-ts-only.ts --outfile "$build/out/p7-vectors-ts-only")

echo "| binary | bytes | sha256 |"
echo "|---|---|---|"
for name in p7-vectors p7-vectors-ts-only; do
  bin="$build/out/$name"
  echo "| $name | $(wc -c < "$bin" | tr -d ' ') | $(shasum -a 256 "$bin" | cut -d ' ' -f1) |"
done
echo

run_host() {
  local name="$1" bin="$2" rundir="$scratch/run-$1"
  shift 2
  mkdir "$rundir"
  echo "## $name on $target (host, env -i)"
  echo "empty run dir before: [$(ls -A "$rundir")]"
  set +e
  (cd "$rundir" && env -i "$bin" "$@")
  rc=$?
  set -e
  echo "empty run dir after: [$(ls -A "$rundir")]"
  echo "exit=$rc"
  return "$rc"
}

run_container() {
  local name="$1" bin="$2" ctx="$scratch/ctx-$1" image="p7-vectors-$1-$docker_arch:$$"
  shift 2
  mkdir "$ctx"
  cp "$bin" "$ctx/p7-vectors"
  echo "## $name on $target (docker linux/$docker_arch, env -i)"
  docker build --quiet --platform "linux/$docker_arch" -f "$here/docker/Dockerfile" -t "$image" "$ctx" >/dev/null
  images="$images $image"
  echo "image=$image id=$(docker image inspect "$image" --format '{{.Id}}')"
  echo "empty run dir before: [$(docker run --rm --platform "linux/$docker_arch" --entrypoint /usr/bin/env "$image" -i /bin/ls -A)]"
  set +e
  docker run --rm --platform "linux/$docker_arch" --entrypoint /usr/bin/env "$image" -i /usr/local/bin/p7-vectors "$@"
  rc=$?
  set -e
  echo "empty run dir after: [$(docker run --rm --platform "linux/$docker_arch" --entrypoint /usr/bin/env "$image" -i /bin/ls -A)]"
  echo "exit=$rc"
  docker rmi -f "$image" >/dev/null
  images=""
  return "$rc"
}

runner=run_host
if [ "$target" != darwin-arm64 ]; then runner=run_container; fi

rc_with=0
rc_ts=0
$runner with-extension "$build/out/p7-vectors" "$@" || rc_with=$?
$runner ts-only "$build/out/p7-vectors-ts-only" "$@" || rc_ts=$?

echo
echo "| target | variant | exit |"
echo "|---|---|---|"
echo "| $target | with-extension | $rc_with |"
echo "| $target | ts-only | $rc_ts |"

if [ "$rc_with" -ne 0 ] || [ "$rc_ts" -ne 0 ]; then exit 1; fi
