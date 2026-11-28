import { Controller, Get, Query, ServiceUnavailableException } from '@nestjs/common';
import { DbAdapter } from '../db/db-adapter.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DbAdapter) {}

  @Get()
  check(@Query('db') probe?: string): { status: 'ok'; db?: 'ok' } {
    if (probe !== '1') return { status: 'ok' };
    try {
      this.db.all('SELECT 1', []);
    } catch {
      throw new ServiceUnavailableException({ status: 'error', db: 'error' });
    }
    return { status: 'ok', db: 'ok' };
  }
}
