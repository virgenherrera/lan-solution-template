// E6 roles in one binary: build-db | server | load | health. See docs/evidence/r2-vector-eventloop.md.
import { Database } from 'bun:sqlite';
import http from 'node:http';
import { Worker } from 'node:worker_threads';
import { nearestNow, unitVector } from './scan.js';

const DIMS = 384;
const [role, ...args] = process.argv.slice(2);

function pct(sorted: number[], p: number): number {
  return sorted[
    Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  ]!;
}

function buildDb(file: string, n: number): void {
  const db = new Database(file, { create: true, strict: true });
  db.run('CREATE TABLE vectors (id INTEGER PRIMARY KEY, e BLOB NOT NULL)');
  const ins = db.query('INSERT INTO vectors (id, e) VALUES (?, ?)');
  db.run('BEGIN');
  for (let id = 1; id <= n; id++) {
    const v = unitVector(1000 + id, DIMS);
    ins.run(id, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  }
  db.run('COMMIT');
  db.close();
  console.log(`built ${file} rows=${n} dims=${DIMS}`);
}

async function server(
  variant: string,
  file: string,
  port: number,
): Promise<void> {
  // variants: v0 (scan on main thread), v1 (scan in one Worker), nc (v0 server, nobody searches), pc (v0 server + 200 ms busy loop every 1 s)
  let search: (seed: number, k: number) => Promise<unknown>;
  if (variant === 'v1') {
    const worker = new Worker(new URL('./scan-worker.ts', import.meta.url), {
      workerData: { file },
    });
    const pending = new Map<number, (hits: unknown) => void>();
    let next = 1;
    await new Promise<void>((resolve) => {
      worker.on(
        'message',
        (m: { ready?: boolean; id?: number; hits?: unknown }) => {
          if (m.ready) resolve();
          else (pending.get(m.id!)!(m.hits), pending.delete(m.id!));
        },
      );
    });
    search = (seed, k) =>
      new Promise((resolve) => {
        const id = next++;
        pending.set(id, resolve);
        worker.postMessage({ id, seed, k });
      });
  } else {
    const db = new Database(file, { readonly: true, strict: true });
    search = async (seed, k) => nearestNow(db, unitVector(seed, DIMS), k);
  }
  await search(1, 10); // warm-up scan before listening
  if (variant === 'pc') {
    setInterval(() => {
      const end = performance.now() + 200;
      while (performance.now() < end);
    }, 1000);
  }
  http
    .createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      if (url.pathname === '/health') {
        res.end('ok');
      } else if (url.pathname === '/search') {
        void search(Number(url.searchParams.get('q')), 10).then((hits) =>
          res.end(JSON.stringify(hits)),
        );
      } else {
        res.statusCode = 404;
        res.end();
      }
    })
    .listen(port, '127.0.0.1', () => console.log('ready'));
}

function get(agent: http.Agent, port: number, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path, agent }, (res) => {
        res.resume();
        res.on('end', resolve);
      })
      .on('error', reject);
  });
}

// load <port> <startAtEpochMs> <durationMs>: 4 concurrent search loops, counts completions inside the window.
async function load(
  port: number,
  startAt: number,
  durationMs: number,
): Promise<void> {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  const endAt = startAt + durationMs;
  const lat: number[] = [];
  let n = 0;
  let errors = 0;
  await Promise.all(
    [0, 1, 2, 3].map(async (w) => {
      for (let q = w; Date.now() < endAt; q += 4) {
        const t0 = performance.now();
        try {
          await get(agent, port, `/search?q=${q}`);
        } catch {
          errors++;
          continue;
        }
        const done = Date.now();
        if (done >= startAt && done <= endAt) {
          n++;
          lat.push(performance.now() - t0);
        }
      }
    }),
  );
  lat.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      role: 'load',
      searches: n,
      errors,
      searches_per_s: +(n / (durationMs / 1000)).toFixed(2),
      search_p50_ms: n ? +pct(lat, 50).toFixed(1) : null,
      search_p95_ms: n ? +pct(lat, 95).toFixed(1) : null,
    }),
  );
  process.exit(0);
}

// health <port> <startAtEpochMs> <durationMs>: GET /health every 50 ms on a fixed schedule (requests may overlap, so a stall is not hidden).
async function health(
  port: number,
  startAt: number,
  durationMs: number,
): Promise<void> {
  const agent = new http.Agent({ keepAlive: true });
  const lat: number[] = [];
  const jobs: Promise<void>[] = [];
  const base = performance.now() + (startAt - Date.now());
  for (let i = 0; i * 50 < durationMs; i++) {
    const wait = base + i * 50 - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const t0 = performance.now();
    jobs.push(
      get(agent, port, '/health').then(
        () => void lat.push(performance.now() - t0),
      ),
    );
  }
  await Promise.all(jobs);
  lat.sort((a, b) => a - b);
  const r = (x: number): number => +x.toFixed(2);
  console.log(
    JSON.stringify({
      role: 'health',
      n: lat.length,
      p50_ms: r(pct(lat, 50)),
      p95_ms: r(pct(lat, 95)),
      p99_ms: r(pct(lat, 99)),
      max_ms: r(lat.at(-1)!),
    }),
  );
  process.exit(0);
}

if (role === 'build-db') buildDb(args[0]!, Number(args[1]));
else if (role === 'server') await server(args[0]!, args[1]!, Number(args[2]));
else if (role === 'load')
  await load(Number(args[0]), Number(args[1]), Number(args[2]));
else if (role === 'health')
  await health(Number(args[0]), Number(args[1]), Number(args[2]));
else
  throw new Error(
    'usage: e6 build-db <file> <n> | server <v0|v1|nc|pc> <file> <port> | load|health <port> <startAt> <ms>',
  );
