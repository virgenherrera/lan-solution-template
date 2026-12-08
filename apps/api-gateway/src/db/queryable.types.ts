import type { Row, SqlValue } from './sql-value.types.js';
import type { VectorStore } from './vector-store.types.js';

export interface Queryable {
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
  all(sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  readonly vector: VectorStore;
}
