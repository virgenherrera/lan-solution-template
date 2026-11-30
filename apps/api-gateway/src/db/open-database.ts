import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, type ConfigData } from '@lan-solution-template/config';
import { ensureDataDirs } from './data-dirs.js';
import type { DbAdapter } from './db-adapter.js';
import { MIGRATIONS } from './migrations/manifest.js';
import { PG_MIGRATIONS } from './migrations/pg/manifest.js';
import { migrate } from './migrator.js';
import { EXPECTED_SCHEMA, checkSchema } from './schema-gate.js';
import { SqliteAdapter } from './sqlite-adapter.js';

// Any failure of the database boot. The entry point prints it as `db: <message>` and exits 70.
export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseError';
  }
}

// The pg password lives in <base>/data/<passwordFile>, mode 0600 on POSIX. Problems are ConfigErrors (exit 78); the secret is never echoed.
function readPassword(data: string, name: string): string {
  const path = join(data, name);
  let text: string;
  try {
    const info = statSync(path);
    if (!info.isFile())
      throw new ConfigError(path, 'db.passwordFile is not a regular file');
    if (process.platform !== 'win32' && (info.mode & 0o777) !== 0o600) {
      throw new ConfigError(
        path,
        `db.passwordFile mode must be 0600 (found ${(info.mode & 0o777).toString(8).padStart(4, '0')})`,
      );
    }
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(
      path,
      `cannot read db.passwordFile (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`,
    );
  }
  const password = text.replace(/\r?\n$/, '');
  if (password === '') throw new ConfigError(path, 'db.passwordFile is empty');
  return password;
}

async function createAdapter(
  data: string,
  config: ConfigData['db'],
): Promise<DbAdapter> {
  if (config.engine === 'sqlite')
    return new SqliteAdapter(join(data, config.file));
  const password = readPassword(data, config.passwordFile);
  // Lazy: SQLite-only runs never load `pg`.
  const { PgAdapter } = await import('./pg-adapter.js');
  return new PgAdapter({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password,
    ssl: config.ssl === true,
  });
}

function describe(error: unknown): string {
  if (error instanceof AggregateError && error.message === '') {
    return error.errors.map((e) => describe(e)).join('; ');
  }
  if (error instanceof Error)
    return error.message || (error as NodeJS.ErrnoException).code || error.name;
  return String(error);
}

// Boot steps 2-6: dirs, adapter, extension, migrations (under the engine's exclusive lock), schema gate, app_meta upsert.
// Config problems throw a ConfigError; every other failure throws a DatabaseError. Both close the adapter first.
export async function openDatabase(
  base: string,
  config: ConfigData['db'],
): Promise<DbAdapter> {
  let db: DbAdapter | undefined;
  try {
    const { data } = ensureDataDirs(base);
    db = await createAdapter(data, config);
    const opened = db;
    await opened.exclusive(async () => {
      await opened.prepare();
      await migrate(
        opened,
        config.engine === 'pg' ? PG_MIGRATIONS : MIGRATIONS,
      );
    });
    checkSchema(await opened.introspect(), EXPECTED_SCHEMA[config.engine]);
    await opened.run(
      'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ['runtime_version', Bun.version],
    );
    return opened;
  } catch (error) {
    try {
      await db?.close();
    } catch {
      // The original failure is the one worth reporting.
    }
    if (error instanceof ConfigError) throw error;
    throw new DatabaseError(describe(error));
  }
}
