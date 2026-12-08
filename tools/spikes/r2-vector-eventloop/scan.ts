// Faithful copy of the scan in apps/api-gateway/src/db/sqlite/sqlite.adapter.ts, `nearestNow` (lines 59-87), and of `norm`
// from apps/api-gateway/src/db/sqlite/sqlite-value.ts (lines 1-5). The loop is copied unchanged; the only edits are that the
// database and the query come in as arguments (the original reads `this.db`) and the return type is local.
import type { Database } from 'bun:sqlite';

export interface NearestHit {
  id: number;
  score: number;
}

export function norm(v: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!;
  return Math.sqrt(sum);
}

export function nearestNow(
  db: Database,
  query: Float32Array,
  k: number,
): NearestHit[] {
  if (!Number.isInteger(k) || k < 1)
    throw new Error('k must be a positive integer');
  const qNorm = norm(query);
  const top: NearestHit[] = [];
  const rows = db
    .query('SELECT id, e FROM vectors ORDER BY id')
    .iterate() as Iterable<{
    id: number;
    e: Uint8Array;
  }>;
  for (const row of rows) {
    const f = new Float32Array(row.e.slice().buffer);
    if (f.length !== query.length)
      throw new Error(`vector ${row.id} has ${f.length} dimensions`);
    let dot = 0;
    for (let i = 0; i < f.length; i++) dot += f[i]! * query[i]!;
    const denom = norm(f) * qNorm;
    const score = denom === 0 ? 0 : dot / denom;
    if (top.length === k && score <= top[k - 1]!.score) continue;
    let i = top.length < k ? top.length : k - 1;
    while (i > 0 && top[i - 1]!.score < score) {
      top[i] = top[i - 1]!;
      i--;
    }
    top[i] = { id: row.id, score };
  }
  return top;
}

/** Seeded PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random unit vector of `dims` floats, seeded. */
export function unitVector(seed: number, dims: number): Float32Array {
  const rnd = prng(seed);
  const v = new Float32Array(dims);
  for (let i = 0; i < dims; i++) v[i] = rnd() * 2 - 1;
  const n = norm(v);
  for (let i = 0; i < dims; i++) v[i] = v[i]! / n;
  return v;
}
