// Usage: bun g1-1.ts <vector-lib> <db-file> [custom-libsqlite3]
import { Database } from 'bun:sqlite';
import { vectorCheck } from './vector-check.ts';

const [lib, dbFile, custom] = process.argv.slice(2);
if (custom) {
  Database.setCustomSQLite(custom);
  console.log(`setCustomSQLite=${custom}`);
} else console.log('setCustomSQLite=not called (Bun default SQLite)');
const db = new Database(dbFile);
try {
  vectorCheck(db, lib);
} finally {
  db.close();
}
