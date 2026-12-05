import { blob, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// SQLite schema, the source of the generated migration. Only tables are exported: drizzle-kit and generate.ts read every export.
export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey().notNull(),
  value: text('value').notNull(),
});

export const vectors = sqliteTable('vectors', {
  id: integer('id').primaryKey(),
  e: blob('e', { mode: 'buffer' }).notNull(),
});
