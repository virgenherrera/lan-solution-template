#!/usr/bin/env bash
# Drift gate (Nx target generate:check, run by test:static). Regenerates into a scratch root, then compares every generated
# path with the repository using `git diff --no-index --exit-code`. Works before the files are committed (plain `git diff`
# cannot see untracked files). Never writes into the repository.
set -euo pipefail

tools="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$tools/../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/migrations-check.XXXXXX")"
trap 'pnpm dlx rimraf@6.1.4 "$scratch"' EXIT

bun "$tools/generate.ts" --root "$scratch"

status=0
for rel in \
  tools/migrations/sqlite/drizzle \
  tools/migrations/pg/drizzle \
  apps/api-gateway/src/db/migrations/sqlite \
  apps/api-gateway/src/db/migrations/pg \
  apps/api-gateway/src/db/migrations/expected-schema.ts; do
  git -C "$repo" diff --no-index --exit-code -- "$repo/$rel" "$scratch/$rel" || status=1
done
if [ "$status" -ne 0 ]; then
  echo "generate:check: generated files drift from the TypeScript schema; run: pnpm nx run migrations:generate" >&2
fi
exit "$status"
