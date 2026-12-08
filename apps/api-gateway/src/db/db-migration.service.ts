import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { asBootError } from './boot-error.js';
import { CloseQuietly } from './close-quietly.js';
import { DataDirsService } from './data-dirs.service.js';
import type { DbAdapter } from './db-adapter.js';
import { DB_ENGINE_STRATEGIES } from './db.tokens.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { openAdapterFactory } from './db-open.factory.js';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { MigrationRunners } from './migration-runner.js';

@Injectable()
export class DbMigrationService {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(DB_ENGINE_STRATEGIES)
    private readonly strategies: DbEngineStrategies,
    @Inject(DataDirsService) private readonly dirs: DataDirsService,
    @Inject(MigrationRunners) private readonly runners: MigrationRunners,
    @Inject(CloseQuietly) private readonly closer: CloseQuietly,
  ) {}

  async migrate(): Promise<void> {
    let db: DbAdapter;
    try {
      this.dirs.ensure();
      db = await openAdapterFactory(this.config, this.strategies, 'create');
    } catch (error) {
      throw asBootError(error);
    }
    try {
      await this.runners.current().migrate(db);
      await db.run(
        'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ['runtime_version', Bun.version],
      );
    } catch (error) {
      await this.closer.close(db);
      throw asBootError(error);
    }
    await db.close();
  }
}
