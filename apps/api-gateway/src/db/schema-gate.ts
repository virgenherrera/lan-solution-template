import type { ColumnInfo, DbAdapter } from './db-adapter.js';

const col = (type: string, notNull: boolean, pk: boolean): ColumnInfo => ({ type, notNull, pk });

// Schema the shipped migrations must leave behind. Extra tables or columns are tolerated.
export const EXPECTED_SCHEMA: Readonly<Record<string, Readonly<Record<string, ColumnInfo>>>> = {
  schema_migrations: {
    version: col('INTEGER', true, true),
    name: col('TEXT', true, false),
    checksum: col('TEXT', true, false),
    applied_at: col('TEXT', true, false),
    runtime_version: col('TEXT', true, false),
    duration_ms: col('INTEGER', true, false),
  },
  app_meta: { key: col('TEXT', true, true), value: col('TEXT', true, false) },
  vectors: { id: col('INTEGER', false, true), e: col('BLOB', true, false) },
};

export function checkSchema(db: DbAdapter): void {
  const live = db.introspect();
  const problems: string[] = [];
  for (const [table, columns] of Object.entries(EXPECTED_SCHEMA)) {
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
