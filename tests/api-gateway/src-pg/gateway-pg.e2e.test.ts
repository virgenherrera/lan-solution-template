// Black-box E2E of the compiled binary against a real PostgreSQL + pgvector container (`api-gateway-e2e:e2e-pg`).
// Docker unavailable = the suite fails loudly. Only the explicit env flag LAN_E2E_SKIP_PG=1 skips it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { type AddressInfo, type Server, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const binary = resolve(import.meta.dir, '../../../dist/api-gateway');
// Random suffix: a stale or foreign container with the same name is never touched.
const CONTAINER = `lan-e2e-pg-${randomUUID().slice(0, 8)}`;
const adminPassword = randomUUID();
const skip = process.env['LAN_E2E_SKIP_PG'] === '1';
const t = skip ? test.skip : test;
const SLOW = 60_000;

// Returns `count` distinct free ports: every probe stays open until all are chosen, so no two can be equal.
async function freePorts(count: number): Promise<number[]> {
  const probes = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<Server>((done, fail) => {
          const probe = createServer();
          probe.once('error', fail);
          probe.listen(0, '127.0.0.1', () => done(probe));
        }),
    ),
  );
  const ports = probes.map((p) => (p.address() as AddressInfo).port);
  await Promise.all(
    probes.map((p) => new Promise<void>((done) => p.close(() => done()))),
  );
  return ports;
}

async function freePort(): Promise<number> {
  return (await freePorts(1))[0]!;
}

// Two distinct free ports, for an HTTP and an HTTPS listener.
async function twoFreePorts(): Promise<[number, number]> {
  const [first, second] = await freePorts(2);
  return [first!, second!];
}

// Ready means the redirect listener itself answered 308; a refused connection or any other answer is not the gateway.
async function redirectListenerReady(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' }).then(
    async (res) => {
      await res.body?.cancel();
      return res.status === 308;
    },
    () => false,
  );
}

async function docker(
  ...args: string[]
): Promise<{ code: number; out: string; err: string }> {
  const child = Bun.spawn(['docker', ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code: await child.exited, out: out.trim(), err: err.trim() };
}

let pgPort = 0;
let dbCounter = 0;
// Set only when this suite attempts to start CONTAINER; afterAll removes the container only then.
let started = false;

// SQL as the container superuser over the container's unix socket; returns unaligned, tuple-only output.
async function psql(db: string, sql: string): Promise<string> {
  const r = await docker(
    'exec',
    CONTAINER,
    'psql',
    '-U',
    'postgres',
    '-d',
    db,
    '-v',
    'ON_ERROR_STOP=1',
    '-tAc',
    sql,
  );
  if (r.code !== 0) throw new Error(`psql failed: ${r.err}`);
  return r.out;
}

async function newDb(): Promise<string> {
  dbCounter += 1;
  const name = `t${dbCounter}_${Date.now()}`;
  await psql('postgres', `CREATE DATABASE ${name}`);
  return name;
}

beforeAll(async () => {
  if (skip) return;
  const info = await docker('info');
  if (info.code !== 0)
    throw new Error(
      `docker is unavailable, the pg suite cannot run: ${info.err}`,
    );
  pgPort = await freePort();
  started = true;
  const run = await docker(
    'run',
    '-d',
    '--name',
    CONTAINER,
    '--label',
    'lan-e2e',
    '-e',
    `POSTGRES_PASSWORD=${adminPassword}`,
    '-p',
    `127.0.0.1:${pgPort}:5432`,
    'pgvector/pgvector:pg17',
  );
  if (run.code !== 0)
    throw new Error(`cannot start the pg container: ${run.err}`);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    // -h 127.0.0.1 only answers once the final server (not the init-time one) listens on TCP.
    const ready = await docker(
      'exec',
      CONTAINER,
      'pg_isready',
      '-h',
      '127.0.0.1',
      '-U',
      'postgres',
    );
    if (ready.code === 0) return;
    await Bun.sleep(500);
  }
  throw new Error('the pg container never became ready');
}, 120_000);

afterAll(async () => {
  if (skip || !started) return;
  await docker('rm', '-f', CONTAINER);
}, 60_000);

const supervisorDefaults = {
  readyTimeoutMs: 30000,
  restartBackoffBaseMs: 50,
  restartWindowMs: 300000,
  maxRestarts: 5,
  stableResetMs: 60000,
  stopGraceMs: 5000,
  certCheckIntervalMs: 86400000,
};

