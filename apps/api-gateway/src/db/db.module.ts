import { type DynamicModule, Global, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { DataDirsService } from './data-dirs.service.js';
import { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { DbChildService } from './db-child.service.js';
import { openAdapterFactory } from './db-open.factory.js';
import { DbMigrationService } from './db-migration.service.js';
import { DB_ENGINE_STRATEGIES, DB_OPEN_MODE, type OpenMode } from './db.tokens.js';
import { PasswordFileReader } from './password-file.reader.js';
import { PgEngineStrategy } from './pg-engine.strategy.js';
import { SqliteEngineStrategy } from './sqlite-engine.strategy.js';

@Global()
@Module({
  providers: [
    DataDirsService,
    PasswordFileReader,
    SqliteEngineStrategy,
    PgEngineStrategy,
    {
      provide: DB_ENGINE_STRATEGIES,
      useFactory: (
        sqlite: SqliteEngineStrategy,
        pg: PgEngineStrategy,
      ): DbEngineStrategies => ({ sqlite, pg }),
      inject: [SqliteEngineStrategy, PgEngineStrategy],
    },
    DbMigrationService,
    DbChildService,
  ],
  exports: [DB_ENGINE_STRATEGIES, DbMigrationService, DbChildService],
})
export class DbModule {
  static forMode(mode: OpenMode): DynamicModule {
    return {
      module: DbModule,
      providers: [
        { provide: DB_OPEN_MODE, useValue: mode },
        {
          provide: DbAdapter,
          useFactory: openAdapterFactory,
          inject: [GATEWAY_CONFIG, DB_ENGINE_STRATEGIES, DB_OPEN_MODE],
        },
      ],
      exports: [DbAdapter],
    };
  }
}
