// E4 program. Loaded by the r1 runtime binary as the `extension-host` service bundle (the r1 runtime only knows the roles
// gateway|extension-host|migrate and takes no other argument), so the mode comes from the environment: E4_MODE.
// Modes: http, bun, cluster, proxy (distribution servers), client (load + PSS), sqlite-setup, sqlite-writer, sqlite-check.
import cluster from 'node:cluster';
import { createServer as createHttp } from 'node:http';
import { createConnection, createServer as createTcp } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { Database } from 'bun:sqlite';

const env = (name: string, fallback = ''): string =>
  process.env[name] ?? fallback;
const mode = env('E4_MODE');
const port = Number(env('E4_PORT', '3000'));
const id = env('E4_ID', mode);
const ka = env('E4_KA') === '1'; // keep-alive servers: no `connection: close` header
const body = (who: string): string =>
  JSON.stringify({ id: who, pid: process.pid });

function log(line: string): void {
  process.stdout.write(`${line}\n`);
}

function errText(error: unknown): string {
  const e = error as { code?: string; message?: string };
  return `${e.code ?? 'no-code'}: ${e.message ?? String(error)}`;
}

function serveHttp(who: string): void {
  const reusePort = env('E4_REUSE') === '1';
  const server = createHttp((_req, res) => {
    const text = body(who);
    res.writeHead(200, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(text),
      ...(ka ? {} : { connection: 'close' }),
    });
    res.end(text);
  });
  server.on('error', (error) => log(`error ${who} ${errText(error)}`));
  server.listen({ port, host: '127.0.0.1', reusePort }, () =>
    log(
      `listening ${who} pid=${process.pid} port=${port} reusePort=${reusePort}`,
    ),
  );
}

function serveBun(): void {
  try {
    Bun.serve({
      port,
      hostname: '127.0.0.1',
      reusePort: true,
      fetch: () =>
        new Response(body(id), ka ? {} : { headers: { connection: 'close' } }),
    });
    log(`listening ${id} pid=${process.pid} port=${port} reusePort=true`);
  } catch (error) {
    log(`error ${id} ${errText(error)}`);
  }
}

function runCluster(): void {
  const workers = 2;
  if (cluster.isPrimary) {
    let up = 0;
    for (let i = 0; i < workers; i++) cluster.fork();
    cluster.on('listening', (worker) => {
      log(`worker id=${worker.id} pid=${worker.process.pid} listening`);
      if (++up === workers) log(`listening primary pid=${process.pid}`);
    });
    cluster.on('exit', (worker, code, signal) =>
      log(`worker id=${worker.id} exit code=${code} signal=${signal}`),
    );
    return;
  }
  serveHttp(`w${cluster.worker?.id ?? 0}`);
}

function runProxy(): void {
  const backends = env('E4_BACKENDS').split(',').map(Number);
  let next = 0;
  const server = createTcp((client) => {
    const target = backends[next++ % backends.length]!;
    const upstream = createConnection({ port: target, host: '127.0.0.1' });
    client.pipe(upstream);
    upstream.pipe(client);
    const drop = (): void => {
      client.destroy();
      upstream.destroy();
    };
    client.on('error', drop);
    upstream.on('error', drop);
    client.on('close', drop);
    upstream.on('close', drop);
  });
  server.on('error', (error) => log(`error proxy ${errText(error)}`));
  server.listen({ port, host: '127.0.0.1' }, () =>
    log(
      `listening proxy pid=${process.pid} port=${port} backends=${backends.join(',')}`,
    ),
  );
}

function request(): Promise<{ id: string; pid: number } | string> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    const chunks: Buffer[] = [];
    let done = false;
    const finish = (value: { id: string; pid: number } | string): void => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(10000, () => finish('timeout'));
    socket.on('error', (error) => finish(errText(error)));
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString();
      const head = text.split('\r\n', 1)[0] ?? '';
      const json = text.split('\r\n\r\n')[1];
      if (!head.includes(' 200 ') || json === undefined)
        return finish(`bad reply: ${JSON.stringify(text.slice(0, 80))}`);
      try {
        finish(JSON.parse(json) as { id: string; pid: number });
      } catch {
        finish(`bad body: ${JSON.stringify(json.slice(0, 80))}`);
      }
    });
    socket.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
  });
}

