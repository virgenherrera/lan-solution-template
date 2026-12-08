import { type DynamicModule, Global, Module } from '@nestjs/common';
import { DataDirsService } from './data-dirs.service.js';
import { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { StderrLog } from '../log/stderr-log.service.js';
import { CloseQuietly } from './close-quietly.js';
import { MigrationRunners } from './migration-runner.js';
import { SqliteMigrationRunner } from './sqlite-migration.runner.js';
import { DbChildService } from './db-child.service.js';
import { DbMigrationService } from './db-migration.service.js';
import { DB_ENGINE_STRATEGIES } from './db.tokens.js';
import { SqliteEngineStrategy } from './sqlite-engine.strategy.js';

@Global()
@Module({
  providers: [
    DataDirsService,
    StderrLog,
    CloseQuietly,
    MigrationRunners,
    SqliteMigrationRunner,
    SqliteEngineStrategy,
    {
      provide: DB_ENGINE_STRATEGIES,
      useFactory: (sqlite: SqliteEngineStrategy): DbEngineStrategies => ({
        sqlite,
      }),
      inject: [SqliteEngineStrategy],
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
