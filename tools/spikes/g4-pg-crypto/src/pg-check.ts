// G4.3: pg under Bun. Usage: pg-check <port>   (throwaway password read from stdin)
import pg from 'pg';

const portArg = process.argv[2];
if (!portArg) throw new Error('usage: pg-check <port> < password-on-stdin');
const password = (await new Response(process.stdin as never).text()).trim();
const config = { host: '127.0.0.1', port: Number(portArg), user: 'postgres', password, database: 'postgres' };
const out: Record<string, unknown> = {
  runtime: { bun: process.versions['bun'] ?? null, node: process.versions.node, execPath: process.execPath },
};
let failed = 0;
const expect = (name: string, value: unknown, ok: boolean): void => {
  out[name] = value;
  if (!ok) {
    failed += 1;
    out[`${name}.FAIL`] = true;
  }
};

const client = new pg.Client(config);
await client.connect();
expect('connect.serverVersion', (await client.query('SHOW server_version')).rows[0].server_version, true);
await client.query('CREATE EXTENSION IF NOT EXISTS vector');
const ext = await client.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
expect('createExtension.vector.extversion', ext.rows[0]?.extversion, ext.rowCount === 1);

const table = `g4_items_${process.pid}`;
await client.query(`CREATE TABLE ${table} (id int PRIMARY KEY, label text NOT NULL, embedding vector(3) NOT NULL)`);
await client.query(`INSERT INTO ${table} (id, label, embedding) VALUES ($1,$2,$3),($4,$5,$6),($7,$8,$9)`, [
  1, 'x-axis', '[1,0,0]', 2, 'y-axis', '[0,1,0]', 3, 'near-x', '[0.9,0.1,0]',
]);
// Cosine distance, vector and k bound as parameters (k as a JS number).
const nn = await client.query(
  `SELECT id, label, embedding <=> $1::vector AS distance FROM ${table} ORDER BY embedding <=> $1::vector LIMIT $2`,
  ['[1,0,0]', 2],
);
expect(
  'cosine.rows',
  nn.rows,
  nn.rows.length === 2 && nn.rows[0].id === 1 && nn.rows[1].id === 3 && nn.rows[0].distance === 0 && nn.rows[1].distance > 0 && nn.rows[1].distance < 0.01,
);
expect('cosine.types', { id: typeof nn.rows[0].id, distance: typeof nn.rows[0].distance }, typeof nn.rows[0].id === 'number' && typeof nn.rows[0].distance === 'number');

// BEGIN / COMMIT is visible from a second connection only after COMMIT; BEGIN / ROLLBACK is never visible.
const second = new pg.Client(config);
await second.connect();
await client.query('BEGIN');
await client.query(`INSERT INTO ${table} (id, label, embedding) VALUES ($1,$2,$3)`, [4, 'committed', '[0,0,1]']);
const before = await second.query(`SELECT count(*)::int AS n FROM ${table}`);
await client.query('COMMIT');
const after = await second.query(`SELECT count(*)::int AS n FROM ${table}`);
expect('tx.commit.otherConnectionSeesBeforeAfter', [before.rows[0].n, after.rows[0].n], before.rows[0].n === 3 && after.rows[0].n === 4);
await client.query('BEGIN');
await client.query(`INSERT INTO ${table} (id, label, embedding) VALUES ($1,$2,$3)`, [5, 'rolled-back', '[0,0,1]']);
await client.query('ROLLBACK');
const rolled = await second.query(`SELECT count(*)::int AS n FROM ${table}`);
expect('tx.rollback.count', rolled.rows[0].n, rolled.rows[0].n === 4);
await second.end();

// Error path: a failing statement surfaces a DatabaseError with the SQLSTATE.
try {
  await client.query(`INSERT INTO ${table} (id, label, embedding) VALUES (1, 'dup', '[0,0,0]')`);
  expect('error.uniqueViolation', 'no error thrown', false);
} catch (error) {
  const e = error as { code?: string; constructor: { name: string } };
  expect('error.uniqueViolation', { name: e.constructor.name, code: e.code }, e.code === '23505');
}

// Pool path (what an adapter would use).
const pool = new pg.Pool({ ...config, max: 2 });
const pooled = await Promise.all([pool.query('SELECT 1 AS n'), pool.query('SELECT 2 AS n'), pool.query('SELECT 3 AS n')]);
expect('pool.parallel', pooled.map((r) => r.rows[0].n), pooled.map((r) => r.rows[0].n).join() === '1,2,3');
await pool.end();

await client.query(`DROP TABLE ${table}`);
await client.end();
console.log(JSON.stringify(out, null, 1));
console.log(`G4.3 RESULT failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
