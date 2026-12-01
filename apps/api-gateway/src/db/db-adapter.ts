import type { Queryable } from './queryable.types.js';
import type { Row, SqlValue } from './sql-value.types.js';
import type { SchemaInfo } from './schema-info.types.js';
import type { VectorStore } from './vector-store.types.js';

export type { ColumnInfo } from './schema-info.types.js';

export abstract class DbAdapter implements Queryable {
  abstract run(sql: string, params: readonly SqlValue[]): Promise<void>;
  abstract all(sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  abstract transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  abstract exclusive<T>(fn: () => Promise<T>): Promise<T>;
  abstract prepare(): Promise<void>;
  abstract readonly vector: VectorStore;
  abstract introspect(): Promise<SchemaInfo>;
  abstract close(): Promise<void>;
}
