export interface NearestHit {
  readonly id: number;
  readonly score: number;
}

export interface VectorStore {
  insert(id: number, embedding: Float32Array): Promise<void>;
  nearest(query: Float32Array, k: number): Promise<NearestHit[]>;
  dimensions(): Promise<number | null>;
  lockWriters(): Promise<void>;
}
