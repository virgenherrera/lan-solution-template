import { existsSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { DbAdapter } from '../db-adapter.js';
import type { Queryable } from '../queryable.types.js';
import type { ColumnInfo, SchemaInfo } from '../schema-info.types.js';
import type { Row, SqlValue } from '../sql-value.types.js';
import type { NearestHit, VectorStore } from '../vector-store.types.js';
import { norm } from './sqlite-value.js';

export class SqliteAdapter extends DbAdapter {
  private readonly db: Database;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(file: string, create: boolean) {
    super();
    if (!create && !existsSync(file))
      throw new Error('database file does not exist (not migrated)');
    this.db = new Database(file, { create, strict: true });
    this.db.run('PRAGMA busy_timeout = 5000');
    this.db.run('PRAGMA foreign_keys = ON');
  }

  private serial<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }

  private runNow(sql: string, params: readonly SqlValue[]): void {
    if (params.length === 0) this.db.run(sql);
    else this.db.query(sql).run(...params);
  }

  private allNow(sql: string, params: readonly SqlValue[]): Row[] {
    return this.db.query(sql).all(...params) as Row[];
  }

  private insertNow(id: number, embedding: Float32Array): void {
    this.db
      .query('INSERT INTO vectors (id, e) VALUES (?, ?)')
      .run(
        id,
        new Uint8Array(
          embedding.buffer,
          embedding.byteOffset,
          embedding.byteLength,
        ),
      );
  }

  private dimensionsNow(): number | null {
    const row = this.allNow(
      'SELECT length(e) AS bytes FROM vectors LIMIT 1',
      [],
    )[0] as { bytes: number } | undefined;
    return row === undefined ? null : row.bytes / 4;
  }

  private nearestNow(query: Float32Array, k: number): NearestHit[] {
    if (!Number.isInteger(k) || k < 1)
      throw new Error('k must be a positive integer');
    const qNorm = norm(query);
    const top: NearestHit[] = [];
    const rows = this.db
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

  run(sql: string, params: readonly SqlValue[]): Promise<void> {
    return this.serial(() => this.runNow(sql, params));
  }

  all(sql: string, params: readonly SqlValue[]): Promise<Row[]> {
    return this.serial(() => this.allNow(sql, params));
  }

  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return this.serial(async () => {
      const vector: VectorStore = {
        insert: async (id, embedding) => this.insertNow(id, embedding),
        nearest: async (query, k) => this.nearestNow(query, k),
        dimensions: async () => this.dimensionsNow(),
        lockWriters: async () => undefined,
      };
      const tx: Queryable = {
        run: async (sql, params) => this.runNow(sql, params),
        all: async (sql, params) => this.allNow(sql, params),
        vector,
      };
      this.db.run('BEGIN IMMEDIATE');
      try {
        const result = await fn(tx);
        this.db.run('COMMIT');
        return result;
      } catch (error) {
        this.db.run('ROLLBACK');
        throw error;
      }
    });
  }

  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  async prepare(): Promise<void> {}

  readonly vector: VectorStore = {
    insert: (id, embedding) => this.serial(() => this.insertNow(id, embedding)),
    nearest: (query, k) => this.serial(() => this.nearestNow(query, k)),
    dimensions: () => this.serial(() => this.dimensionsNow()),
    lockWriters: async () => undefined,
  };

  introspect(): Promise<SchemaInfo> {
    return this.serial(() => {
      const out: Record<string, Record<string, ColumnInfo>> = {};
      const tables = this.allNow(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        [],
      );
      for (const { name } of tables as { name: string }[]) {
        const columns: Record<string, ColumnInfo> = {};
        const info = this.allNow(
          `PRAGMA table_info("${name.replaceAll('"', '""')}")`,
          [],
        ) as {
          name: string;
          type: string;
          notnull: number;
          pk: number;
        }[];
        for (const c of info) {
          columns[c.name] = {
            type: c.type.toUpperCase(),
            notNull: c.notnull === 1,
            pk: c.pk > 0,
          };
        }
        out[name] = columns;
      }
      return out;
    });
  }

  close(): Promise<void> {
    return this.serial(() => this.db.close());
  }
}
