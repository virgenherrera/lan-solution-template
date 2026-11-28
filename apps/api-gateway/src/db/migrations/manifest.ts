import init from './0001_init.sql' with { type: 'text' };

export interface MigrationFile {
  readonly version: number;
  readonly name: string;
  readonly sha256: string;
  readonly sql: string;
}

// Raw .sql files are embedded in the binary by the bundler (text imports). Append only; never edit a shipped file.
export const MIGRATIONS: readonly MigrationFile[] = [
  {
    version: 1,
    name: '0001_init.sql',
    sha256: 'a9981945649aec45a72cc2110b938c889e73607e085f784cf90e0d5822273338',
    sql: init,
  },
];
