import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
} from '@nestjs/common';
import { insertBodySchema, nearestQuerySchema } from './vectors.schema.js';
import {
  VectorAlreadyExistsError,
  VectorDimensionError,
} from './vectors.errors.js';
import { VectorsService } from './vectors.service.js';

function toHttpException(error: unknown): unknown {
  if (error instanceof VectorAlreadyExistsError)
    return new ConflictException(error.message);
  if (error instanceof VectorDimensionError)
    return new BadRequestException(error.message);
  return error;
}

@Controller('vectors')
export class VectorsController {
  constructor(
    @Inject(VectorsService) private readonly vectors: VectorsService,
  ) {}

  @Post()
  @HttpCode(201)
  async insert(
    @Body() body: unknown,
  ): Promise<{ id: number; dimensions: number }> {
    const parsed = insertBodySchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(parsed.error.issues[0]?.message);
    try {
      return await this.vectors.insert(
        parsed.data.id,
        parsed.data.embedding,
      );
    } catch (error) {
      throw toHttpException(error);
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
    try {
      return await this.vectors.nearest(parsed.data.q, parsed.data.k);
    } catch (error) {
      throw toHttpException(error);
    }
  }
}
