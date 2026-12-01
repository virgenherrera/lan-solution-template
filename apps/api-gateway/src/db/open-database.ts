import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, type ConfigData } from '@lan-solution-template/config';
import { ensureDataDirs } from './data-dirs.js';
import type { DbAdapter } from './db-adapter.js';
import { createMigrationRunner } from './migration-runner.js';
import {
  passwordFileMetaSchema,
  passwordTextSchema,
} from './password-file.schema.js';
import { SqliteAdapter } from './sqlite/sqlite.adapter.js';
import type { z } from 'zod';

// Any failure of the database boot. The entry point prints it as `db: <message>` and exits 70.
export class DatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseError';
  }
}

type DbConfig = ConfigData['db'];
type Engine = DbConfig['engine'];
type Strategy<E extends Engine> = (
  data: string,
  config: Extract<DbConfig, { engine: E }>,
  create: boolean,
) => Promise<DbAdapter>;

// Filesystem failures (stat, read) become ConfigErrors (exit 78) naming the error code. Never part of a schema: they depend on the disk.
function readOrThrow<T>(path: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new ConfigError(
      path,
      `cannot read db.passwordFile (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`,
    );
  }
}

// Schema failures become ConfigErrors with the first issue's fixed message; the value (the password) is never echoed.
function parseOrThrow<S extends z.ZodType>(
  path: string,
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ConfigError(path, result.error.issues[0]!.message);
  return result.data;
}

// The pg password lives in <base>/data/<passwordFile>, mode 0600 on POSIX. Problems are ConfigErrors (exit 78); the secret is never echoed.
// The metadata is checked before the file is read.
function readPassword(data: string, name: string): string {
  const path = join(data, name);
  const info = readOrThrow(path, () => statSync(path));
  parseOrThrow(path, passwordFileMetaSchema, {
    isFile: info.isFile(),
    mode: process.platform === 'win32' ? undefined : info.mode & 0o777,
  });
  const text = readOrThrow(path, () => readFileSync(path, 'utf8'));
  return parseOrThrow(path, passwordTextSchema, text);
}

// Strategy per engine. A new engine in the config without an entry here fails type-check.
const STRATEGIES: { readonly [E in Engine]: Strategy<E> } = {
  sqlite: async (data, config, create) =>
    new SqliteAdapter(join(data, config.file), create),
  pg: async (data, config) => {
    const password = readPassword(data, config.passwordFile);
    // Lazy: SQLite-only runs never load `pg`.
    const { PgAdapter } = await import('./pg/pg.adapter.js');
    return new PgAdapter({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password,
      ssl: config.ssl === true,
    });
  },
};

function createAdapter(
  data: string,
  config: DbConfig,
  create: boolean,
): Promise<DbAdapter> {
  // The lookup is keyed by the same engine the config was narrowed on; each entry receives its own variant.
  const strategy = STRATEGIES[config.engine] as Strategy<Engine>;
  return strategy(data, config, create);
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

// Supervisor only: creates the data dirs, then connects with create. No query runs here.
async function connectCreating(
  base: string,
  config: DbConfig,
): Promise<DbAdapter> {
  try {
    const { data } = ensureDataDirs(base);
    return await createAdapter(data, config, true);
  } catch (error) {
    throw asBootError(error);
  }
}

// Gateway child: connects to what the supervisor created. Creates and changes nothing on disk; a missing file is a DatabaseError.
async function connectExisting(
  base: string,
  config: DbConfig,
): Promise<DbAdapter> {
  try {
    return await createAdapter(join(base, 'data'), config, false);
  } catch (error) {
    throw asBootError(error);
  }
}

// Supervisor only, before it spawns the gateway child: connect, prepare and migrate under the engine's exclusive lock, schema gate, app_meta runtime_version upsert, close.
// The child never calls this: a database the supervisor did not migrate is refused by openDatabase.
export async function migrateDatabase(
  base: string,
  config: DbConfig,
): Promise<void> {
  const db = await connectCreating(base, config);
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

// Gateway child, boot step 2: connect, then the handshake. Strictly read-only on disk: never creates, prepares, migrates or writes app_meta.
// A missing database file, or one that is not migrated, older, newer or with a different last checksum, throws a DatabaseError, so the child exits 70 before it listens.
export async function openDatabase(
  base: string,
  config: DbConfig,
): Promise<DbAdapter> {
  const db = await connectExisting(base, config);
  try {
    await createMigrationRunner(config).verify(db);
    return db;
  } catch (error) {
    await closeQuietly(db);
    throw asBootError(error);
  }
}
