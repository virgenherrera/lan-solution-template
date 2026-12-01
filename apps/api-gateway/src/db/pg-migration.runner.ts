import type { DbAdapter } from './db-adapter.js';
import { EXPECTED_SCHEMA } from './migrations/expected-schema.js';
import { PG_MIGRATIONS } from './migrations/pg/manifest.js';
import { applyShipped, verifyShipped } from './migration-runner.steps.js';
import type { MigrationRunner } from './migration-runner.types.js';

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
