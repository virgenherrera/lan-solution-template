import type { ColumnInfo, SchemaInfo } from './schema-info.types.js';

// The expected schema is generated from the TypeScript schemas in tools/migrations (no column types are written here).
export { EXPECTED_SCHEMA } from './migrations/expected-schema.js';

type Schema = Readonly<Record<string, Readonly<Record<string, ColumnInfo>>>>;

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
      else if (
        got.type !== want.type ||
        got.notNull !== want.notNull ||
        got.pk !== want.pk
      ) {
        problems.push(
          `column ${table}.${name} differs (expected ${JSON.stringify(want)}, found ${JSON.stringify(got)})`,
        );
      }
    }
  }
  if (problems.length > 0)
    throw new Error(`schema gate: ${problems.join('; ')}`);
}