interface Base {
  dir: string;
  port: number;
  httpsPort: number;
}

interface PgOptions {
  user?: string;
  password?: string;
  passwordMode?: number;
  database: string;
}

// Fresh base: binary, config (engine pg) and the password file under data/ (0700 dir).
async function makePgBase(options: PgOptions): Promise<Base> {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'gateway-pg-e2e-'));
  await copyFile(binary, join(dir, 'api-gateway'));
  await chmod(join(dir, 'api-gateway'), 0o755);
  const [port, httpsPort] = await twoFreePorts();
  await mkdir(join(dir, 'config'));
  await mkdir(join(dir, 'data'), { mode: 0o700 });
  await writeFile(
    join(dir, 'config', 'config.json'),
    JSON.stringify({
      net: { bind: '127.0.0.1', httpPort: port, httpsPort },
      tls: { extraNames: [] },
      db: {
        engine: 'pg',
        host: '127.0.0.1',
        port: pgPort,
        database: options.database,
        user: options.user ?? 'postgres',
        passwordFile: 'pg-password',
      },
      supervisor: supervisorDefaults,
    }),
  );
  const file = join(dir, 'data', 'pg-password');
  await writeFile(file, `${options.password ?? adminPassword}\n`);
  await chmod(file, options.passwordMode ?? 0o600);
  return { dir, port, httpsPort };
}

// Same layout on SQLite, for the parity test.
async function makeSqliteBase(): Promise<Base> {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'gateway-pg-e2e-'));
  await copyFile(binary, join(dir, 'api-gateway'));
  await chmod(join(dir, 'api-gateway'), 0o755);
  const [port, httpsPort] = await twoFreePorts();
  await mkdir(join(dir, 'config'));
  await writeFile(
    join(dir, 'config', 'config.json'),
    JSON.stringify({
      net: { bind: '127.0.0.1', httpPort: port, httpsPort },
      tls: { extraNames: [] },
      db: { engine: 'sqlite', file: 'app.sqlite' },
      supervisor: supervisorDefaults,
    }),
  );
  return { dir, port, httpsPort };
}

const caPath = (dir: string) => join(dir, 'certs', ['ca', 'crt'].join('.'));
const spawnEnv = ['/usr/bin/env', '-i'];

async function waitReady(child: Bun.Subprocess, port: number): Promise<void> {
  // The redirect listener starts after the HTTPS one, so its 308 means both are up.
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null)
      throw new Error(`gateway exited early with code ${child.exitCode}`);
    const up = await redirectListenerReady(port);
    if (up) return;
    await Bun.sleep(100);
  }
  throw new Error('gateway never answered');
}

type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

