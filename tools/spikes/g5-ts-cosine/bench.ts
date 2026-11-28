// G5: exact top-k cosine in plain TypeScript, no SQLite extension.
// Usage: bun bench.ts <scratch-dir>. Prints one JSON line per case.
// "mem" scans one contiguous Float32Array; "sqlite" reads every BLOB row with bun:sqlite per query and scores it.
import { Database } from 'bun:sqlite';
import { join } from 'node:path';

const scratch = process.argv[2];
if (!scratch) throw new Error('usage: bun bench.ts <scratch-dir>');
const K = 10;
const RUNS = 30;

function randomUnit(d: number): Float32Array {
  const v = new Float32Array(d);
  let norm = 0;
  for (let i = 0; i < d; i++) {
    const x = Math.random() * 2 - 1;
    v[i] = x;
    norm += x * x;
  }
  norm = Math.sqrt(norm);
  for (let i = 0; i < d; i++) v[i] = v[i]! / norm;
  return v;
}

// Vectors are unit length, so cosine similarity is the dot product.
function dot(a: Float32Array, aOff: number, q: Float32Array, d: number): number {
  let s = 0;
  for (let i = 0; i < d; i++) s += a[aOff + i]! * q[i]!;
  return s;
}

function pushTopK(top: { id: number; score: number }[], id: number, score: number): void {
  if (top.length === K && score <= top[K - 1]!.score) return;
  let i = top.length < K ? top.length : K - 1;
  while (i > 0 && top[i - 1]!.score < score) {
    top[i] = top[i - 1]!;
    i--;
  }
  top[i] = { id, score };
}

function stats(ms: number[]): { median: number; p95: number } {
  const s = [...ms].sort((a, b) => a - b);
  const at = (p: number) => Number(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]!.toFixed(2));
  return { median: at(0.5), p95: at(0.95) };
}

for (const [n, d, withSqlite] of [
  [1_000, 384, true],
  [10_000, 384, true],
  [100_000, 384, true],
  [10_000, 1536, true],
  [100_000, 1536, false],
] as const) {
  const all = new Float32Array(n * d);
  for (let r = 0; r < n; r++) all.set(randomUnit(d), r * d);
  const target = Math.floor(n / 2);
  const q = all.slice(target * d, target * d + d);

  const mem: number[] = [];
  let memTop = -1;
  for (let run = 0; run < RUNS; run++) {
    const t0 = performance.now();
    const top: { id: number; score: number }[] = [];
    for (let r = 0; r < n; r++) pushTopK(top, r, dot(all, r * d, q, d));
    mem.push(performance.now() - t0);
    memTop = top[0]!.id;
  }
  const out: Record<string, unknown> = { n, d, k: K, runs: RUNS, mem_ms: stats(mem), mem_nearest_is_self: memTop === target };

  if (withSqlite) {
    const db = new Database(join(scratch, `g5-${n}-${d}.sqlite`));
    db.run('CREATE TABLE v (id INTEGER PRIMARY KEY, e BLOB NOT NULL)');
    const ins = db.prepare('INSERT INTO v (id, e) VALUES (?, ?)');
    db.transaction(() => {
      for (let r = 0; r < n; r++) ins.run(r, new Uint8Array(all.buffer, r * d * 4, d * 4));
    })();
    const sel = db.prepare('SELECT id, e FROM v');
    const sql: number[] = [];
    let sqlTop = -1;
    for (let run = 0; run < RUNS; run++) {
      const t0 = performance.now();
      const top: { id: number; score: number }[] = [];
      for (const row of sel.iterate() as Iterable<{ id: number; e: Uint8Array }>) {
        // BLOBs are not guaranteed 4-byte aligned: copy before viewing as Float32.
        const f = new Float32Array(row.e.slice().buffer);
        pushTopK(top, row.id, dot(f, 0, q, d));
      }
      sql.push(performance.now() - t0);
      sqlTop = top[0]!.id;
    }
    out['sqlite_ms'] = stats(sql);
    out['sqlite_nearest_is_self'] = sqlTop === target;
    db.close();
  }
  console.log(JSON.stringify(out));
}
