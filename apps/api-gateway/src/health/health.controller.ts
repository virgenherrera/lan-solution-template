import {
  Controller,
  Get,
  Inject,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DbAdapter } from '../db/db-adapter.js';
import { dbProbeSchema } from './health.schema.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(DbAdapter) private readonly db: DbAdapter) {}

  @Get()
  async check(
    @Query('db') probe?: string,
  ): Promise<{ status: 'ok'; db?: 'ok' }> {
    if (!dbProbeSchema.safeParse(probe).success) return { status: 'ok' };
    try {
      await this.db.all('SELECT 1', []);
    } catch {
      throw new ServiceUnavailableException({ status: 'error', db: 'error' });
    }
    return { status: 'ok', db: 'ok' };
  }
}
