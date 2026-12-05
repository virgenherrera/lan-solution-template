import { Inject, Injectable } from '@nestjs/common';
import { DbAdapter } from '../db/db-adapter.js';
import type { NearestHit } from '../db/vector-store.types.js';
import { VectorAlreadyExistsError, VectorDimensionError } from './vectors.errors.js';

@Injectable()
export class VectorsService {
  constructor(@Inject(DbAdapter) private readonly db: DbAdapter) {}

  async insert(
    id: number,
    vector: Float32Array,
  ): Promise<{ id: number; dimensions: number }> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx.vector.lockWriters();
        const dims = await tx.vector.dimensions();
        if (dims !== null && dims !== vector.length)
          throw new VectorDimensionError('embedding', dims);
        if (
          (await tx.all('SELECT 1 AS found FROM vectors WHERE id = ?', [id]))
            .length > 0
        )
          throw new VectorAlreadyExistsError(id);
        await tx.vector.insert(id, vector);
        return { id, dimensions: vector.length };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new VectorAlreadyExistsError(id);
      throw error;
    }
  }

  async nearest(
    query: Float32Array,
    k: number,
  ): Promise<{ results: NearestHit[] }> {
    const dims = await this.db.vector.dimensions();
    if (dims !== null && dims !== query.length)
      throw new VectorDimensionError('q', dims);
    return { results: await this.db.vector.nearest(query, k) };
  }
}
