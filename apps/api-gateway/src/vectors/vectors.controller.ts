import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
} from '@nestjs/common';
import { DbAdapter } from '../db/db-adapter.js';

const MAX_DIMENSIONS = 4096;
const MAX_K = 100;

function toVector(values: unknown[], what: string): Float32Array {
  if (values.length < 1 || values.length > MAX_DIMENSIONS) {
    throw new BadRequestException(
      `${what} must have 1 to ${MAX_DIMENSIONS} numbers`,
    );
  }
  if (!values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new BadRequestException(`${what} must contain finite numbers`);
  }
  const vector = Float32Array.from(values as number[]);
  if (!vector.every(Number.isFinite) || vector.every((x) => x === 0)) {
    throw new BadRequestException(`${what} must be a finite, non-zero vector`);
  }
  return vector;
}

@Controller('vectors')
export class VectorsController {
  constructor(private readonly db: DbAdapter) {}

  @Post()
  @HttpCode(201)
  async insert(
    @Body() body: unknown,
  ): Promise<{ id: number; dimensions: number }> {
    if (typeof body !== 'object' || body === null)
      throw new BadRequestException('body must be an object');
    const { id, embedding } = body as { id?: unknown; embedding?: unknown };
    if (typeof id !== 'number' || !Number.isSafeInteger(id))
      throw new BadRequestException('id must be an integer');
    if (!Array.isArray(embedding))
      throw new BadRequestException('embedding must be an array');
    const vector = toVector(embedding, 'embedding');
    try {
      return await this.db.transaction(async (tx) => {
        // Writers of different sizes queue here, so the dimension check sees the rows another insert committed.
        await tx.vector.lockWriters();
        const dims = await tx.vector.dimensions();
        if (dims !== null && dims !== vector.length)
          throw new BadRequestException(`embedding must have ${dims} numbers`);
        if (
          (await tx.all('SELECT 1 AS found FROM vectors WHERE id = ?', [id]))
            .length > 0
        ) {
          throw new ConflictException(`vector ${id} already exists`);
        }
        await tx.vector.insert(id, vector);
        return { id, dimensions: vector.length };
      });
    } catch (error) {
      // PostgreSQL unique_violation: a concurrent insert of the same id won the race.
      if ((error as { code?: string }).code === '23505')
        throw new ConflictException(`vector ${id} already exists`);
      throw error;
    }
  }

  @Get('nearest')
  async nearest(
    @Query('q') q?: string,
    @Query('k') k?: string,
  ): Promise<{ results: { id: number; score: number }[] }> {
    if (
      typeof q !== 'string' ||
      q === '' ||
      typeof k !== 'string' ||
      !/^[0-9]+$/.test(k)
    ) {
      throw new BadRequestException(
        'q (comma list) and k (integer) are required',
      );
    }
    const kNum = Number(k);
    if (kNum < 1 || kNum > MAX_K)
      throw new BadRequestException(`k must be 1 to ${MAX_K}`);
    const parts = q.split(',');
    if (
      !parts.every((p) =>
        /^\s*-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?\s*$/.test(p),
      )
    ) {
      throw new BadRequestException('q must be a comma list of numbers');
    }
    const query = toVector(parts.map(Number), 'q');
    const dims = await this.db.vector.dimensions();
    if (dims !== null && dims !== query.length)
      throw new BadRequestException(`q must have ${dims} numbers`);
    return { results: await this.db.vector.nearest(query, kNum) };
  }
}
