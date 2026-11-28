// Throwaway spike entry for `bun build --compile`. Both native libraries are embedded as file assets and extracted at runtime.
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sqliteEmbedded from './native/libsqlite3.dylib' with { type: 'file' };
import vectorEmbedded from './native/vector.dylib' with { type: 'file' };
import { vectorCheck } from './vector-check.ts';

const PINS = {
  'vector.dylib': '51e3346eddac1bc7196764de291120361b1967ddd2679a997d173f5e8afd1848',
  'libsqlite3.dylib': '9d588804952a6193996a8c7d68ec7e07db8b1635270e8b2299e1f62dd4ec9d60',
} as const;
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

console.log(`execPath=${process.execPath}`);
console.log(`cwd=${process.cwd()}`);
console.log(`argv=${JSON.stringify(process.argv)}`);
console.log(`bun=${process.versions.bun}`);
console.log(`platformKey=${process.platform}-${process.arch}`);
console.log(`typeof process.report=${typeof process.report} typeof getReport=${typeof process.report?.getReport}`);
try {
  const header = (process.report.getReport() as { header: Record<string, unknown> }).header;
  console.log(`report.header keys=${Object.keys(header).join(',')}`);
  console.log(`report.header.glibcVersionRuntime=${String(header.glibcVersionRuntime)} osName=${String(header.osName)} arch=${String(header.arch)}`);
} catch (e) {
  console.log(`getReport error=${(e as Error).message}`);
}
console.log(`embedded vector=${vectorEmbedded}`);
console.log(`embedded sqlite=${sqliteEmbedded}`);
console.log(`Bun.embeddedFiles=${JSON.stringify(Bun.embeddedFiles.map((f) => `${(f as File).name}:${f.size}`))}`);

if (process.argv.includes('--direct')) {
  // Informational: can the libraries be used straight from the embedded path, without extraction?
  Database.setCustomSQLite(sqliteEmbedded);
  const db = new Database(':memory:');
  vectorCheck(db, vectorEmbedded);
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), 'g1-4-native-'));
chmodSync(dir, 0o700);
try {
  const extract = async (embedded: string, name: keyof typeof PINS) => {
    const bytes = await Bun.file(embedded).bytes();
    if (sha256(bytes) !== PINS[name]) throw new Error(`embedded ${name} sha256 mismatch`);
    const target = join(dir, name);
    writeFileSync(target, bytes, { mode: 0o600, flag: 'wx' });
    if (sha256(readFileSync(target)) !== PINS[name]) throw new Error(`extracted ${name} sha256 mismatch`);
    console.log(`extracted ${target} bytes=${bytes.length} sha256 ok`);
    return target;
  };
  const sqlitePath = await extract(sqliteEmbedded, 'libsqlite3.dylib');
  const vectorPath = await extract(vectorEmbedded, 'vector.dylib');
  Database.setCustomSQLite(sqlitePath);
  const db = new Database(join(dir, 'spike.db'));
  try {
    vectorCheck(db, vectorPath);
  } finally {
    db.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
  console.log(`removed ${dir}`);
}
