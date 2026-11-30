import { Database } from 'bun:sqlite';
import { X509Certificate, createHash } from 'node:crypto';
import { expect, test } from 'bun:test';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import { type AddressInfo, type Server, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const binary = resolve(import.meta.dir, '../../../dist/api-gateway');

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

// Copies the binary into a fresh base dir; `config` (when not null) becomes <base>/config/config.json.
async function makeBase(config: string | null): Promise<string> {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'gateway-e2e-'));
  await copyFile(binary, join(base, 'api-gateway'));
  await chmod(join(base, 'api-gateway'), 0o755);
  if (config !== null) {
    await mkdir(join(base, 'config'));
    await writeFile(join(base, 'config', 'config.json'), config);
  }
  return base;
}

// Shrunken timings keep the restart tests fast; the shipped example carries the values of the old supervisor.
const supervisorDefaults = {
  readyTimeoutMs: 30000,
  restartBackoffBaseMs: 50,
  restartWindowMs: 300000,
  maxRestarts: 5,
  stableResetMs: 60000,
  stopGraceMs: 5000,
};

const netConfig = (
  port: number,
  extra: Record<string, unknown> = {},
  db: Record<string, unknown> = { engine: 'sqlite', file: 'app.sqlite' },
  tls: Record<string, unknown> = { extraNames: [] },
  supervisor: Record<string, unknown> = {},
) =>
  JSON.stringify({
    net: { bind: '127.0.0.1', httpPort: port, httpsPort: port + 1, ...extra },
    tls,
    db,
    supervisor: { ...supervisorDefaults, ...supervisor },
  });

// Fresh base with the binary and a valid config on two free ports.
async function makeGatewayBase(
  db?: Record<string, unknown>,
  tls?: Record<string, unknown>,
  supervisor?: Record<string, unknown>,
) {
  const dir = await makeBase(null);
  const [port, httpsPort] = await twoFreePorts();
  await mkdir(join(dir, 'config'));
  await writeFile(
    join(dir, 'config', 'config.json'),
    netConfig(port, { httpsPort }, db, tls, supervisor),
  );
  return { dir, port, httpsPort };
}

// Origins whose generated CA is trusted: fetch verifies against that CA only, verification is never disabled.
const trustedCa = new Map<string, string>();
function tfetch(url: string, init: RequestInit = {}): Promise<Response> {
  const ca = trustedCa.get(new URL(url).origin);
  return fetch(
    url,
    ca === undefined ? init : ({ ...init, tls: { ca } } as RequestInit),
  );
}

const caPath = (dir: string) => join(dir, 'certs', ['ca', 'crt'].join('.'));
const leafPath = (dir: string) => join(dir, 'certs', ['leaf', 'crt'].join('.'));
const keyPaths = (dir: string) =>
  ['ca', 'leaf'].map((n) => join(dir, 'certs', `${n}.${'key'}`));

// Starts the binary in `dir` from an unrelated cwd with a minimal environment, runs `act` with the HTTPS base URL, stops it (no cleanup of `dir`).
async function runGateway<T>(
  dir: string,
  port: number,
  act: (base: string) => Promise<T>,
  env: string[] = [],
): Promise<T> {
  const cwd = await mkdtemp(join(tmpdir(), 'gateway-e2e-cwd-'));
  const child = Bun.spawn(
    ['/usr/bin/env', '-i', ...env, join(dir, 'api-gateway')],
    { cwd, stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' },
  );
  const { net } = JSON.parse(
    await Bun.file(join(dir, 'config', 'config.json')).text(),
  ) as { net: { httpsPort: number } };
  const base = `https://127.0.0.1:${net.httpsPort}`;
  try {
    // The redirect listener starts after the HTTPS one, so its 308 means both are up.
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
      if (child.exitCode !== null)
        throw new Error(`gateway exited early with code ${child.exitCode}`);
      ready = await redirectListenerReady(port);
      if (!ready) await Bun.sleep(100);
    }
    if (!ready)
      throw new Error(
        `gateway never answered 308 on port ${port} after 100 attempts`,
      );
    trustedCa.set(base, await Bun.file(caPath(dir)).text());
    return await act(base);
  } finally {
    trustedCa.delete(base);
    child.kill();
    await child.exited;
    await rm(cwd, { recursive: true, force: true });
  }
}

