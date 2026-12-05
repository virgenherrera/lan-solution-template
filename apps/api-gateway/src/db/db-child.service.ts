import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { asBootError } from './boot-error.js';
import { CloseQuietly } from './close-quietly.js';
import type { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import { openAdapterFactory } from './db-open.factory.js';
import { DB_ENGINE_STRATEGIES } from './db.tokens.js';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { MigrationRunners } from './migration-runner.js';

@Injectable()
export class DbChildService {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(DB_ENGINE_STRATEGIES)
    private readonly strategies: DbEngineStrategies,
    @Inject(MigrationRunners) private readonly runners: MigrationRunners,
    @Inject(CloseQuietly) private readonly closer: CloseQuietly,
  ) {}

  async openVerified(): Promise<DbAdapter> {
    const db = await openAdapterFactory(
      this.config,
      this.strategies,
      'existing',
    );
    try {
      await this.runners.current().verify(db);
      return db;
    } catch (error) {
      await this.closer.close(db);
      throw asBootError(error);
    }
  }
}
