import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// The migrator creates and upgrades this table itself (apps/api-gateway/src/db/migrator.ts) before any migration runs, so it is not a drizzle migration.
// generate.ts reads it only to describe it in expected-schema.ts, which makes the boot gate check the history table too.
export const schemaMigrations = sqliteTable('schema_migrations', {
  version: integer('version').primaryKey().notNull(),
  name: text('name').notNull(),
  checksum: text('checksum').notNull(),
  applied_at: text('applied_at').notNull(),
  runtime_version: text('runtime_version').notNull(),
  duration_ms: integer('duration_ms').notNull(),
});
