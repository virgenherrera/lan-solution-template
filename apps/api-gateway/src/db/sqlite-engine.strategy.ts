import { join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { DataDirsService } from './data-dirs.service.js';
import type { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategy } from './db-engine.strategy.js';
import type { DbConfig } from './db.types.js';
import { SqliteAdapter } from './sqlite/sqlite.adapter.js';

type SqliteConfig = Extract<DbConfig, { engine: 'sqlite' }>;

@Injectable()
export class SqliteEngineStrategy implements DbEngineStrategy<'sqlite'> {
  constructor(@Inject(DataDirsService) private readonly dirs: DataDirsService) {}

  async open(config: SqliteConfig, create: boolean): Promise<DbAdapter> {
    return new SqliteAdapter(join(this.dirs.dataDir(), config.file), create);
  }
}
