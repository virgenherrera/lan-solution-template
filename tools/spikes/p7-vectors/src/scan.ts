import type { Database } from 'bun:sqlite';

export type Ranked = { id: string; score: number };

export function quantize(v: Float32Array): Int8Array {
  let max = 0;
  for (let i = 0; i < v.length; i++) max = Math.max(max, Math.abs(v[i]!));
  const scale = max === 0 ? 0 : 127 / max;
  const out = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = Math.round(v[i]! * scale);
  return out;
}

export function queryNorm(query: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < query.length; i++) sum += query[i]! * query[i]!;
  return Math.sqrt(sum);
}

export function rank(
  top: Ranked[],
  k: number,
  id: string,
  score: number,
): void {
  if (top.length === k && score <= top[k - 1]!.score) return;
  let i = top.length < k ? top.length : k - 1;
  while (i > 0 && top[i - 1]!.score < score) {
    top[i] = top[i - 1]!;
    i--;
  }
  top[i] = { id, score };
}

function cosine(
  v: ArrayLike<number>,
  off: number,
  query: Float32Array,
  qNorm: number,
): number {
  let dot = 0;
  let sum = 0;
  for (let i = 0; i < query.length; i++) {
    const x = v[off + i]!;
    dot += x * query[i]!;
    sum += x * x;
  }
  const denom = Math.sqrt(sum) * qNorm;
  return denom === 0 ? 0 : dot / denom;
}

export function scanMem(
  mat: Float32Array | Int8Array,
  ids: string[],
  query: Float32Array,
  k: number,
): string[] {
  const d = query.length;
  const qNorm = queryNorm(query);
  const top: Ranked[] = [];
  for (let r = 0; r < ids.length; r++)
    rank(top, k, ids[r]!, cosine(mat, r * d, query, qNorm));
  return top.map((h) => h.id);
}

export function scanSqliteI8(
  db: Database,
  query: Float32Array,
  k: number,
): string[] {
  const d = query.length;
  const qNorm = queryNorm(query);
  const top: Ranked[] = [];
  const rows = db
    .query('SELECT id, embedding_i8 FROM documents ORDER BY id')
    .iterate() as Iterable<{ id: string; embedding_i8: Uint8Array }>;
  for (const row of rows) {
    const x = new Int8Array(row.embedding_i8.slice().buffer);
    if (x.length !== d)
      throw new Error(`document ${row.id} has ${x.length} dimensions`);
    rank(top, k, row.id, cosine(x, 0, query, qNorm));
  }
  return top.map((h) => h.id);
}
