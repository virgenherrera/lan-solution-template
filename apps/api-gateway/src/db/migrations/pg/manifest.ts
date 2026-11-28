import type { MigrationFile } from '../manifest.js';
import init from './0001_init.sql' with { type: 'text' };

// PostgreSQL-specific SQL (pgvector column). Same rules as the SQLite manifest: append only; never edit a shipped file.
export const PG_MIGRATIONS: readonly MigrationFile[] = [
  {
    version: 1,
    name: '0001_init.sql',
    sha256: '8fab236a034fd3aad9464ec050df3c8c1cac60423b32bac1dcb1a502b044e549',
    sql: init,
  },
];
