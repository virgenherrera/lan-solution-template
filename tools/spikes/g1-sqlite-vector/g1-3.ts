// Usage: bun g1-3.ts <vector-lib> <db-file> [custom-libsqlite3]
const [lib, dbFile, custom] = process.argv.slice(2);
console.log(`bun=${process.versions.bun}`);
if (custom) {
  (await import('bun:sqlite')).Database.setCustomSQLite(custom);
  console.log(`setCustomSQLite=${custom}`);
}
const sqlite = await import('node:sqlite');
console.log(`node:sqlite exports=${Object.keys(sqlite).join(',')}`);
const plain = new sqlite.DatabaseSync(':memory:');
console.log(`without allowExtension: sqlite_version=${JSON.stringify(plain.prepare('SELECT sqlite_version() AS v').get())}`);
plain.close();
const db = new sqlite.DatabaseSync(dbFile, { allowExtension: true });
console.log(`typeof loadExtension=${typeof db.loadExtension}`);
db.loadExtension(lib);
console.log(`vector_version=${JSON.stringify(db.prepare('SELECT vector_version() AS v').get())}`);
console.log(`typeof(?) for JS number 2=${JSON.stringify(db.prepare('SELECT typeof(?) AS t').get(2))}`);
db.exec('CREATE TABLE docs (id INTEGER PRIMARY KEY, embedding BLOB)');
db.prepare('SELECT vector_init(?, ?, ?)').get('docs', 'embedding', 'dimension=4,type=FLOAT32,distance=COSINE');
const blob = (v: number[]) => new Uint8Array(new Float32Array(v).buffer);
const ins = db.prepare('INSERT INTO docs (id, embedding) VALUES (?, vector_as_f32(?))');
ins.run(1, blob([1, 0, 0, 0]));
ins.run(2, blob([0, 1, 0, 0]));
ins.run(4, blob([0.7, 0.7, 0, 0]));
try {
  const rows = db.prepare("SELECT rowid AS id, distance FROM vector_full_scan('docs', 'embedding', ?, ?) ORDER BY distance").all(blob([0.1, 0.9, 0, 0]), 2);
  console.log(`bound k rows=${JSON.stringify(rows)}`);
} catch (e) {
  console.log(`bound k error=${(e as Error).message}`);
}
db.close();
console.log('RESULT ok');
