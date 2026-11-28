import { join } from 'node:path';
import type { ConfigData } from '../config/app-config.js';
import { ensureDataDirs } from './data-dirs.js';
import type { DbAdapter } from './db-adapter.js';
import { migrate } from './migrator.js';
import { checkSchema } from './schema-gate.js';
import { SqliteAdapter } from './sqlite-adapter.js';

// Boot steps 2-6: dirs, adapter, migrations, schema gate, app_meta upsert. Any failure: close, "db: <reason>", exit 70.
export function openDatabase(base: string, config: ConfigData['db']): DbAdapter {
  let db: DbAdapter | undefined;
  try {
    const { data } = ensureDataDirs(base);
    db = new SqliteAdapter(join(data, config.file));
    migrate(db);
    checkSchema(db);
    db.run(
      'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ['runtime_version', Bun.version],
    );
    return db;
  } catch (error) {
    try {
      db?.close();
    } catch {
      // The original failure is the one worth reporting.
    }
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`db: ${reason.replaceAll('\n', ' ')}\n`);
    process.exit(70);
  }
}
