import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, type ConfigData } from '@lan-solution-template/config';
import { ensureDataDirs } from './data-dirs.js';
import type { DbAdapter } from './db-adapter.js';
import { createMigrationRunner } from './migration-runner.js';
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

// Config problems stay ConfigErrors (exit 78); every other failure of the database boot is a DatabaseError (exit 70).
function asBootError(error: unknown): Error {
  if (error instanceof ConfigError) return error;
  return new DatabaseError(describe(error));
}

async function closeQuietly(db: DbAdapter): Promise<void> {
  try {
    await db.close();
  } catch {
    // The original failure is the one worth reporting.
  }
}

// Connect only: data dirs, then the adapter. No query runs here.
async function connect(
  base: string,
  config: ConfigData['db'],
): Promise<DbAdapter> {
  try {
    const { data } = ensureDataDirs(base);
    return await createAdapter(data, config);
  } catch (error) {
    throw asBootError(error);
  }
}

// Supervisor only, before it spawns the gateway child: connect, prepare and migrate under the engine's exclusive lock, schema gate, app_meta runtime_version upsert, close.
// The child never calls this: a database the supervisor did not migrate is refused by openDatabase.
export async function migrateDatabase(
  base: string,
  config: ConfigData['db'],
): Promise<void> {
  const db = await connect(base, config);
  try {
    await createMigrationRunner(config).migrate(db);
    await db.run(
      'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ['runtime_version', Bun.version],
    );
  } catch (error) {
    await closeQuietly(db);
    throw asBootError(error);
  }
  await db.close();
}

// Gateway child, boot step 2: connect, then the handshake. Read-only: never prepares, migrates or writes app_meta.
// A database that is not migrated, older, newer or with a different last checksum throws a DatabaseError, so the child exits 70 before it listens.
export async function openDatabase(
  base: string,
  config: ConfigData['db'],
): Promise<DbAdapter> {
  const db = await connect(base, config);
  try {
    await createMigrationRunner(config).verify(db);
    return db;
  } catch (error) {
    await closeQuietly(db);
    throw asBootError(error);
  }
}
