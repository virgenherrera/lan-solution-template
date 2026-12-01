import { existsSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import {
  type ColumnInfo,
  DbAdapter,
  type NearestHit,
  type Queryable,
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
  // One connection: every top-level call and every transaction waits its turn, so a transaction never sees foreign statements.
  private tail: Promise<unknown> = Promise.resolve();

  // `create` is true only for the supervisor. The gateway child (create false) never creates the file: a missing file is refused.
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
    // Without parameters bun runs every statement of the text (migration files).
    if (params.length === 0) this.db.run(sql);
    else this.db.query(sql).run(...params);
  }

  private allNow(sql: string, params: readonly SqlValue[]): Row[] {
    return this.db.query(sql).all(...params) as Row[];
  }

  private insertNow(id: number, embedding: Float32Array): void {
    // Float32 BLOB; the view covers exactly the vector bytes.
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
      // BLOBs are not guaranteed 4-byte aligned: copy before viewing as Float32.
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

  // No cross-process lock here: BEGIN IMMEDIATE and busy_timeout serialize writers inside each transaction (migrator.ts re-checks inside its own).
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
