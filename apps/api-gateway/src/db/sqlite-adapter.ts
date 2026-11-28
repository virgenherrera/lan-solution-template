import { Database } from 'bun:sqlite';
import {
  type ColumnInfo,
  DbAdapter,
  type NearestHit,
  type Row,
  type SchemaInfo,
  type SqlValue,
  type VectorStore,
} from './db-adapter.js';

function norm(v: Float32Array): number {
  let sum = 0;
  for (const x of v) sum += x * x;
  return Math.sqrt(sum);
}

export class SqliteAdapter extends DbAdapter {
  private readonly db: Database;

  constructor(file: string) {
    super();
    this.db = new Database(file, { create: true, strict: true });
    this.db.run('PRAGMA busy_timeout = 5000');
    this.db.run('PRAGMA foreign_keys = ON');
  }

  run(sql: string, params: readonly SqlValue[]): void {
    // Without parameters bun runs every statement of the text (migration files).
    if (params.length === 0) this.db.run(sql);
    else this.db.query(sql).run(...params);
  }

  all(sql: string, params: readonly SqlValue[]): Row[] {
    return this.db.query(sql).all(...params) as Row[];
  }

  transaction<T>(fn: () => T): T {
    this.db.run('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.run('COMMIT');
      return result;
    } catch (error) {
      this.db.run('ROLLBACK');
      throw error;
    }
  }

  readonly vector: VectorStore = {
    insert: (id, embedding) => {
      // Float32 BLOB; the view covers exactly the vector bytes.
      this.db
        .query('INSERT INTO vectors (id, e) VALUES (?, ?)')
        .run(id, new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength));
    },
    nearest: (query, k) => {
      if (!Number.isInteger(k) || k < 1) throw new Error('k must be a positive integer');
      const qNorm = norm(query);
      const top: NearestHit[] = [];
      const rows = this.db.query('SELECT id, e FROM vectors ORDER BY id').iterate() as Iterable<{
        id: number;
        e: Uint8Array;
      }>;
      for (const row of rows) {
        // BLOBs are not guaranteed 4-byte aligned: copy before viewing as Float32.
        const f = new Float32Array(row.e.slice().buffer);
        if (f.length !== query.length) throw new Error(`vector ${row.id} has ${f.length} dimensions`);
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
    },
  };

  introspect(): SchemaInfo {
    const out: Record<string, Record<string, ColumnInfo>> = {};
    const tables = this.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      [],
    );
    for (const { name } of tables as { name: string }[]) {
      const columns: Record<string, ColumnInfo> = {};
      const info = this.all(`PRAGMA table_info("${name.replaceAll('"', '""')}")`, []) as {
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }[];
      for (const c of info) {
        columns[c.name] = { type: c.type.toUpperCase(), notNull: c.notnull === 1, pk: c.pk > 0 };
      }
      out[name] = columns;
    }
    return out;
  }

  close(): void {
    this.db.close();
  }
}