// Starts the binary (supervisor mode, as shipped), runs `act`, stops it.
async function runGateway<T>(
  base: Base,
  act: (get: Fetcher) => Promise<T>,
): Promise<T> {
  const cwd = await mkdtemp(
    join(await realpath(tmpdir()), 'gateway-pg-e2e-cwd-'),
  );
  const child = Bun.spawn([...spawnEnv, join(base.dir, 'api-gateway')], {
    cwd,
    stdin: 'pipe',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  try {
    await waitReady(child, base.port);
    const ca = await Bun.file(caPath(base.dir)).text();
    const get: Fetcher = (path, init = {}) =>
      fetch(`https://127.0.0.1:${base.httpsPort}${path}`, {
        ...init,
        tls: { ca },
      } as RequestInit);
    return await act(get);
  } finally {
    child.kill();
    await child.exited;
    await rm(cwd, { recursive: true, force: true });
  }
}

// Runs the binary expecting it to end by itself; returns exit code, stderr and whether the HTTP port answered.
async function startupFailure(base: Base) {
  const child = Bun.spawn([...spawnEnv, join(base.dir, 'api-gateway')], {
    cwd: base.dir,
    stdout: 'ignore',
    stderr: 'pipe',
  });
  try {
    const code = await Promise.race([
      child.exited,
      Bun.sleep(30_000).then(() => 'timeout' as const),
    ]);
    const stderr =
      code === 'timeout' ? '' : await new Response(child.stderr).text();
    const reachable = await fetch(
      `http://127.0.0.1:${base.port}/api/health`,
    ).then(
      () => true,
      () => false,
    );
    return { code, stderr, reachable };
  } finally {
    child.kill();
    await child.exited;
  }
}

const post = (get: Fetcher, body: unknown) =>
  get('/api/vectors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

type Hits = { results: { id: number; score: number }[] };

t(
  'boots on pg, applies the migration once and not again on the second boot',
  async () => {
    const database = await newDb();
    const base = await makePgBase({ database });
    try {
      const health = await runGateway(base, async (get) =>
        (await get('/api/health?db=1')).json(),
      );
      const first = await psql(
        database,
        'SELECT version, name, applied_at FROM schema_migrations ORDER BY version',
      );
      await runGateway(base, async () => {});
      const second = await psql(
        database,
        'SELECT version, name, applied_at FROM schema_migrations ORDER BY version',
      );
      const extension = await psql(
        database,
        "SELECT extname FROM pg_extension WHERE extname = 'vector'",
      );
      expect(health).toEqual({ status: 'ok', db: 'ok' });
      expect(first).toStartWith('1|0001_init.sql|');
      expect(first.split('\n')).toHaveLength(1);
      expect(second).toBe(first);
      expect(extension).toBe('vector');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'two supervisors started together on an empty database apply each migration exactly once',
  async () => {
    const database = await newDb();
    const bases = await Promise.all([
      makePgBase({ database }),
      makePgBase({ database }),
    ]);
    const children = bases.map((b) =>
      Bun.spawn([...spawnEnv, join(b.dir, 'api-gateway')], {
        cwd: b.dir,
        stdin: 'pipe',
        stdout: 'ignore',
        stderr: 'ignore',
      }),
    );
    try {
      const outcomes = await Promise.allSettled(
        children.map((c, i) => waitReady(c, bases[i]!.port)),
      );
      const rows = await psql(
        database,
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      const codes = children.map((c) => c.exitCode);
      expect(outcomes.map((o) => o.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(codes).toEqual([null, null]);
      expect(rows).toBe('1');
    } finally {
      for (const c of children) c.kill();
      await Promise.all(children.map((c) => c.exited));
      await Promise.all(
        bases.map((b) => rm(b.dir, { recursive: true, force: true })),
      );
    }
  },
  SLOW,
);

t(
  'the same vectors give the same ordering and similarity on pg and on SQLite',
  async () => {
    const data: [number, number[]][] = [
      [1, [1, 0, 0]],
      [2, [0, 1, 0]],
      [3, [0.9, 0.1, 0]],
      [4, [3, 4, 5]],
      [5, [-1, 2, -3]],
      [6, [0.2, 0.2, 0.9]],
      [7, [100, 1, 0]],
    ];
    const queries = ['0.9,0.1,0&k=7', '1,1,1&k=3', '-1,2,-3&k=5', '0,0,5&k=2'];
    const database = await newDb();
    const pgBase = await makePgBase({ database });
    const sqliteBase = await makeSqliteBase();
    const collect = (base: Base) =>
      runGateway(base, async (get) => {
        for (const [id, embedding] of data)
          expect((await post(get, { id, embedding })).status).toBe(201);
        return Promise.all(
          queries.map(
            async (q) =>
              (await (await get(`/api/vectors/nearest?q=${q}`)).json()) as Hits,
          ),
        );
      });
    try {
      const onPg = await collect(pgBase);
      const onSqlite = await collect(sqliteBase);
      expect(onPg.map((h) => h.results.map((r) => r.id))).toEqual(
        onSqlite.map((h) => h.results.map((r) => r.id)),
      );
      onPg.forEach((hits, q) =>
        hits.results.forEach((r, i) =>
          expect(
            Math.abs(r.score - onSqlite[q]!.results[i]!.score),
          ).toBeLessThan(1e-6),
        ),
      );
      expect(onPg[0]!.results[0]!.id).toBe(3);
      expect(onPg[0]!.results[0]!.score).toBeCloseTo(1, 5);
      expect(onPg[0]!.results).toHaveLength(7);
    } finally {
      await Promise.all(
        [pgBase, sqliteBase].map((b) =>
          rm(b.dir, { recursive: true, force: true }),
        ),
      );
    }
  },
  SLOW,
);

t(
  'a wrong password exits 70 with one db line, never listens and never echoes the password',
  async () => {
    const database = await newDb();
    const wrong = `wrong-${randomUUID()}`;
    const base = await makePgBase({ database, password: wrong });
    try {
      const { code, stderr, reachable } = await startupFailure(base);
      expect(code).toBe(70);
      expect(stderr).toStartWith('db: ');
      expect(stderr.trim().split('\n')).toHaveLength(1);
      expect(stderr).not.toContain(wrong);
      expect(reachable).toBe(false);
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'a passwordFile with a loose mode exits 78 before any connection and never listens',
  async () => {
    const database = await newDb();
    const base = await makePgBase({ database, passwordMode: 0o644 });
    try {
      const { code, stderr, reachable } = await startupFailure(base);
      const applied = await psql(
        database,
        "SELECT to_regclass('schema_migrations') IS NOT NULL",
      );
      expect(code).toBe(78);
      expect(stderr).toStartWith('config: ');
      expect(stderr).toContain(
        'db.passwordFile mode must be 0600 (found 0644)',
      );
      expect(stderr).not.toContain(adminPassword);
      expect(reachable).toBe(false);
      expect(applied).toBe('f');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'a role that cannot create the vector extension exits 70 with a db line naming it',
  async () => {
    const database = await newDb();
    const plainPassword = randomUUID();
    const role = `plain_${dbCounter}`;
    await psql(
      'postgres',
      `CREATE ROLE ${role} LOGIN PASSWORD '${plainPassword}'`,
    );
    await psql('postgres', `REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await psql('postgres', `GRANT CONNECT ON DATABASE ${database} TO ${role}`);
    const base = await makePgBase({
      database,
      user: role,
      password: plainPassword,
    });
    try {
      const { code, stderr, reachable } = await startupFailure(base);
      const extension = await psql(
        database,
        "SELECT count(*) FROM pg_extension WHERE extname = 'vector'",
      );
      expect(code).toBe(70);
      expect(stderr).toStartWith('db: cannot create the pgvector extension');
      expect(stderr.trim().split('\n')).toHaveLength(1);
      expect(reachable).toBe(false);
      expect(extension).toBe('0');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'a tampered applied checksum exits 70 with a db line and never listens',
  async () => {
    const database = await newDb();
    const base = await makePgBase({ database });
    try {
      await runGateway(base, async () => {});
      await psql(
        database,
        "UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1",
      );
      const { code, stderr, reachable } = await startupFailure(base);
      const checksum = await psql(
        database,
        'SELECT checksum FROM schema_migrations WHERE version = 1',
      );
      expect(code).toBe(70);
      expect(stderr).toStartWith('db: ');
      expect(stderr).toContain('checksum differs');
      expect(stderr.trim().split('\n')).toHaveLength(1);
      expect(reachable).toBe(false);
      expect(checksum).toBe('tampered');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'inserted vectors persist across a restart and are found nearest',
  async () => {
    const database = await newDb();
    const base = await makePgBase({ database });
    try {
      const inserted = await runGateway(base, async (get) => [
        (await post(get, { id: 1, embedding: [1, 0, 0] })).status,
        (await post(get, { id: 2, embedding: [0, 1, 0] })).status,
      ]);
      const res = await runGateway(base, (get) =>
        get('/api/vectors/nearest?q=0.9,0.1,0&k=2'),
      );
      const body = (await res.json()) as Hits;
      const stored = await psql(
        database,
        'SELECT id, vector_dims(e) FROM vectors ORDER BY id',
      );
      expect(inserted).toEqual([201, 201]);
      expect(res.status).toBe(200);
      expect(body.results.map((r) => r.id)).toEqual([1, 2]);
      expect(body.results[0]!.score).toBeCloseTo(0.99388, 4);
      expect(stored).toBe('1|3\n2|3');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);

t(
  'a rejected insert answers 400 or 409 and leaves the stored rows unchanged',
  async () => {
    const database = await newDb();
    const base = await makePgBase({ database });
    try {
      const statuses = await runGateway(base, async (get) => [
        (await post(get, { id: 1, embedding: [1, 2, 3] })).status,
        (await post(get, { id: 'x', embedding: [1, 2, 3] })).status,
        (await post(get, { id: 2, embedding: [0, 0, 0] })).status,
        (await post(get, { id: 2, embedding: [1, 2] })).status,
        (await post(get, { id: 1, embedding: [3, 2, 1] })).status,
        (await get('/api/vectors/nearest?q=1,2&k=1')).status,
      ]);
      const stored = await psql(
        database,
        "SELECT id || ':' || e FROM vectors ORDER BY id",
      );
      expect(statuses).toEqual([201, 400, 400, 400, 409, 400]);
      expect(stored).toBe('1:[1,2,3]');
    } finally {
      await rm(base.dir, { recursive: true, force: true });
    }
  },
  SLOW,
);
