# Shared helpers for the G2 gate. Source it: `. lib.sh <scratch-dir>`. All output goes to the scratch dir.
SPIKE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$SPIKE/../../.." && pwd)"
T="$1"
# Nest 12 lazy-imports optional packages that are not installed; without these flags the bundle fails to resolve them.
EXT=(-e @nestjs/microservices -e "@nestjs/microservices/*" -e "@nestjs/websockets/*" -e class-validator -e class-transformer)
mkdir -p "$T/build" "$T/bin" "$T/logs"

# build <name> <entry> <asset-dir|-> [bun build flags...]; cwd is the scratch build dir, never the repo.
build() {
  local name="$1" entry="$2" asset="$3"; shift 3
  local args=(build --compile "$entry" --outfile "$T/bin/$name" "$@")
  [ "$asset" != "-" ] && args+=("--asset=$asset")
  echo "\$ bun ${args[*]}"
  local t0 t1
  t0=$(bun -e 'console.log(performance.timeOrigin+performance.now())')
  (cd "$T/build" && bun "${args[@]}" 2>&1)
  local rc=$?
  t1=$(bun -e 'console.log(performance.timeOrigin+performance.now())')
  echo "exit=$rc wall_ms=$(bun -e "console.log(Math.round($t1-$t0))") (includes ~2 bun -e startups) size_bytes=$(stat -f %z "$T/bin/$name" 2>/dev/null)"
  echo "leftovers in build cwd: $(ls -lA "$T/build" | awk 'NR>1{print $9" "$5" bytes"}' | tr '\n' ' ')"
  rm -f "$T/build"/.*.bun-build
}

# start <name> <port>: runs the binary from an empty cwd with an empty environment (no PATH, private TMPDIR/HOME).
start() {
  local name="$1" port="$2" d="$T/run-$1"
  mkdir -p "$d/cwd" "$d/tmp" "$d/home"
  (cd "$d/cwd" && exec env -i PORT="$port" TMPDIR="$d/tmp" HOME="$d/home" NO_COLOR=1 "$T/bin/$name") >"$T/logs/$name.out" 2>"$T/logs/$name.err" &
  PID=$!
  local i
  for i in $(seq 1 100); do
    curl -s -o /dev/null "http://127.0.0.1:$port/api/health" && return 0
    kill -0 "$PID" 2>/dev/null || { echo "process exited before ready"; return 1; }
    sleep 0.1
  done
  echo "not ready after 10 s"; return 1
}

stop() { kill "$PID" 2>/dev/null; wait "$PID" 2>/dev/null; echo "stopped pid=$PID"; }
