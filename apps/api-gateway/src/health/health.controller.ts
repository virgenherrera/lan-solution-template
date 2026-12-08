import {
  Controller,
  Get,
  Inject,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StderrLog } from '../log/stderr-log.service.js';
import { DbAdapter } from '../db/db-adapter.js';
import { dbProbeSchema } from './health.schema.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DbAdapter) private readonly db: DbAdapter,
    @Inject(StderrLog) private readonly log: StderrLog,
  ) {}

  @Get()
  async check(
    @Query('db') probe?: string,
  ): Promise<{ status: 'ok'; db?: 'ok' }> {
    if (!dbProbeSchema.safeParse(probe).success) return { status: 'ok' };
    try {
      await this.db.all('SELECT 1', []);
    } catch (error) {
      this.log.failure('health: db probe failed', error);
      throw new ServiceUnavailableException({ status: 'error', db: 'error' });
    }
    return { status: 'ok', db: 'ok' };
  }
}
