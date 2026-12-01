import pg from 'pg';
import { DbAdapter } from '../db-adapter.js';
import type { Queryable } from '../queryable.types.js';
import type { ColumnInfo, SchemaInfo } from '../schema-info.types.js';
import type { Row, SqlValue } from '../sql-value.types.js';
import type { VectorStore } from '../vector-store.types.js';
import { connectionError } from './pg-errors.js';
import { PgQueries } from './pg-queries.js';
import type { PgSettings } from './pg-settings.types.js';

const LOCK_NAME = 'lan-solution-template:migrations';

export class PgAdapter extends DbAdapter {
  private readonly pool: pg.Pool;
  private readonly main: PgQueries;

  constructor(settings: PgSettings) {
    super();
    const { ssl, ...connection } = settings;
    this.pool = new pg.Pool({
      ...connection,
      ssl: ssl ? { rejectUnauthorized: true } : false,
      max: 10,
      connectionTimeoutMillis: 5000,
      types: {
        getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
          oid === 20
            ? Number
            : pg.types.getTypeParser(
                oid,
                format as 'text',
              )) as typeof pg.types.getTypeParser,
      },
    });
    this.pool.on('error', () => undefined);
    this.main = new PgQueries(this.pool);
  }

  run(sql: string, params: readonly SqlValue[]): Promise<void> {
    return this.main.run(sql, params);
  }

  all(sql: string, params: readonly SqlValue[]): Promise<Row[]> {
    return this.main.all(sql, params);
  }

  readonly vector: VectorStore = {
    insert: (id, embedding) => this.main.vector.insert(id, embedding),
    nearest: (query, k) => this.main.vector.nearest(query, k),
    dimensions: () => this.main.vector.dimensions(),
    lockWriters: () => this.main.vector.lockWriters(),
  };

  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      try {
        const result = await fn(new PgQueries(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch((e: Error) => {
          broken = e;
        });
        throw error;
      }
    } catch (error) {
      broken ??= connectionError(error);
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_NAME]);
      try {
        return await fn();
      } finally {
        await client
          .query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_NAME])
          .catch((e: Error) => {
            broken = e;
          });
      }
    } catch (error) {
      broken ??= connectionError(error);
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async prepare(): Promise<void> {
    try {
      await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    } catch (error) {
      const { message, code } = error as { message?: string; code?: string };
      const hint =
        code === '42501'
          ? ' (insufficient privilege: a superuser must run CREATE EXTENSION vector once)'
          : '';
      throw new Error(
        `cannot create the pgvector extension: ${message || code || 'unknown error'}${hint}`,
      );
    }
  }

  async introspect(): Promise<SchemaInfo> {
    const result = await this.pool.query(
      `SELECT c.table_name AS "table", c.column_name AS "column",
              CASE WHEN c.data_type = 'USER-DEFINED' THEN c.udt_name ELSE c.data_type END AS type,
              c.is_nullable AS nullable,
              (pk.column_name IS NOT NULL) AS pk
         FROM information_schema.columns c
         LEFT JOIN (
           SELECT kcu.table_name, kcu.column_name
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON kcu.constraint_name = tc.constraint_name
              AND kcu.table_schema = tc.table_schema
              AND kcu.table_name = tc.table_name
            WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = current_schema()
         ) pk ON pk.table_name = c.table_name AND pk.column_name = c.column_name
        WHERE c.table_schema = current_schema()`,
    );
    const out: Record<string, Record<string, ColumnInfo>> = {};
    for (const r of result.rows as {
      table: string;
      column: string;
      type: string;
      nullable: string;
      pk: boolean;
    }[]) {
      (out[r.table] ??= {})[r.column] = {
        type: r.type.toUpperCase(),
        notNull: r.nullable === 'NO',
        pk: r.pk,
      };
    }
    return out;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
