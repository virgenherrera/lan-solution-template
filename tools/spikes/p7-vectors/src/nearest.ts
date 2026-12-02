import type { Database } from 'bun:sqlite';
import { bytesOf } from './dataset.js';

export type Hit = { id: string; score: number };
export type Nearest = (query: Float32Array, k: number) => Hit[];

function normIndexed(v: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!;
  return Math.sqrt(sum);
}

function normForOf(v: Float32Array): number {
  let sum = 0;
  for (const x of v) sum += x * x;
  return Math.sqrt(sum);
}

function dotAt(
  a: Float32Array,
  aOff: number,
  q: Float32Array,
  d: number,
): number {
  let s = 0;
  for (let i = 0; i < d; i++) s += a[aOff + i]! * q[i]!;
  return s;
}

function checkK(k: number): void {
  if (!Number.isInteger(k) || k < 1)
    throw new Error('k must be a positive integer');
}

function pushTopK(top: Hit[], k: number, id: string, score: number): void {
  if (top.length === k && score <= top[k - 1]!.score) return;
  let i = top.length < k ? top.length : k - 1;
  while (i > 0 && top[i - 1]!.score < score) {
    top[i] = top[i - 1]!;
    i--;
  }
  top[i] = { id, score };
}

function scanTs(
  db: Database,
  query: Float32Array,
  k: number,
  normOf: (v: Float32Array) => number,
): Hit[] {
  checkK(k);
  const qNorm = normOf(query);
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
    const denom = normOf(f) * qNorm;
    pushTopK(top, k, row.id, denom === 0 ? 0 : dot / denom);
  }
  return top;
}

export function nearestTs(db: Database, query: Float32Array, k: number): Hit[] {
  return scanTs(db, query, k, normIndexed);
}

export function nearestTsForOf(
  db: Database,
  query: Float32Array,
  k: number,
): Hit[] {
  return scanTs(db, query, k, normForOf);
}

export function nearestG5(db: Database, query: Float32Array, k: number): Hit[] {
  checkK(k);
  const top: Hit[] = [];
  const rows = db
    .query('SELECT id, embedding FROM documents')
    .iterate() as Iterable<{ id: string; embedding: Uint8Array }>;
  for (const row of rows) {
    const f = new Float32Array(row.embedding.slice().buffer);
    pushTopK(top, k, row.id, dotAt(f, 0, query, query.length));
  }
  return top;
}

export function nearestVector(
  db: Database,
  query: Float32Array,
  k: number,
): Hit[] {
  checkK(k);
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
