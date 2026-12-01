export interface ColumnInfo {
  readonly type: string;
  readonly notNull: boolean;
  readonly pk: boolean;
}

export type SchemaInfo = Readonly<
  Record<string, Readonly<Record<string, ColumnInfo>>>
>;
