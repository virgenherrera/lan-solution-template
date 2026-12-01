import type { Queryable } from '../queryable.types.js';
import type { Row, SqlValue } from '../sql-value.types.js';
import type { NearestHit, VectorStore } from '../vector-store.types.js';
import type { Executor } from './pg-executor.types.js';
import { literal, toNumbered } from './pg-sql.js';

export class PgQueries implements Queryable {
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
