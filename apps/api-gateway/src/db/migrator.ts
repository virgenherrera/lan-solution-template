import { createHash } from 'node:crypto';
import type { DbAdapter } from './db-adapter.js';
import type { MigrationFile } from './migrations/manifest.js';

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

// Read-only boot check of the gateway child: the last applied row must be the last migration this build ships (version and checksum).
// Never writes and never creates the history table. Throws one message naming what differs.
export async function verifyHistory(
  db: DbAdapter,
  migrations: readonly MigrationFile[],
): Promise<void> {
  const last = [...migrations].sort((a, b) => a.version - b.version).at(-1);
  if (last === undefined) throw new Error('this build ships no migration');
  if ((await db.introspect()).schema_migrations === undefined)
    throw new Error(
      `database is not migrated (this build ships migration ${last.version})`,
    );
  const [row] = (await db.all(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version DESC LIMIT 1',
    [],
  )) as { version: number; name: string; checksum: string }[];
  if (row === undefined)
    throw new Error(
      `database is not migrated (no migration applied; this build ships migration ${last.version})`,
    );
  if (row.version > last.version)
    throw new Error(
      `database is newer than this build (applied migration ${row.version}, this build ships ${last.version})`,
    );
  if (row.version < last.version)
    throw new Error(
      `database is older than this build (applied migration ${row.version}, this build ships ${last.version}); not migrated`,
    );
  if (row.checksum !== last.sha256)
    throw new Error(
      `migration ${last.version} ${last.name}: checksum differs (applied ${row.checksum}, this build ships ${last.sha256})`,
    );
}

// Applies pending migrations, one transaction each. Throws on any checksum drift.
// Concurrent boots on one database are safe: each file runs in its own transaction that re-checks the version first, so a file another boot applied meanwhile is skipped.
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
  await db.run(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER NOT NULL PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL,
      runtime_version TEXT NOT NULL,
      duration_ms INTEGER NOT NULL
    )`,
    [],
  );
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
