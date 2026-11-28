#!/usr/bin/env bash
# Throwaway. Usage: run-g1-4.sh <scratch-dir> <vector.dylib> <libsqlite3.dylib>
# Stages sources + native libs in <scratch-dir>/build, compiles, runs the binary from an empty dir with a minimal environment.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
scratch="$1"; vector="$2"; sqlite="$3"
build="$scratch/build"; empty="$scratch/empty-run"; fakehome="$scratch/empty-home"
mkdir -p "$build/native" "$empty" "$fakehome"
cp "$here/g1-4-main.ts" "$here/vector-check.ts" "$build/"
cp "$vector" "$build/native/vector.dylib"
cp "$sqlite" "$build/native/libsqlite3.dylib"
(cd "$build" && bun build --compile --target=bun-darwin-arm64 ./g1-4-main.ts --outfile "$scratch/out/g1-4")
ls -l "$scratch/out/g1-4"
echo "--- contents of empty run dir before: [$(ls -A "$empty")]"
echo "--- run (extract to temp dir)"
(cd "$empty" && env -i HOME="$fakehome" PATH=/usr/bin:/bin "$scratch/out/g1-4") ; echo "exit=$?"
echo "--- contents of empty run dir after: [$(ls -A "$empty")]"
echo "--- run --direct (no extraction, informational)"
set +e
(cd "$empty" && env -i HOME="$fakehome" PATH=/usr/bin:/bin "$scratch/out/g1-4" --direct 2>&1 | tail -12) ; echo "exit=${PIPESTATUS[0]}"
