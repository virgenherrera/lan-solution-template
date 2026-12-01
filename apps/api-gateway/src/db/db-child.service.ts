import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { asBootError } from './boot-error.js';
import { closeQuietly } from './close-quietly.js';
import type { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { openAdapterFactory } from './db-open.factory.js';
import { DB_ENGINE_STRATEGIES } from './db.tokens.js';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { createMigrationRunner } from './migration-runner.js';

@Injectable()
export class DbChildService {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(DB_ENGINE_STRATEGIES) private readonly strategies: DbEngineStrategies,
  ) {}

  async openVerified(): Promise<DbAdapter> {
    const db = await openAdapterFactory(this.config, this.strategies, 'existing');
    try {
      await createMigrationRunner(this.config.db).verify(db);
      return db;
    } catch (error) {
      await closeQuietly(db);
      throw asBootError(error);
    }
  }
}
