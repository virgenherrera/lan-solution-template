import pg from 'pg';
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

export interface PgSettings {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  // true: TLS with the server certificate verified against the system CAs (self-signed servers are refused).
  readonly ssl: boolean;
}

// `?` -> `$n`, leaving single-quoted literals alone.
export function toNumbered(sql: string): string {
  let n = 0;
  let quoted = false;
  let out = '';
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${++n}` : ch;
  }
  return out;
}

const literal = (v: Float32Array): string => `[${Array.from(v).join(',')}]`;

interface Executor {
  query(text: string, values?: unknown[]): Promise<pg.QueryResult>;
}

// Statements against one executor: the pool (each call on any connection) or one checked-out client (a transaction).
class PgQueries implements Queryable {
  constructor(private readonly exec: Executor) {}

  async run(sql: string, params: readonly SqlValue[]): Promise<void> {
    await this.exec.query(toNumbered(sql), [...params]);
  }

  async all(sql: string, params: readonly SqlValue[]): Promise<Row[]> {
    return (await this.exec.query(toNumbered(sql), [...params])).rows as Row[];
  }

  readonly vector: VectorStore = {
    insert: async (id, embedding) => {
      await this.exec.query(
        'INSERT INTO vectors (id, e) VALUES ($1, $2::vector)',
        [id, literal(embedding)],
      );
    },
    // `<=>` is the cosine distance; 1 - distance is the similarity the SQLite adapter returns.
    nearest: async (query, k): Promise<NearestHit[]> => {
      if (!Number.isInteger(k) || k < 1)
        throw new Error('k must be a positive integer');
      const result = await this.exec.query(
        'SELECT id, 1 - (e <=> $1::vector) AS score FROM vectors ORDER BY e <=> $1::vector, id LIMIT $2',
        [literal(query), k],
      );
      return result.rows.map((r: { id: number; score: number }) => ({
        id: r.id,
        score: r.score,
      }));
    },
    lockWriters: async () => {
      await this.exec.query(
        "SELECT pg_advisory_xact_lock(hashtext('lan-solution-template:vectors'))",
      );
    },
    dimensions: async () => {
      const result = await this.exec.query(
        'SELECT vector_dims(e) AS dims FROM vectors LIMIT 1',
      );
      return result.rows[0] === undefined
        ? null
        : Number((result.rows[0] as { dims: number }).dims);
    },
  };
}

// A client is discarded unless the error carries a SQLSTATE (5 characters with at least one digit). Socket errors such as ECONNRESET or EPIPE leave it unusable.
function connectionError(error: unknown): Error | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^(?=.*[0-9])[0-9A-Z]{5}$/.test(code))
    return undefined;
  return error instanceof Error ? error : new Error(String(error));
}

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
      // BIGINT ids come back as JS numbers (the API accepts safe integers only).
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
    // An idle connection that dies must not crash the process; the next query reports the failure.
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

  // Session-level advisory lock on a dedicated connection; released in finally (a dropped connection releases it too).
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
