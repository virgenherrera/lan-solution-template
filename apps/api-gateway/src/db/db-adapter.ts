export type SqlValue = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

export interface ColumnInfo {
  readonly type: string;
  readonly notNull: boolean;
  readonly pk: boolean;
}
export type SchemaInfo = Readonly<Record<string, Readonly<Record<string, ColumnInfo>>>>;

export interface NearestHit {
  readonly id: number;
  readonly score: number;
}

export interface VectorStore {
  insert(id: number, embedding: Float32Array): void;
  /** Exact top-k by cosine similarity, best first; ties break by ascending id. */
  nearest(query: Float32Array, k: number): NearestHit[];
}

// Injection token and contract of the database. `?` is the only placeholder.
export abstract class DbAdapter {
  abstract run(sql: string, params: readonly SqlValue[]): void;
  abstract all(sql: string, params: readonly SqlValue[]): Row[];
  abstract transaction<T>(fn: () => T): T;
  abstract readonly vector: VectorStore;
  abstract introspect(): SchemaInfo;
  abstract close(): void;
}
