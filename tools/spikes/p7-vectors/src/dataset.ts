import { Database } from 'bun:sqlite';
import { labelStream } from './seeded.js';
import { ulidAt } from './ulid.js';

export const CENTROIDS = 8;
export const TENANTS = 4;
export const QUERY_COUNT = 20;
const NOISE_SCALE = 0.6;

export type Row = {
  id: string;
  tenantId: string;
  text: string;
  embedding: Float32Array;
};

export function unitVector(components: number[]): Float32Array {
  const out = new Float32Array(components.length);
  for (let j = 0; j < components.length; j++)
    out[j] = Math.fround(components[j]!);
  const n = Math.sqrt(out.reduce((s, x) => s + x * x, 0));
  for (let j = 0; j < out.length; j++) out[j] = Math.fround(out[j]! / n);
  return out;
}

export function centroid(group: number, dims: number): number[] {
  const next = labelStream(`centroid|${group}`);
  return Array.from({ length: dims }, () => next());
}

export function clusteredVector(
  group: number,
  label: string,
  dims: number,
): Float32Array {
  const base = unitVector(centroid(group, dims));
  const next = labelStream(label);
  const sigma = NOISE_SCALE / Math.sqrt(dims);
  const mixed = Array.from(
    { length: dims },
    (_, j) => base[j]! + sigma * next(),
  );
  return unitVector(mixed);
}

export function documentText(index: number): string {
  return `document ${String(index).padStart(6, '0')} group ${index % CENTROIDS}`;
}

export function documentRow(index: number, dims: number): Row {
  const text = documentText(index);
  return {
    id: ulidAt(index),
    tenantId: `tenant-${index % TENANTS}`,
    text,
    embedding: clusteredVector(index % CENTROIDS, `text|${text}`, dims),
  };
}

export function queryVector(index: number, dims: number): Float32Array {
  return clusteredVector(index % CENTROIDS, `query|${index}`, dims);
}

export function createSchema(db: Database): void {
  db.run(
    'CREATE TABLE documents (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, text TEXT NOT NULL, embedding BLOB NOT NULL)',
  );
}

export function populate(db: Database, count: number, dims: number): void {
  const insert = db.query(
    'INSERT INTO documents (id, tenant_id, text, embedding) VALUES (?, ?, ?, ?)',
  );
  db.transaction(() => {
    for (let i = 0; i < count; i++) {
      const row = documentRow(i, dims);
      insert.run(row.id, row.tenantId, row.text, bytesOf(row.embedding));
    }
  })();
}

export function bytesOf(v: ArrayBufferView): Uint8Array {
  return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
}
