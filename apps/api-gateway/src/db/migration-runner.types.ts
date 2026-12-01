import type { DbAdapter } from './db-adapter.js';
import type { MigrationFile } from './migrations/manifest.js';
import type { SchemaInfo } from './schema-info.types.js';

export interface MigrationRunner {
  readonly shipped: readonly MigrationFile[];
  readonly expectedSchema: SchemaInfo;
  migrate(db: DbAdapter): Promise<void>;
  verify(db: DbAdapter): Promise<void>;
}
