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
import { insertBodySchema, nearestQuerySchema } from './vectors.schema.js';

@Controller('vectors')
export class VectorsController {
  constructor(private readonly db: DbAdapter) {}

  @Post()
  @HttpCode(201)
  async insert(
    @Body() body: unknown,
  ): Promise<{ id: number; dimensions: number }> {
    const parsed = insertBodySchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0]?.message);
    const { id, embedding: vector } = parsed.data;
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
    const parsed = nearestQuerySchema.safeParse({ q, k });
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0]?.message);
    const { q: query, k: kNum } = parsed.data;
    const dims = await this.db.vector.dimensions();
    if (dims !== null && dims !== query.length)
      throw new BadRequestException(`q must have ${dims} numbers`);
    return { results: await this.db.vector.nearest(query, kNum) };
  }
}
