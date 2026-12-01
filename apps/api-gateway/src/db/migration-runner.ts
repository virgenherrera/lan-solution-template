import type { ConfigData } from '@lan-solution-template/config';
import type { MigrationRunner } from './migration-runner.types.js';
import { PgMigrationRunner } from './pg-migration.runner.js';
import { SqliteMigrationRunner } from './sqlite-migration.runner.js';

const RUNNERS: {
  readonly [E in ConfigData['db']['engine']]: () => MigrationRunner;
} = {
  sqlite: () => new SqliteMigrationRunner(),
  pg: () => new PgMigrationRunner(),
};

export function createMigrationRunner(
  config: ConfigData['db'],
): MigrationRunner {
  return RUNNERS[config.engine]();
}
