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
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const binary = resolve(import.meta.dir, '../../../dist/api-gateway');

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });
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

const netConfig = (
  port: number,
  extra: Record<string, unknown> = {},
  db: Record<string, unknown> = { engine: 'sqlite', file: 'app.sqlite' },
  tls: Record<string, unknown> = { extraNames: [] },
) =>
  JSON.stringify({
    net: { bind: '127.0.0.1', httpPort: port, httpsPort: port + 1, ...extra },
    tls,
    db,
  });

// Fresh base with the binary and a valid config on two free ports.
async function makeGatewayBase(
  db?: Record<string, unknown>,
  tls?: Record<string, unknown>,
) {
  const dir = await makeBase(null);
  const port = await freePort();
  const httpsPort = await freePort();
  await mkdir(join(dir, 'config'));
  await writeFile(
    join(dir, 'config', 'config.json'),
    netConfig(port, { httpsPort }, db, tls),
  );
  return { dir, port, httpsPort };
}

// Origins whose generated CA is trusted: fetch verifies against that CA only, verification is never disabled.
const trustedCa = new Map<string, string>();
function tfetch(url: string, init: RequestInit = {}): Promise<Response> {
  const ca = trustedCa.get(new URL(url).origin);
  return fetch(url, ca === undefined ? init : ({ ...init, tls: { ca } } as RequestInit));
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
    { cwd, stdout: 'ignore', stderr: 'ignore' },
  );
  const { net } = JSON.parse(
    await Bun.file(join(dir, 'config', 'config.json')).text(),
  ) as { net: { httpsPort: number } };
  const base = `https://127.0.0.1:${net.httpsPort}`;
  try {
    // The redirect listener starts after the HTTPS one, so any answer on the plain port means both are up.
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null)
        throw new Error(`gateway exited early with code ${child.exitCode}`);
      const ready = await fetch(`http://127.0.0.1:${port}/`, {
        redirect: 'manual',
      }).then(
        () => true,
        () => false,
      );
      if (ready) break;
      await Bun.sleep(100);
    }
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
    const exists = (n: string) => stat(join(dir, n)).then(() => true, () => false);
    return { dir, code, stderr, hasData: await exists('data'), hasConfig: await exists('config') };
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

test('missing config exits 78, names the path on stderr and never listens', async () => {
  const port = await freePort();
  const { dir, code, stderr } = await startupFailure(null, [`PORT=${port}`]);
  const reachable = await fetch(`http://127.0.0.1:${port}/api/health`).then(
    () => true,
    () => false,
  );
  expect(code).toBe(78);
  expect(stderr).toStartWith(
    `config: ${join(dir, 'config', 'config.json')}: `,
  );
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
      .query('SELECT version, name, applied_at FROM schema_migrations ORDER BY version')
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
      ['data', 'logs', 'certs'].map(async (n) => (await stat(join(dir, n))).mode & 0o777),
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
    db.run("UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1");
    db.close();
    const child = Bun.spawn(['/usr/bin/env', '-i', join(dir, 'api-gateway')], {
      cwd: dir,
      stdout: 'ignore',
      stderr: 'pipe',
    });
    const code = await child.exited;
    const stderr = await new Response(child.stderr).text();
    const reachable = await fetch(`http://127.0.0.1:${port}/api/health`).then(
      () => true,
      () => false,
    );
    expect(code).toBe(70);
    expect(stderr).toStartWith('db: ');
    expect(stderr.trim().split('\n')).toHaveLength(1);
    expect(reachable).toBe(false);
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
    const body = (await res.json()) as { results: { id: number; score: number }[] };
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
  const body = (await res.json()) as { results: { id: number; score: number }[] };
  expect(body.results.map((r) => r.id)).toEqual([2]);
  expect(body.results[0]!.score).toBeCloseTo(1, 5);
});

test('a rejected insert answers 400 and leaves stored data unchanged', async () => {
  const { dir, port } = await makeGatewayBase();
  try {
    const statuses = await runGateway(dir, port, async (base) => {
      const ok = await post(base, { id: 1, embedding: [1, 2, 3] });
      const bad = [
        await post(base, { id: 'x', embedding: [1, 2, 3] }),
        await post(base, { id: 2, embedding: [] }),
        await post(base, { id: 2, embedding: [0, 0, 0] }),
        await post(base, { id: 2, embedding: [1, 'a', 3] }),
        await post(base, { id: 2, embedding: [1, 2] }),
      ];
      const dup = await post(base, { id: 1, embedding: [3, 2, 1] });
      return [ok.status, ...bad.map((r) => r.status), dup.status];
    });
    const db = new Database(join(dir, 'data', 'app.sqlite'), { readonly: true });
    const rows = db.query('SELECT id FROM vectors').all();
    db.close();
    expect(statuses).toEqual([201, 400, 400, 400, 400, 400, 409]);
    expect(rows).toEqual([{ id: 1 }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('nearest answers 400 on bad query input', async () => {
  const statuses = await withGateway(async (base) => {
    await post(base, { id: 1, embedding: [1, 2, 3] });
    const urls = [
      'nearest',
      'nearest?q=1,2,3',
      'nearest?q=1,2,3&k=0',
      'nearest?q=1,2,3&k=101',
      'nearest?q=1,2,3&k=abc',
      'nearest?q=1,a,3&k=1',
      'nearest?q=1,2&k=1',
      'nearest?q=0,0,0&k=1',
    ];
    return Promise.all(urls.map(async (u) => (await tfetch(`${base}/api/vectors/${u}`)).status));
  });
  expect(statuses).toEqual([400, 400, 400, 400, 400, 400, 400, 400]);
});

// ---- TLS and HTTPS gateway ----

// Runs `api-gateway --generate-certs` in `dir` with a minimal environment.
async function generateCerts(dir: string) {
  const child = Bun.spawn(
    ['/usr/bin/env', '-i', join(dir, 'api-gateway'), '--generate-certs'],
    { cwd: dir, stdout: 'pipe', stderr: 'pipe' },
  );
  const code = await child.exited;
  return {
    code,
    stdout: await new Response(child.stdout).text(),
    stderr: await new Response(child.stderr).text(),
  };
}

const mode = async (path: string) => (await stat(path)).mode & 0o777;
const exists = (path: string) => stat(path).then(() => true, () => false);

test('--generate-certs prints the CA fingerprint and path as one JSON line and exits 0 without a listener or database', async () => {
  const { dir, port, httpsPort } = await makeGatewayBase();
  try {
    const run = await generateCerts(dir);
    const line = JSON.parse(run.stdout) as { caSha256: string; caCertPath: string };
    const expected = createHash('sha256')
      .update(new X509Certificate(await Bun.file(caPath(dir)).text()).raw)
      .digest('hex');
    const listening = await Promise.all(
      [port, httpsPort].map((p) =>
        fetch(`http://127.0.0.1:${p}/`).then(() => true, () => false),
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
