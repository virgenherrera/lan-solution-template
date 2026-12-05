import type { DbAdapter } from '../db-adapter.js';
import type { MigrationFile } from '../migrations/manifest.js';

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