function pssOf(pid: number): number | null {
  try {
    const m = /^Pss:\s+(\d+)/m.exec(
      readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'),
    );
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

function runtimeProcesses(): { pid: number; label: string }[] {
  const out: { pid: number; label: string }[] = [];
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
    try {
      const cmd = readFileSync(`/proc/${entry}/cmdline`, 'utf8');
      if (!cmd.startsWith('/w/runtime')) continue;
      const environ = readFileSync(`/proc/${entry}/environ`, 'utf8').split(
        '\0',
      );
      const mine =
        environ.find((v) => v.startsWith('E4_MODE='))?.slice(8) ?? '?';
      const who = environ.find((v) => v.startsWith('E4_ID='))?.slice(6) ?? '';
      out.push({ pid: Number(entry), label: `${mine}${who ? `:${who}` : ''}` });
    } catch {
      // process gone while scanning
    }
  }
  return out;
}

async function runClient(): Promise<void> {
  const total = Number(env('E4_N', '1000'));
  const concurrency = Number(env('E4_C', '8'));
  const counts: Record<string, number> = {};
  const errors: Record<string, number> = {};
  const pids: Record<string, number> = {};
  let sent = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (sent < total) {
        sent++;
        const r = await request();
        if (typeof r === 'string') errors[r] = (errors[r] ?? 0) + 1;
        else {
          counts[r.id] = (counts[r.id] ?? 0) + 1;
          pids[r.id] = r.pid;
        }
      }
    }),
  );
  const wall_ms = Math.round(performance.now() - started);
  const processes = runtimeProcesses().map((p) => ({
    ...p,
    pss_kb: pssOf(p.pid),
  }));
  log(
    `RESULT ${JSON.stringify({ bun: Bun.version, phase: env('E4_PHASE'), total, concurrency, counts, errors, pids, wall_ms, processes })}`,
  );
}

// Keep-alive client: <conns> persistent connections, connection i sends perConn(i) sequential requests on its socket.
function kaConnection(n: number): Promise<{ ids: string[]; errors: string[] }> {
  return new Promise((resolve) => {
    const ids: string[] = [];
    const errors: string[] = [];
    let buf = Buffer.alloc(0);
    let done = false;
    const socket = createConnection({ port, host: '127.0.0.1' });
    const finish = (): void => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ids, errors });
    };
    const fail = (why: string): void => {
      errors.push(why);
      finish();
    };
    const send = (): void => {
      socket.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n');
    };
    socket.setTimeout(10000, () => fail('timeout'));
    socket.on('error', (error) => fail(errText(error)));
    socket.on('close', () => {
      if (ids.length + errors.length < n) errors.push('closed early');
      finish();
    });
    socket.on('connect', send);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const head = buf.indexOf('\r\n\r\n');
        if (head < 0) return;
        const text = buf.subarray(0, head).toString();
        const m = /content-length: (\d+)/i.exec(text);
        const len = m ? Number(m[1]) : 0;
        if (buf.length < head + 4 + len) return;
        const json = buf.subarray(head + 4, head + 4 + len).toString();
        buf = buf.subarray(head + 4 + len);
        if (!text.includes(' 200 '))
          return fail(`bad reply: ${text.slice(0, 60)}`);
        ids.push((JSON.parse(json) as { id: string }).id);
        if (ids.length === n) return finish();
        send();
      }
    });
  });
}