// Starts the copied binary with a valid config, runs `act`, always cleans up.
async function withGateway<T>(
  act: (base: string) => Promise<T>,
  env: string[] = [],
): Promise<T> {
  const { dir, port } = await makeGatewayBase();
  try {
    return await runGateway(dir, port, act, env);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Runs the binary with a given config file content (null = no file) and returns how it ended.
async function startupFailure(config: string | null, env: string[] = []) {
  const dir = await makeBase(config);
  const child = Bun.spawn(
    ['/usr/bin/env', '-i', ...env, join(dir, 'api-gateway')],
    { cwd: dir, stdout: 'ignore', stderr: 'pipe' },
  );
  try {
    const code = await Promise.race([
      child.exited,
      Bun.sleep(10000).then(() => 'timeout' as const),
    ]);
    const stderr =
      code === 'timeout' ? '' : await new Response(child.stderr).text();
    const exists = (n: string) =>
      stat(join(dir, n)).then(
        () => true,
        () => false,
      );
    return {
      dir,
      code,
      stderr,
      hasData: await exists('data'),
      hasConfig: await exists('config'),
    };
  } finally {
    child.kill();
    await child.exited;
    await rm(dir, { recursive: true, force: true });
  }
}

test('GET /api/health answers 200 with JSON status ok', async () => {
  const res = await withGateway((base) => tfetch(`${base}/api/health`));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('GET / serves the Angular index', async () => {
  const res = await withGateway((base) => tfetch(`${base}/`));
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(html).toContain('<app-root>');
});

test('a hashed JS asset named by the index is served as JavaScript', async () => {
  const res = await withGateway(async (base) => {
    const html = await (await tfetch(`${base}/`)).text();
    const src = /src="(main-[A-Za-z0-9]+\.js)"/.exec(html)?.[1];
    expect(src).toBeDefined();
    return tfetch(`${base}/${src}`);
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toContain('immutable');
});

test('a missing asset answers 404', async () => {
  const res = await withGateway((base) =>
    tfetch(`${base}/missing.js`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).not.toContain('text/html');
});

test('an unknown route with Accept text/html falls back to the index', async () => {
  const res = await withGateway((base) =>
    tfetch(`${base}/some/route`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('<app-root>');
});

test('GET /api/nope answers the Nest JSON 404', async () => {
  const res = await withGateway((base) =>
    tfetch(`${base}/api/nope`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.json()).toMatchObject({ statusCode: 404 });
});

test('ngsw.json is served with no-cache as valid JSON listing the index', async () => {
  const res = await withGateway((base) => tfetch(`${base}/ngsw.json`));
  const body = (await res.json()) as { index: string; assetGroups: unknown[] };
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(body.index).toBe('/index.html');
  expect(JSON.stringify(body)).toContain('/index.html');
});

test('the service worker script is served as JavaScript with no-cache', async () => {
  const res = await withGateway((base) => tfetch(`${base}/ngsw-worker.js`));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toBe('no-cache');
});

test('the manifest is served as a web manifest with no-cache and is linked by the index', async () => {
  const { html, res } = await withGateway(async (base) => ({
    html: await (await tfetch(`${base}/`)).text(),
    res: await tfetch(`${base}/manifest.webmanifest`),
  }));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain(
    'application/manifest+json',
  );
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(html).toContain('rel="manifest"');
});

test('an unknown /api path is never answered with the index', async () => {
  const res = await withGateway((base) =>
    tfetch(`${base}/api/ngsw.json`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).not.toContain('text/html');
  expect(res.headers.get('x-served-by')).toBeNull();
});

test('missing config exits 78, names the path on stderr and never listens', async () => {
  const port = await freePort();
  const { dir, code, stderr } = await startupFailure(null, [`PORT=${port}`]);
  const reachable = await fetch(`http://127.0.0.1:${port}/api/health`).then(
    () => true,
    () => false,
  );
  expect(code).toBe(78);
  expect(stderr).toStartWith(`config: ${join(dir, 'config', 'config.json')}: `);
  expect(stderr.trim().split('\n')).toHaveLength(1);
  expect(reachable).toBe(false);
});

test('a config with an unknown key exits 78', async () => {
  const { code, stderr } = await startupFailure(
    netConfig(await freePort(), { extra: true }),
  );
  expect(code).toBe(78);
  expect(stderr).toStartWith('config: ');
});

test('an httpPort out of range exits 78', async () => {
  const { code, stderr } = await startupFailure(netConfig(70000));
  expect(code).toBe(78);
  expect(stderr).toContain('net.httpPort');
});

test('a PORT env different from the config is ignored', async () => {
  const other = await freePort();
  const res = await withGateway(
    (base) => tfetch(`${base}/api/health`),
    [`PORT=${other}`],
  );
  const otherOpen = await fetch(`http://127.0.0.1:${other}/api/health`).then(
    () => true,
    () => false,
  );
  expect(res.status).toBe(200);
  expect(otherOpen).toBe(false);
});

// ---- Persistence (SQLite) ----

const post = (base: string, body: unknown) =>
  tfetch(`${base}/api/vectors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const migrationRows = (file: string) => {
  const db = new Database(file, { readonly: true });
  try {
    return db
      .query(
        'SELECT version, name, applied_at FROM schema_migrations ORDER BY version',
      )
      .all() as { version: number; name: string; applied_at: string }[];
  } finally {
    db.close();
  }
};

test('first boot creates data, logs and certs with mode 0700 and the database file, and never config', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    await runGateway(dir, port, async () => {});
    const modes = await Promise.all(
      ['data', 'logs', 'certs'].map(
        async (n) => (await stat(join(dir, n))).mode & 0o777,
      ),
    );
    const file = await stat(join(dir, 'data', 'app.sqlite'));
    expect(modes).toEqual([0o700, 0o700, 0o700]);
    expect(file.isFile()).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a missing config directory is not created by the boot', async () => {
  const { code, hasConfig } = await startupFailure(null);
  expect(code).toBe(78);
  expect(hasConfig).toBe(false);
});

test('a second boot applies no migration again', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    await runGateway(dir, port, async () => {});
    const first = migrationRows(join(dir, 'data', 'app.sqlite'));
    await runGateway(dir, port, async () => {});
    const second = migrationRows(join(dir, 'data', 'app.sqlite'));
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a tampered migration checksum exits 70 with a db line and never listens', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    await runGateway(dir, port, async () => {});
    const db = new Database(join(dir, 'data', 'app.sqlite'));
    db.run(
      "UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1",
    );
    db.close();
    const child = Bun.spawn(['/usr/bin/env', '-i', join(dir, 'api-gateway')], {
      cwd: dir,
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
      const reachable = await fetch(`http://127.0.0.1:${port}/api/health`).then(
        () => true,
        () => false,
      );
      expect(code).toBe(70);
      expect(stderr).toStartWith('db: ');
      expect(stderr.trim().split('\n')).toHaveLength(1);
      expect(reachable).toBe(false);
    } finally {
      child.kill();
      await child.exited;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a db.file with a separator exits 78 and creates no data dir', async () => {
  const { code, stderr, hasData } = await startupFailure(
    netConfig(await freePort(), {}, { engine: 'sqlite', file: '../x.sqlite' }),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('db.file');
  expect(hasData).toBe(false);
});

test('GET /api/health?db=1 answers ok for the database', async () => {
  const res = await withGateway((base) => tfetch(`${base}/api/health?db=1`));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok', db: 'ok' });
});

test('a vector inserted persists across a restart and is found nearest', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const inserted = await runGateway(dir, port, async (base) => {
      const a = await post(base, { id: 1, embedding: [1, 0, 0] });
      const b = await post(base, { id: 2, embedding: [0, 1, 0] });
      return [a.status, b.status];
    });
    const res = await runGateway(dir, port, (base) =>
      tfetch(`${base}/api/vectors/nearest?q=0.9,0.1,0&k=2`),
    );
    const body = (await res.json()) as {
      results: { id: number; score: number }[];
    };
    expect(inserted).toEqual([201, 201]);
    expect(res.status).toBe(200);
    expect(body.results.map((r) => r.id)).toEqual([1, 2]);
    expect(body.results[0]!.score).toBeCloseTo(0.99388, 4);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('nearest ranks by cosine without assuming unit length', async () => {
  const res = await withGateway(async (base) => {
    await post(base, { id: 1, embedding: [100, 0] });
    await post(base, { id: 2, embedding: [1, 1] });
    return tfetch(`${base}/api/vectors/nearest?q=0.1,0.1&k=1`);
  });
  const body = (await res.json()) as {
    results: { id: number; score: number }[];
  };
  expect(body.results.map((r) => r.id)).toEqual([2]);
  expect(body.results[0]!.score).toBeCloseTo(1, 5);
});

test.each([
  ['a non-numeric id', 400, { id: 'x', embedding: [1, 2, 3] }],
  ['an empty embedding', 400, { id: 2, embedding: [] }],
  ['a zero vector', 400, { id: 2, embedding: [0, 0, 0] }],
  ['a non-numeric component', 400, { id: 2, embedding: [1, 'a', 3] }],
  ['a dimension mismatch', 400, { id: 2, embedding: [1, 2] }],
  ['a duplicate id', 409, { id: 1, embedding: [3, 2, 1] }],
])(
  'a rejected insert (%s) answers %d and leaves stored data unchanged',
  async (_label, status, body) => {
    const { dir, port } = await makeGatewayBase();
    try {
      const actual = await runGateway(dir, port, async (base) => {
        // Arrange: one valid row is stored first.
        await post(base, { id: 1, embedding: [1, 2, 3] });
        // Act: the rejected insert.
        return (await post(base, body)).status;
      });
      const db = new Database(join(dir, 'data', 'app.sqlite'), {
        readonly: true,
      });
      const rows = db.query('SELECT id FROM vectors').all();
      db.close();
      // Assert: the status and the stored rows.
      expect(actual).toBe(status);
      expect(rows).toEqual([{ id: 1 }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test.each([
  ['no query', 'nearest'],
  ['a missing k', 'nearest?q=1,2,3'],
  ['k 0', 'nearest?q=1,2,3&k=0'],
  ['k 101', 'nearest?q=1,2,3&k=101'],
  ['a non-numeric k', 'nearest?q=1,2,3&k=abc'],
  ['a non-numeric q component', 'nearest?q=1,a,3&k=1'],
  ['a q of the wrong dimension', 'nearest?q=1,2&k=1'],
  ['a zero q vector', 'nearest?q=0,0,0&k=1'],
])('nearest answers 400 for %s', async (_label, query) => {
  const status = await withGateway(async (base) => {
    // Arrange: one stored row, so the 400 is about the query alone.
    await post(base, { id: 1, embedding: [1, 2, 3] });
    // Act: the bad query.
    return (await tfetch(`${base}/api/vectors/${query}`)).status;
  });
  // Assert.
  expect(status).toBe(400);
});

// ---- TLS and HTTPS gateway ----

// Runs `api-gateway --generate-certs` in `dir` with a minimal environment.
async function generateCerts(dir: string) {
  const child = Bun.spawn(
    ['/usr/bin/env', '-i', join(dir, 'api-gateway'), '--generate-certs'],
    { cwd: dir, stdout: 'pipe', stderr: 'pipe' },
  );
  try {
    const code = await Promise.race([
      child.exited,
      Bun.sleep(30_000).then(() => {
        throw new Error('--generate-certs did not exit within 30 s');
      }),
    ]);
    return {
      code,
      stdout: await new Response(child.stdout).text(),
      stderr: await new Response(child.stderr).text(),
    };
  } finally {
    child.kill();
    await child.exited;
  }
}

const mode = async (path: string) => (await stat(path)).mode & 0o777;
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

test('--generate-certs prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database', async () => {
  const { dir, port, httpsPort } = await makeGatewayBase();
  try {
    const run = await generateCerts(dir);
    const line = JSON.parse(run.stdout) as {
      caSha256: string;
      caCertPath: string;
    };
    const expected = createHash('sha256')
      .update(new X509Certificate(await Bun.file(caPath(dir)).text()).raw)
      .digest('hex');
    const listening = await Promise.all(
      [port, httpsPort].map((p) =>
        fetch(`http://127.0.0.1:${p}/`).then(
          () => true,
          () => false,
        ),
      ),
    );
    expect(run.code).toBe(0);
    expect(run.stdout.trim().split('\n')).toHaveLength(1);
    expect(line.caSha256).toBe(expected);
    expect(line.caCertPath).toBe(caPath(dir));
    expect(listening).toEqual([false, false]);
    expect(await exists(join(dir, 'data'))).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('--generate-certs writes the files with private keys 0600 and the directory 0700', async () => {
  const { dir } = await makeGatewayBase();
  try {
    await generateCerts(dir);
    const modes = await Promise.all(keyPaths(dir).map(mode));
    const certs = await Promise.all([caPath(dir), leafPath(dir)].map(exists));
    expect(await mode(join(dir, 'certs'))).toBe(0o700);
    expect(modes).toEqual([0o600, 0o600]);
    expect(certs).toEqual([true, true]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a second --generate-certs leaves the CA certificate byte-identical', async () => {
  const { dir } = await makeGatewayBase();
  try {
    await generateCerts(dir);
    const first = await Bun.file(caPath(dir)).bytes();
    const second = await generateCerts(dir);
    expect(second.code).toBe(0);
    expect(await Bun.file(caPath(dir)).bytes()).toEqual(first);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a changed extraNames reissues the leaf and keeps the CA', async () => {
  const { dir, port, httpsPort } = await makeGatewayBase();
  try {
    await generateCerts(dir);
    const ca = await Bun.file(caPath(dir)).bytes();
    const leaf = await Bun.file(leafPath(dir)).bytes();
    await writeFile(
      join(dir, 'config', 'config.json'),
      netConfig(port, { httpsPort }, undefined, { extraNames: ['box.lan'] }),
    );
    await generateCerts(dir);
    expect(await Bun.file(caPath(dir)).bytes()).toEqual(ca);
    expect(await Bun.file(leafPath(dir)).bytes()).not.toEqual(leaf);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('extraNames appear in the leaf SAN', async () => {
  const { dir } = await makeGatewayBase(undefined, {
    extraNames: ['gateway.lan', '10.1.2.3'],
  });
  try {
    await generateCerts(dir);
    const san = new X509Certificate(await Bun.file(leafPath(dir)).text())
      .subjectAltName;
    expect(san).toContain('DNS:gateway.lan');
    expect(san).toContain('IP Address:10.1.2.3');
    expect(san).toContain('DNS:localhost');
    expect(san).toContain('IP Address:127.0.0.1');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTPS /api/health answers 200 verified against the generated CA', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const res = await runGateway(dir, port, (base) =>
      tfetch(`${base}/api/health`),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTPS without the CA is refused', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const outcome = await runGateway(dir, port, (base) =>
      fetch(`${base}/api/health`).then(
        () => 'accepted',
        () => 'refused',
      ),
    );
    expect(outcome).toBe('refused');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the served leaf is issued and signed by the generated CA', async () => {
  const { dir } = await makeGatewayBase();
  try {
    await generateCerts(dir);
    const ca = new X509Certificate(await Bun.file(caPath(dir)).text());
    const leaf = new X509Certificate(await Bun.file(leafPath(dir)).text());
    expect(leaf.checkIssued(ca)).toBe(true);
    expect(leaf.verify(ca.publicKey)).toBe(true);
    expect(leaf.ca).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plain HTTP with an allowed Host answers 308 to the exact HTTPS location', async () => {
  const { dir, port, httpsPort } = await makeGatewayBase();
  try {
    const res = await runGateway(dir, port, () =>
      fetch(`http://127.0.0.1:${port}/some/route?x=1&y=2`, {
        redirect: 'manual',
      }),
    );
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe(
      `https://127.0.0.1:${httpsPort}/some/route?x=1&y=2`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('plain HTTP with an unknown Host answers 400 and never echoes it', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const res = await runGateway(dir, port, () =>
      fetch(`http://127.0.0.1:${port}/`, {
        redirect: 'manual',
        headers: { Host: 'evil.example' },
      }),
    );
    const body = await res.text();
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
    expect(body).not.toContain('evil.example');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('POST on plain HTTP answers 405', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const res = await runGateway(dir, port, () =>
      fetch(`http://127.0.0.1:${port}/api/vectors`, {
        method: 'POST',
        redirect: 'manual',
        body: '{}',
      }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('location')).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an httpsPort equal to httpPort exits 78', async () => {
  const port = await freePort();
  const { code, stderr } = await startupFailure(
    netConfig(port, { httpsPort: port }),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('net.httpsPort');
});

// ---- Supervisor and sidecar protocol ----

type Status = {
  kind: string;
  state: string;
  childPid?: number;
  restarts?: number;
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(check: () => boolean, ms = 15000): Promise<boolean> {
  for (let waited = 0; waited < ms; waited += 25) {
    if (check()) return true;
    await Bun.sleep(25);
  }
  return check();
}

// Starts the supervisor (no args) with stdin open, collects stdout lines and stderr, always stops it in `finally`.
async function withSupervisor<T>(
  supervisor: Record<string, unknown>,
  act: (sup: {
    dir: string;
    port: number;
    httpsPort: number;
    proc: ReturnType<typeof Bun.spawn>;
    lines: string[];
    statuses: () => Status[];
    stderr: () => string;
    childPids: () => number[];
  }) => Promise<T>,
  prepare: (ctx: {
    dir: string;
    port: number;
    httpsPort: number;
  }) => Promise<void | (() => void)> = async () => {},
): Promise<T> {
  const { dir, port, httpsPort } = await makeGatewayBase(
    undefined,
    undefined,
    supervisor,
  );
  const cleanup = await prepare({ dir, port, httpsPort });
  const cwd = await mkdtemp(join(tmpdir(), 'gateway-e2e-cwd-'));
  const proc = Bun.spawn(['/usr/bin/env', '-i', join(dir, 'api-gateway')], {
    cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const lines: string[] = [];
  let err = '';
  const pump = async (
    stream: ReadableStream<Uint8Array>,
    onText: (text: string) => void,
  ) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream)
      onText(decoder.decode(chunk, { stream: true }));
  };
  let pending = '';
  void pump(proc.stdout as ReadableStream<Uint8Array>, (text) => {
    pending += text;
    const parts = pending.split('\n');
    pending = parts.pop() ?? '';
    lines.push(...parts);
  });
  void pump(proc.stderr as ReadableStream<Uint8Array>, (text) => {
    err += text;
  });
  const statuses = () => lines.map((l) => JSON.parse(l) as Status);
  const childPids = () => [
    ...new Set(
      statuses().flatMap((s) => (s.childPid === undefined ? [] : [s.childPid])),
    ),
  ];
  try {
    return await act({
      dir,
      port,
      httpsPort,
      proc,
      lines,
      statuses,
      stderr: () => err,
      childPids,
    });
  } finally {
    trustedCa.delete(`https://127.0.0.1:${httpsPort}`);
    proc.kill();
    if (
      !(await Promise.race([
        proc.exited.then(() => true),
        Bun.sleep(8000).then(() => false),
      ]))
    )
      proc.kill('SIGKILL');
    await proc.exited;
    for (const pid of childPids()) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    if (typeof cleanup === 'function') cleanup();
    await rm(cwd, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
}

const runningCount = (statuses: () => Status[]) =>
  statuses().filter((s) => s.state === 'running').length;
const lastRunningPid = (statuses: () => Status[]) =>
  statuses()
    .filter((s) => s.state === 'running')
    .at(-1)!.childPid!;

async function trust(dir: string, httpsPort: number) {
  trustedCa.set(
    `https://127.0.0.1:${httpsPort}`,
    await Bun.file(caPath(dir)).text(),
  );
}

test('stdout carries only JSON status lines and the gateway answers as soon as the first running line is read', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ dir, httpsPort, lines, statuses }) => {
      const seen = await until(() => runningCount(statuses) >= 1);
      await trust(dir, httpsPort);
      const res = await tfetch(`https://127.0.0.1:${httpsPort}/api/health`);
      return { seen, res, lines: [...lines], statuses: statuses() };
    },
  );
  expect(outcome.seen).toBe(true);
  expect(outcome.res.status).toBe(200);
  expect(
    outcome.lines.every((l) => (JSON.parse(l) as Status).kind === 'status'),
  ).toBe(true);
  expect(outcome.statuses.map((s) => s.state)).toEqual(['starting', 'running']);
  expect(Number.isInteger(outcome.statuses[1]!.childPid)).toBe(true);
});

test('the supervisor itself never listens: only its child holds the ports', async () => {
  const holders = await withSupervisor({}, async ({ proc, statuses }) => {
    await until(() => runningCount(statuses) >= 1);
    const lsof = Bun.spawnSync([
      '/usr/sbin/lsof',
      '-nP',
      '-a',
      '-iTCP',
      '-sTCP:LISTEN',
      '-p',
      `${proc.pid},${lastRunningPid(statuses)}`,
      '-Fp',
    ]);
    return new TextDecoder()
      .decode(lsof.stdout)
      .split('\n')
      .filter((l) => l.startsWith('p'));
  });
  expect(holders).toHaveLength(1);
});

test('stdin shutdown exits 0, reports stopped, closes the port and ends the child', async () => {
  const outcome = await withSupervisor({}, async ({ proc, port, statuses }) => {
    await until(() => runningCount(statuses) >= 1);
    const childPid = lastRunningPid(statuses);
    (proc.stdin as { write(s: string): number; flush(): unknown }).write(
      '{"kind":"shutdown"}\n',
    );
    (proc.stdin as { flush(): unknown }).flush();
    const code = await proc.exited;
    const open = await fetch(`http://127.0.0.1:${port}/`, {
      redirect: 'manual',
    }).then(
      () => true,
      () => false,
    );
    return {
      code,
      open,
      childAlive: alive(childPid),
      last: statuses().at(-1)!.state,
    };
  });
  expect(outcome).toEqual({
    code: 0,
    open: false,
    childAlive: false,
    last: 'stopped',
  });
});

test('stdin EOF exits 0, reports stopped, closes the port and ends the child', async () => {
  const outcome = await withSupervisor({}, async ({ proc, port, statuses }) => {
    await until(() => runningCount(statuses) >= 1);
    const childPid = lastRunningPid(statuses);
    await (proc.stdin as { end(): unknown }).end();
    const code = await proc.exited;
    const open = await fetch(`http://127.0.0.1:${port}/`, {
      redirect: 'manual',
    }).then(
      () => true,
      () => false,
    );
    return {
      code,
      open,
      childAlive: alive(childPid),
      last: statuses().at(-1)!.state,
    };
  });
  expect(outcome).toEqual({
    code: 0,
    open: false,
    childAlive: false,
    last: 'stopped',
  });
});

test('an invalid stdin line is dropped and the supervisor keeps running', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ proc, statuses, stderr }) => {
      await until(() => runningCount(statuses) >= 1);
      (proc.stdin as { write(s: string): number }).write('not json\n');
      (proc.stdin as { flush(): unknown }).flush();
      await until(() => stderr().includes('invalid line dropped'));
      return {
        exited: proc.exitCode,
        stderr: stderr(),
        states: statuses().map((s) => s.state),
      };
    },
  );
  expect(outcome.exited).toBeNull();
  expect(outcome.stderr).toContain('stdin: invalid line dropped');
  expect(outcome.states).toEqual(['starting', 'running']);
});

test('a SIGKILLed child leads to restarting, then running with a new pid, and health answers again', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ dir, httpsPort, statuses }) => {
      await until(() => runningCount(statuses) >= 1);
      const first = lastRunningPid(statuses);
      process.kill(first, 'SIGKILL');
      const again = await until(() => runningCount(statuses) >= 2);
      await trust(dir, httpsPort);
      const res = await tfetch(`https://127.0.0.1:${httpsPort}/api/health`);
      return {
        again,
        first,
        second: lastRunningPid(statuses),
        states: statuses().map((s) => s.state),
        status: res.status,
      };
    },
  );
  expect(outcome.again).toBe(true);
  expect(outcome.states).toEqual([
    'starting',
    'running',
    'restarting',
    'running',
  ]);
  expect(outcome.second).not.toBe(outcome.first);
  expect(outcome.status).toBe(200);
});

test('more child failures than maxRestarts end in failed and exit 75', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 2 },
    async ({ proc, statuses }) => {
      for (let kill = 1; kill <= 3; kill += 1) {
        await until(() => runningCount(statuses) >= kill);
        process.kill(lastRunningPid(statuses), 'SIGKILL');
      }
      const code = await proc.exited;
      const pids = [
        ...new Set(
          statuses().flatMap((s) =>
            s.childPid === undefined ? [] : [s.childPid],
          ),
        ),
      ];
      return {
        code,
        states: statuses().map((s) => s.state),
        anyAlive: pids.some(alive),
      };
    },
  );
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual([
    'starting',
    'running',
    'restarting',
    'running',
    'restarting',
    'running',
    'failed',
  ]);
  expect(outcome.anyAlive).toBe(false);
});

test('a stable run resets the restart counter', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 1, stableResetMs: 300 },
    async ({ proc, statuses }) => {
      for (let kill = 1; kill <= 3; kill += 1) {
        await until(() => runningCount(statuses) >= kill);
        await Bun.sleep(600);
        process.kill(lastRunningPid(statuses), 'SIGKILL');
      }
      await until(() => runningCount(statuses) >= 4);
      return { exited: proc.exitCode, states: statuses().map((s) => s.state) };
    },
  );
  expect(outcome.exited).toBeNull();
  expect(outcome.states).not.toContain('failed');
  expect(outcome.states.filter((s) => s === 'running')).toHaveLength(4);
});

test('a child that never reports ready is killed at readyTimeoutMs and ends in failed', async () => {
  const outcome = await withSupervisor(
    { readyTimeoutMs: 1, maxRestarts: 1 },
    async ({ proc, statuses, stderr }) => {
      const code = await proc.exited;
      return { code, states: statuses().map((s) => s.state), stderr: stderr() };
    },
  );
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual(['starting', 'restarting', 'failed']);
  expect(outcome.stderr).toContain('ready timeout after 1 ms');
});

test('a child that exits before ready is restarted and the supervisor ends in failed', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 1 },
    async ({ proc, statuses, stderr }) => {
      const code = await proc.exited;
      return { code, states: statuses().map((s) => s.state), stderr: stderr() };
    },
    async ({ httpsPort }) => {
      const blocker = Bun.listen({
        hostname: '127.0.0.1',
        port: httpsPort,
        socket: { data() {} },
      });
      return () => blocker.stop(true);
    },
  );
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual(['starting', 'restarting', 'failed']);
  expect(outcome.stderr).toContain('before ready');
  expect(outcome.stderr).not.toContain('ready timeout');
});

test('killing the supervisor with SIGKILL makes the child exit', async () => {
  const outcome = await withSupervisor({}, async ({ proc, statuses }) => {
    await until(() => runningCount(statuses) >= 1);
    const childPid = lastRunningPid(statuses);
    const before = alive(childPid);
    process.kill(proc.pid, 'SIGKILL');
    await proc.exited;
    const gone = await until(() => !alive(childPid), 8000);
    return { before, gone };
  });
  expect(outcome).toEqual({ before: true, gone: true });
});

test('a config without the supervisor block exits 78 naming the block', async () => {
  const port = await freePort();
  const withoutBlock = JSON.stringify({
    net: { bind: '127.0.0.1', httpPort: port, httpsPort: port + 1 },
    tls: { extraNames: [] },
    db: { engine: 'sqlite', file: 'app.sqlite' },
  });
  const { code, stderr } = await startupFailure(withoutBlock);
  expect(code).toBe(78);
  expect(stderr).toContain('supervisor');
});

test('an unknown argument exits 2 with a usage line', async () => {
  const dir = await makeBase(null);
  try {
    const child = Bun.spawn(
      ['/usr/bin/env', '-i', join(dir, 'api-gateway'), '--bogus'],
      { cwd: dir, stdout: 'pipe', stderr: 'pipe' },
    );
    try {
      const code = await Promise.race([
        child.exited,
        Bun.sleep(30_000).then(() => 'timeout' as const),
      ]);
      expect(code).toBe(2);
      expect(await new Response(child.stderr).text()).toStartWith('usage: ');
      expect(await new Response(child.stdout).text()).toBe('');
    } finally {
      child.kill();
      await child.exited;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---- Review fixes (R1): serve-blob, boot, TLS, config and supervisor ----

// Sends the path exactly as written: fetch would normalise `..` and turn a backslash into `/`.
function rawRequest(
  base: string,
  path: string,
): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(base);
  return new Promise((done, fail) => {
    const req = httpsRequest(
      {
        host: hostname,
        port: Number(port),
        path,
        method: 'GET',
        ca: trustedCa.get(base),
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', () => done({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', fail);
    req.end();
  });
}

test.each([
  ['%2f', '/a%2fb'],
  ['%5c', '/a%5cb'],
  ['%00', '/a%00b'],
  ['a backslash', '/a\\b'],
  ['a .. segment', '/a/../b'],
])('a path with %s answers 400', async (_label, path) => {
  const res = await withGateway((base) => rawRequest(base, path));
  expect(res.status).toBe(400);
});

test('HEAD on the index answers the GET headers with no body', async () => {
  const outcome = await withGateway(async (base) => {
    const get = await tfetch(`${base}/`);
    const getBody = await get.arrayBuffer();
    const head = await tfetch(`${base}/`, { method: 'HEAD' });
    return {
      getLength: getBody.byteLength,
      getEtag: get.headers.get('etag'),
      status: head.status,
      type: head.headers.get('content-type'),
      length: head.headers.get('content-length'),
      etag: head.headers.get('etag'),
      body: await head.text(),
    };
  });
  expect(outcome.status).toBe(200);
  expect(outcome.type).toContain('text/html');
  expect(outcome.length).toBe(String(outcome.getLength));
  expect(outcome.etag).toBe(outcome.getEtag);
  expect(outcome.body).toBe('');
});

test.each([
  ['an equal entity tag', (etag: string) => etag, 304],
  ['a list that holds it', (etag: string) => `"0000", ${etag}`, 304],
  ['*', () => '*', 304],
  ['a weak tag of it', (etag: string) => `W/${etag}`, 304],
  ['another tag only', () => '"0000"', 200],
])(
  'If-None-Match with %s answers %d on the index',
  async (_label, header, status) => {
    const outcome = await withGateway(async (base) => {
      const first = await tfetch(`${base}/`);
      await first.arrayBuffer();
      const etag = first.headers.get('etag') ?? '';
      const res = await tfetch(`${base}/`, {
        headers: { 'If-None-Match': header(etag) },
      });
      return { status: res.status, body: await res.text() };
    });
    expect(outcome.status).toBe(status);
    expect(outcome.body === '').toBe(status === 304);
  },
);

test('the CA key becomes unreadable after the first boot and the supervised gateway still reaches running', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ dir, statuses, stderr }) => {
      await until(() => runningCount(statuses) >= 1);
      await chmod(keyPaths(dir)[0]!, 0o000);
      process.kill(lastRunningPid(statuses), 'SIGKILL');
      const again = await until(() => runningCount(statuses) >= 2);
      return {
        again,
        states: statuses().map((s) => s.state),
        stderr: stderr(),
      };
    },
  );
  expect(outcome.again).toBe(true);
  expect(outcome.states).toEqual([
    'starting',
    'running',
    'restarting',
    'running',
  ]);
  expect(outcome.stderr).not.toContain('tls:');
});

test('a busy HTTP port makes the child exit before ready: the supervisor ends failed with 75 and never reports running', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 1 },
    async ({ proc, statuses, stderr }) => {
      const code = await proc.exited;
      return { code, states: statuses().map((s) => s.state), stderr: stderr() };
    },
    async ({ port }) => {
      const blocker = Bun.listen({
        hostname: '127.0.0.1',
        port,
        socket: { data() {} },
      });
      return () => blocker.stop(true);
    },
  );
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual(['starting', 'restarting', 'failed']);
  expect(outcome.stderr).toContain('before ready');
});

test('existing data and logs directories left at mode 0755 become 0700 on boot', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    await mkdir(join(dir, 'data'));
    await mkdir(join(dir, 'logs'));
    await chmod(join(dir, 'data'), 0o755);
    await chmod(join(dir, 'logs'), 0o755);
    await runGateway(dir, port, async () => {});
    const modes = await Promise.all(
      ['data', 'logs'].map(
        async (n) => (await stat(join(dir, n))).mode & 0o777,
      ),
    );
    expect(modes).toEqual([0o700, 0o700]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a tls.extraNames entry with an IPv6 zone id exits 78 and names the field', async () => {
  const port = await freePort();
  const { code, stderr } = await startupFailure(
    netConfig(port, {}, undefined, { extraNames: ['fe80::1%eth0'] }),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('tls.extraNames');
  expect(stderr).toContain('zone id');
});

test('a pg config whose ssl is not a boolean exits 78 naming db.ssl', async () => {
  const port = await freePort();
  const { code, stderr } = await startupFailure(
    netConfig(
      port,
      {},
      {
        engine: 'pg',
        host: '127.0.0.1',
        port: 5432,
        database: 'lan',
        user: 'lan',
        passwordFile: 'pg-password',
        ssl: 'yes',
      },
    ),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('db.ssl');
});

test('--generate-certs prints a trust command whose quoted CA path survives a shell round trip', async () => {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'gateway-e2e-'));
  const dir = join(parent, "base dir's");
  try {
    await mkdir(dir);
    await copyFile(binary, join(dir, 'api-gateway'));
    await chmod(join(dir, 'api-gateway'), 0o755);
    await mkdir(join(dir, 'config'));
    await writeFile(
      join(dir, 'config', 'config.json'),
      netConfig(await freePort()),
    );
    const run = await generateCerts(dir);
    const line = JSON.parse(run.stdout) as {
      caCertPath: string;
      trustCommandMacos: string;
    };
    const prefix =
      'security add-trusted-cert -r trustRoot -p ssl -k "$HOME/Library/Keychains/login.keychain-db" ';
    const echoed = Bun.spawnSync([
      '/bin/sh',
      '-c',
      `printf '%s' ${line.trustCommandMacos.slice(prefix.length)}`,
    ]).stdout.toString();
    expect(run.code).toBe(0);
    expect(line.trustCommandMacos.startsWith(prefix)).toBe(true);
    expect(echoed).toBe(line.caCertPath);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
