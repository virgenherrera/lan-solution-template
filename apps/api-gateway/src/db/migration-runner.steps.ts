import type { DbAdapter } from './db-adapter.js';
import type { MigrationRunner } from './migration-runner.types.js';
import { verifyHistory } from './migrator/history-verifier.js';
import { migrate } from './migrator/migrate.js';
import { checkSchema } from './schema-gate.js';

export async function applyShipped(
  db: DbAdapter,
  runner: MigrationRunner,
): Promise<void> {
  await db.exclusive(async () => {
    await db.prepare();
    await migrate(db, runner.shipped);
  });
  checkSchema(await db.introspect(), runner.expectedSchema);
}

export async function verifyShipped(
  db: DbAdapter,
  runner: MigrationRunner,
): Promise<void> {
  await verifyHistory(db, runner.shipped);
  checkSchema(await db.introspect(), runner.expectedSchema);
}
