#!/usr/bin/env bash
# G4.3 driver. Usage: run-g43.sh <scratchDir>   (scratch must be a mktemp -d outside the repo)
# Starts a throwaway pgvector container on a random free port in 42000-42099, runs pg-check with
# `bun run` and as a compiled binary, then removes the container and its anonymous volume.
set -u
SCR=$1
S=$(cd "$(dirname "$0")" && pwd)
IMAGE=pgvector/pgvector:pg17
NAME=lan-spike-g4-pg
mkdir -p "$SCR/empty" "$SCR/bin"
PORT=""
for _ in $(seq 1 50); do
  candidate=$((42000 + RANDOM % 100))
  if ! lsof -nP -iTCP:"$candidate" -sTCP:LISTEN >/dev/null; then PORT=$candidate; break; fi
done
[ -n "$PORT" ] || { echo "no free port"; exit 1; }
SECRET=$(openssl rand -hex 16)
cleanup() { docker rm -f -v "$NAME" >/dev/null 2>&1; echo "container_removed_exit=$?"; }
trap cleanup EXIT
echo "## container port=$PORT"
docker run -d --name "$NAME" --label lan-spike-g4 -e POSTGRES_PASSWORD="$SECRET" -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null || exit 1
docker inspect "$NAME" --format 'image={{.Config.Image}} id={{.Image}} labels={{json .Config.Labels}}'
for _ in $(seq 1 120); do
  # Second "ready" line = the real server after the init restart.
  [ "$(docker logs "$NAME" 2>&1 | grep -c 'database system is ready to accept connections')" -ge 2 ] && break
  sleep 0.5
done
docker exec "$NAME" pg_isready -U postgres
echo "## build"
( cd "$SCR/empty" && bun build --compile "$S/src/pg-check.ts" --outfile "$SCR/bin/pg-check" 2>&1 | tail -3 )
ls -l "$SCR/bin/pg-check" | awk '{print "size_bytes=" $5}'
echo "## bun run"
( cd "$S" && printf '%s' "$SECRET" | bun run src/pg-check.ts "$PORT" ); echo "bun_run_exit=$?"
echo "## compiled binary (cwd = empty temp dir, env -i)"
( cd "$SCR/empty" && printf '%s' "$SECRET" | env -i "$SCR/bin/pg-check" "$PORT" ); echo "binary_exit=$?"
echo "## wrong password is rejected (binary)"
( cd "$SCR/empty" && printf 'wrong' | env -i "$SCR/bin/pg-check" "$PORT" 2>&1 | grep -E 'error:|code:|28P01' | head -3 ); 
