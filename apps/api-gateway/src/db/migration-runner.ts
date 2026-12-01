import type { ConfigData } from '@lan-solution-template/config';
import type { DbAdapter, SchemaInfo } from './db-adapter.js';
import { MIGRATIONS, type MigrationFile } from './migrations/manifest.js';
import { EXPECTED_SCHEMA } from './migrations/expected-schema.js';
import { PG_MIGRATIONS } from './migrations/pg/manifest.js';
import { migrate, verifyHistory } from './migrator.js';
import { checkSchema } from './schema-gate.js';

// Strategy per engine: the runner knows the migrations this build ships and the schema they must leave behind.
export interface MigrationRunner {
  readonly shipped: readonly MigrationFile[];
  readonly expectedSchema: SchemaInfo;
  /** Supervisor only: prepare, apply pending migrations under the engine's exclusive lock, then the schema gate. */
  migrate(db: DbAdapter): Promise<void>;
  /** Gateway child only: read-only. The last applied migration must be the last shipped one, then the read-only schema gate. */
  verify(db: DbAdapter): Promise<void>;
}

// The generic steps are shared (migrator.ts, schema-gate.ts); a runner only supplies its engine's manifest and schema.
async function applyShipped(
  db: DbAdapter,
  runner: MigrationRunner,
): Promise<void> {
  await db.exclusive(async () => {
    await db.prepare();
    await migrate(db, runner.shipped);
  });
  checkSchema(await db.introspect(), runner.expectedSchema);
}

async function verifyShipped(
  db: DbAdapter,
  runner: MigrationRunner,
): Promise<void> {
  await verifyHistory(db, runner.shipped);
  checkSchema(await db.introspect(), runner.expectedSchema);
}

export class SqliteMigrationRunner implements MigrationRunner {
  readonly shipped = MIGRATIONS;
  readonly expectedSchema = EXPECTED_SCHEMA.sqlite;
  migrate(db: DbAdapter): Promise<void> {
    return applyShipped(db, this);
  }
  verify(db: DbAdapter): Promise<void> {
    return verifyShipped(db, this);
  }
}

export class PgMigrationRunner implements MigrationRunner {
  readonly shipped = PG_MIGRATIONS;
  readonly expectedSchema = EXPECTED_SCHEMA.pg;
  migrate(db: DbAdapter): Promise<void> {
    return applyShipped(db, this);
  }
  verify(db: DbAdapter): Promise<void> {
    return verifyShipped(db, this);
  }
}

// Strategy per engine, picked by the same key as the adapter (`config.db.engine`). A new engine without an entry fails type-check.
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
