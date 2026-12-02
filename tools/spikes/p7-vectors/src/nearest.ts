import type { Database } from 'bun:sqlite';
import { bytesOf } from './dataset.js';

export type Hit = { id: string; score: number };
export type Nearest = (query: Float32Array, k: number) => Hit[];

function norm(v: Float32Array): number {
  let sum = 0;
  for (const x of v) sum += x * x;
  return Math.sqrt(sum);
}

export function nearestTs(db: Database, query: Float32Array, k: number): Hit[] {
  if (!Number.isInteger(k) || k < 1)
    throw new Error('k must be a positive integer');
  const qNorm = norm(query);
  const top: Hit[] = [];
  const rows = db
    .query('SELECT id, embedding FROM documents ORDER BY id')
    .iterate() as Iterable<{ id: string; embedding: Uint8Array }>;
  for (const row of rows) {
    const f = new Float32Array(row.embedding.slice().buffer);
    if (f.length !== query.length)
      throw new Error(`document ${row.id} has ${f.length} dimensions`);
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

export function nearestVector(
  db: Database,
  query: Float32Array,
  k: number,
): Hit[] {
  if (!Number.isInteger(k) || k < 1)
    throw new Error('k must be a positive integer');
  const rows = db
    .query(
      `SELECT d.id AS id, v.distance AS distance
       FROM vector_full_scan('documents', 'embedding', ?, ?) AS v
       JOIN documents AS d ON d.rowid = v.rowid
       ORDER BY v.distance, d.id`,
    )
    .all(bytesOf(query), k) as { id: string; distance: number }[];
  return rows.map((r) => ({ id: r.id, score: -r.distance }));
}

export function nearestFor(kind: 'ts' | 'vector', db: Database): Nearest {
  return kind === 'ts'
    ? (query, k) => nearestTs(db, query, k)
    : (query, k) => nearestVector(db, query, k);
}
