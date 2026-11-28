// Throwaway spike code shared by G1.1, G1.2 and G1.4: the same vector round trip on a bun:sqlite Database.
import type { Database } from 'bun:sqlite';

const blob = (v: number[]) => new Uint8Array(new Float32Array(v).buffer);

export function vectorCheck(db: Database, libraryPath: string): void {
  console.log(`sqlite_version=${(db.query('SELECT sqlite_version() AS v').get() as { v: string }).v}`);
  db.loadExtension(libraryPath);
  console.log(`vector_version=${(db.query('SELECT vector_version() AS v').get() as { v: string }).v}`);
  db.exec('CREATE TABLE docs (id INTEGER PRIMARY KEY, embedding BLOB)');
  db.query('SELECT vector_init(?, ?, ?)').get('docs', 'embedding', 'dimension=4,type=FLOAT32,distance=COSINE');
  const insert = db.query('INSERT OR REPLACE INTO docs (id, embedding) VALUES (?, vector_as_f32(?))');
  insert.run(1, blob([1, 0, 0, 0]));
  insert.run(2, blob([0, 1, 0, 0]));
  insert.run(3, blob([0, 0, 1, 0]));
  insert.run(4, blob([0.7, 0.7, 0, 0]));
  const q = blob([0.1, 0.9, 0, 0]); // nearest by cosine: id 2, then id 4

  const k = 2;
  console.log(`typeof k=${typeof k} Number.isInteger=${Number.isInteger(k)}`);
  console.log(`typeof(?) for bound JS number 2 = ${(db.query('SELECT typeof(?) AS t').get(k) as { t: string }).t}`);
  const bound = db.query("SELECT rowid AS id, distance FROM vector_full_scan('docs', 'embedding', ?, ?) ORDER BY distance").all(q, k);
  console.log(`bound k rows=${JSON.stringify(bound)}`);
  const inlined = db.query(`SELECT rowid AS id, distance FROM vector_full_scan('docs', 'embedding', ?, ${k}) ORDER BY distance`).all(q);
  console.log(`inlined k rows=${JSON.stringify(inlined)}`);
  const ids = (bound as { id: number }[]).map((r) => r.id);
  if (ids.length !== 2 || ids[0] !== 2 || ids[1] !== 4) throw new Error(`wrong neighbors: ${JSON.stringify(ids)}`);
  if (JSON.stringify(bound) !== JSON.stringify(inlined)) throw new Error('bound and inlined k differ');
  console.log('RESULT ok: nearest=2, second=4, k bound as JS number');
}
