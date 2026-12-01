import type { DbAdapter } from '../db-adapter.js';
import type { MigrationFile } from '../migrations/manifest.js';
import { sha256 } from './checksum.js';
import { SCHEMA_MIGRATIONS_DDL } from './schema-migrations.ddl.js';

export async function migrate(
  db: DbAdapter,
  migrations: readonly MigrationFile[],
): Promise<void> {
  for (const m of migrations) {
    if (sha256(m.sql) !== m.sha256)
      throw new Error(
        `migration ${m.name}: embedded file differs from the manifest`,
      );
  }
  await db.run(SCHEMA_MIGRATIONS_DDL, []);
  const applied = (await db.all(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
    [],
  )) as {
    version: number;
    name: string;
    checksum: string;
  }[];
  const byVersion = new Map(migrations.map((m) => [m.version, m]));
  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (file === undefined)
      throw new Error(`applied migration ${row.version} is not shipped`);
    if (file.name !== row.name || file.sha256 !== row.checksum) {
      throw new Error(
        `migration ${row.version} ${row.name}: checksum differs from the applied history`,
      );
    }
  }
  const done = new Set(applied.map((r) => r.version));
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (done.has(m.version)) continue;
    const started = performance.now();
    await db.transaction(async (tx) => {
      if (
        (
          await tx.all(
            'SELECT 1 AS found FROM schema_migrations WHERE version = ?',
            [m.version],
          )
        ).length > 0
      )
        return;
      await tx.run(m.sql, []);
      await tx.run(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at, runtime_version, duration_ms) VALUES (?, ?, ?, ?, ?, ?)',
        [
          m.version,
          m.name,
          m.sha256,
          new Date().toISOString(),
          Bun.version,
          Math.round(performance.now() - started),
        ],
      );
    });
  }
}
