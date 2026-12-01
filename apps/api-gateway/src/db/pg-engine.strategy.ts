import { Inject, Injectable } from '@nestjs/common';
import type { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategy } from './db-engine.strategy.js';
import type { DbConfig } from './db.types.js';
import { PasswordFileReader } from './password-file.reader.js';

type PgConfig = Extract<DbConfig, { engine: 'pg' }>;

@Injectable()
export class PgEngineStrategy implements DbEngineStrategy<'pg'> {
  constructor(@Inject(PasswordFileReader) private readonly passwords: PasswordFileReader) {}

  async open(config: PgConfig): Promise<DbAdapter> {
    const password = this.passwords.read(config.passwordFile);
    const { PgAdapter } = await import('./pg/pg.adapter.js');
    return new PgAdapter({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password,
      ssl: config.ssl === true,
    });
  }
}
