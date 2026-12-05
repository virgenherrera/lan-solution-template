#!/usr/bin/env bash
set -euo pipefail

target="${1:?usage: run.sh <darwin-arm64|linux-arm64|linux-x64> [--n N --d D --k K]}"
shift
if [ $# -eq 0 ]; then set -- --n 1000 --d 384 --k 10; fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$target" in
  darwin-arm64) ext=dylib; docker_arch= ;;
  linux-arm64) ext=so; docker_arch=arm64 ;;
  linux-x64) ext=so; docker_arch=amd64 ;;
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

out="$scratch/out"
bash "$here/build.sh" "$target" "$out"

echo "| binary | bytes | sha256 |"
echo "|---|---|---|"
for name in p7-vectors p7-vectors-ts-only; do
  bin="$out/$name"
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
$runner with-extension "$out/p7-vectors" "$@" || rc_with=$?
$runner ts-only "$out/p7-vectors-ts-only" "$@" || rc_ts=$?

echo
echo "| target | variant | exit |"
echo "|---|---|---|"
echo "| $target | with-extension | $rc_with |"
echo "| $target | ts-only | $rc_ts |"

if [ "$rc_with" -ne 0 ] || [ "$rc_ts" -ne 0 ]; then exit 1; fi
