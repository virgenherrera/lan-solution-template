import { type DynamicModule, Global, Module } from '@nestjs/common';
import { DataDirsService } from './data-dirs.service.js';
import { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { DbChildService } from './db-child.service.js';
import { DbMigrationService } from './db-migration.service.js';
import { DB_ENGINE_STRATEGIES } from './db.tokens.js';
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
  static forAdapter(adapter: DbAdapter): DynamicModule {
    return {
      module: DbModule,
      providers: [{ provide: DbAdapter, useValue: adapter }],
      exports: [DbAdapter],
    };
  }
}
