import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import type { MigrationRunner } from './migration-runner.types.js';
import { SqliteMigrationRunner } from './sqlite-migration.runner.js';

@Injectable()
export class MigrationRunners {
  private readonly byEngine: {
    readonly [E in ConfigData['db']['engine']]: MigrationRunner;
  };

  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(SqliteMigrationRunner) sqlite: SqliteMigrationRunner,
  ) {
    this.byEngine = { sqlite };
  }

  current(): MigrationRunner {
    return this.byEngine[this.config.db.engine];
  }
}
