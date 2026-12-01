import { bigint, customType, pgTable, text } from 'drizzle-orm/pg-core';

// pgvector column. drizzle's built-in vector() requires a fixed dimension count; this emits a bare `vector`, as the hand-written migration did.
const vector = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector',
});

// PostgreSQL schema, the source of the generated migration. Only tables are exported. CREATE EXTENSION is not emitted here: the pg adapter prepare() runs it.
export const appMeta = pgTable('app_meta', {
  key: text('key').primaryKey().notNull(),
  value: text('value').notNull(),
});

export const vectors = pgTable('vectors', {
  id: bigint('id', { mode: 'number' }).primaryKey().notNull(),
  e: vector('e').notNull(),
});
