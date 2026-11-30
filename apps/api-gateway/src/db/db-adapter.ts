export type SqlValue = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

export interface ColumnInfo {
  readonly type: string;
  readonly notNull: boolean;
  readonly pk: boolean;
}
export type SchemaInfo = Readonly<
  Record<string, Readonly<Record<string, ColumnInfo>>>
>;

export interface NearestHit {
  readonly id: number;
  readonly score: number;
}

export interface VectorStore {
  insert(id: number, embedding: Float32Array): Promise<void>;
  /** Exact top-k by cosine similarity (1 = same direction), best first; ties break by ascending id. */
  nearest(query: Float32Array, k: number): Promise<NearestHit[]>;
  /** Dimension of the stored vectors, taken from any stored row; null while the table is empty. */
  dimensions(): Promise<number | null>;
  /** Serializes the check-then-insert of concurrent writers until the enclosing transaction ends (pg: transaction advisory lock; sqlite: BEGIN IMMEDIATE already serializes). */
  lockWriters(): Promise<void>;
}

/** What a statement can be run against: the adapter itself or one open transaction. `?` is the only placeholder. */
export interface Queryable {
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
  all(sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  readonly vector: VectorStore;
}

// Injection token and contract of the database.
export abstract class DbAdapter implements Queryable {
  abstract run(sql: string, params: readonly SqlValue[]): Promise<void>;
  abstract all(sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  /** One transaction; `fn` must use the handle it is given, never the adapter. Rolls back when `fn` rejects. */
  abstract transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Runs `fn` while no other process runs an exclusive section on the same database (pg advisory lock). `fn` may use the adapter. */
  abstract exclusive<T>(fn: () => Promise<T>): Promise<T>;
  /** Engine prerequisites that must hold before migrations (pg: the `vector` extension). */
  abstract prepare(): Promise<void>;
  abstract readonly vector: VectorStore;
  abstract introspect(): Promise<SchemaInfo>;
  abstract close(): Promise<void>;
}
