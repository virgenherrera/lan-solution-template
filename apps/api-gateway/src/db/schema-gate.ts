import type { ColumnInfo, SchemaInfo } from './db-adapter.js';

const col = (type: string, notNull: boolean, pk: boolean): ColumnInfo => ({ type, notNull, pk });

type Schema = Readonly<Record<string, Readonly<Record<string, ColumnInfo>>>>;

const SHARED = {
  schema_migrations: {
    version: col('INTEGER', true, true),
    name: col('TEXT', true, false),
    checksum: col('TEXT', true, false),
    applied_at: col('TEXT', true, false),
    runtime_version: col('TEXT', true, false),
    duration_ms: col('INTEGER', true, false),
  },
  app_meta: { key: col('TEXT', true, true), value: col('TEXT', true, false) },
} as const;

// Schema the shipped migrations must leave behind, per engine. Extra tables or columns are tolerated.
export const EXPECTED_SCHEMA: Readonly<Record<'sqlite' | 'pg', Schema>> = {
  sqlite: { ...SHARED, vectors: { id: col('INTEGER', false, true), e: col('BLOB', true, false) } },
  pg: { ...SHARED, vectors: { id: col('BIGINT', true, true), e: col('VECTOR', true, false) } },
};

export function checkSchema(live: SchemaInfo, expected: Schema): void {
  const problems: string[] = [];
  for (const [table, columns] of Object.entries(expected)) {
    const liveTable = live[table];
    if (liveTable === undefined) {
      problems.push(`missing table ${table}`);
      continue;
    }
    for (const [name, want] of Object.entries(columns)) {
      const got = liveTable[name];
      if (got === undefined) problems.push(`missing column ${table}.${name}`);
      else if (got.type !== want.type || got.notNull !== want.notNull || got.pk !== want.pk) {
        problems.push(`column ${table}.${name} differs (expected ${JSON.stringify(want)}, found ${JSON.stringify(got)})`);
      }
    }
  }
  if (problems.length > 0) throw new Error(`schema gate: ${problems.join('; ')}`);
}