async function runClientKa(): Promise<void> {
  const total = Number(env('E4_N', '1000'));
  const conns = Number(env('E4_CONNS', '8'));
  const started = performance.now();
  const results = await Promise.all(
    Array.from({ length: conns }, (_, i) =>
      kaConnection(Math.floor(total / conns) + (i < total % conns ? 1 : 0)),
    ),
  );
  const wall_ms = Math.round(performance.now() - started);
  const counts: Record<string, number> = {};
  const errors: Record<string, number> = {};
  const perConn = results.map((r) => {
    const own: Record<string, number> = {};
    for (const id of r.ids) {
      own[id] = (own[id] ?? 0) + 1;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    for (const e of r.errors) errors[e] = (errors[e] ?? 0) + 1;
    return own;
  });
  // distinct instances each connection saw (a persistent connection should see exactly one)
  const processes = runtimeProcesses().map((p) => ({
    ...p,
    pss_kb: pssOf(p.pid),
  }));
  log(
    `RESULT ${JSON.stringify({ bun: Bun.version, phase: env('E4_PHASE'), total, conns, counts, errors, perConn, wall_ms, processes })}`,
  );
}

const openDb = (file: string, create: boolean): Database => {
  // Same open sequence as apps/api-gateway/src/db/sqlite/sqlite.adapter.ts:18-20.
  const db = new Database(file, { create, strict: true });
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA foreign_keys = ON');
  return db;
};

function sqliteSetup(): void {
  const db = openDb(env('E4_DB'), true);
  if (env('E4_WAL') === '1') db.run('PRAGMA journal_mode = WAL');
  db.run(
    'CREATE TABLE t (id INTEGER PRIMARY KEY, proc TEXT NOT NULL, seq INTEGER NOT NULL, payload TEXT NOT NULL)',
  );
  const mode = (
    db.query('PRAGMA journal_mode').get() as { journal_mode: string }
  ).journal_mode;
  const timeout = (db.query('PRAGMA busy_timeout').get() as { timeout: number })
    .timeout;
  log(
    `SETUP ${JSON.stringify({ db: env('E4_DB'), journal_mode: mode, busy_timeout: timeout })}`,
  );
  db.close();
}

async function sqliteWriter(): Promise<void> {
  const rows = Number(env('E4_N', '1000'));
  const db = openDb(env('E4_DB'), false);
  const insert = db.query(
    'INSERT INTO t (proc, seq, payload) VALUES (?, ?, ?)',
  );
  const startAt = Number(env('E4_START'));
  while (Date.now() < startAt) await Bun.sleep(1);
  const t0 = Date.now();
  const errors: Record<string, number> = {};
  let first = '';
  let ok = 0;
  for (let seq = 1; seq <= rows; seq++) {
    // Same statement order as SqliteAdapter.transaction (sqlite.adapter.ts:110-120): BEGIN IMMEDIATE, work, COMMIT, else ROLLBACK.
    try {
      db.run('BEGIN IMMEDIATE');
      try {
        insert.run(id, seq, 'x'.repeat(64));
        db.run('COMMIT');
        ok++;
      } catch (error) {
        db.run('ROLLBACK');
        throw error;
      }
    } catch (error) {
      const key = errText(error);
      errors[key] = (errors[key] ?? 0) + 1;
      if (first === '') first = key;
    }
  }
  const t1 = Date.now();
  log(
    `WRITER ${JSON.stringify({ id, pid: process.pid, ok, errors, t_start: t0, t_end: t1, wall_ms: t1 - t0 })}`,
  );
  db.close();
}

function sqliteCheck(): void {
  const db = openDb(env('E4_DB'), false);
  const integrity = db.query('PRAGMA integrity_check').all();
  const count = (db.query('SELECT count(*) AS n FROM t').get() as { n: number })
    .n;
  const perProc = db
    .query(
      'SELECT proc, count(*) AS n, count(DISTINCT seq) AS d, min(seq) AS lo, max(seq) AS hi FROM t GROUP BY proc ORDER BY proc',
    )
    .all();
  // Read check: scan every row through the public query path and compare with what was written.
  const rows = db.query('SELECT proc, seq FROM t ORDER BY id').all() as {
    proc: string;
    seq: number;
  }[];
  const seen = new Set(rows.map((r) => `${r.proc}/${r.seq}`));
  const mode = (
    db.query('PRAGMA journal_mode').get() as { journal_mode: string }
  ).journal_mode;
  log(
    `CHECK ${JSON.stringify({ journal_mode: mode, integrity, count, distinct_proc_seq: seen.size, perProc })}`,
  );
  db.close();
}

switch (mode) {
  case 'http':
    serveHttp(id);
    break;
  case 'bun':
    serveBun();
    break;
  case 'cluster':
    runCluster();
    break;
  case 'proxy':
    runProxy();
    break;
  case 'client-ka':
    await runClientKa();
    process.exit(0);
    break;
  case 'client':
    await runClient();
    process.exit(0);
    break;
  case 'sqlite-setup':
    sqliteSetup();
    process.exit(0);
    break;
  case 'sqlite-writer':
    await sqliteWriter();
    process.exit(0);
    break;
  case 'sqlite-check':
    sqliteCheck();
    process.exit(0);
    break;
  default:
    log(`unknown E4_MODE=${mode}`);
    process.exit(2);
}
