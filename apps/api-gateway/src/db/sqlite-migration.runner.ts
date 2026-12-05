import { Injectable } from '@nestjs/common';
import type { DbAdapter } from './db-adapter.js';
import { EXPECTED_SCHEMA } from './migrations/expected-schema.js';
import { MIGRATIONS } from './migrations/manifest.js';
import { applyShipped, verifyShipped } from './migration-runner.steps.js';
import type { MigrationRunner } from './migration-runner.types.js';

@Injectable()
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
