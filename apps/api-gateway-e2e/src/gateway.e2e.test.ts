import { expect, test } from 'bun:test';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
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

const netConfig = (port: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ net: { bind: '127.0.0.1', httpPort: port, ...extra } });

// Starts the copied binary from an unrelated cwd with a minimal environment, runs `act`, always cleans up.
async function withGateway<T>(
  act: (base: string) => Promise<T>,
  env: string[] = [],
): Promise<T> {
  const dir = await makeBase(null);
  const port = await freePort();
  await mkdir(join(dir, 'config'));
  await writeFile(join(dir, 'config', 'config.json'), netConfig(port));
  const cwd = await mkdtemp(join(tmpdir(), 'gateway-e2e-cwd-'));
  const child = Bun.spawn(
    ['/usr/bin/env', '-i', ...env, join(dir, 'api-gateway')],
    { cwd, stdout: 'ignore', stderr: 'ignore' },
  );
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null)
        throw new Error(`gateway exited early with code ${child.exitCode}`);
      const ready = await fetch(`${base}/api/health`).then(
        () => true,
        () => false,
      );
      if (ready) break;
      await Bun.sleep(100);
    }
    return await act(base);
  } finally {
    child.kill();
    await child.exited;
    await rm(dir, { recursive: true, force: true });
    await rm(cwd, { recursive: true, force: true });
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
    return { dir, code, stderr };
  } finally {
    child.kill();
    await child.exited;
    await rm(dir, { recursive: true, force: true });
  }
}

test('GET /api/health answers 200 with JSON status ok', async () => {
  const res = await withGateway((base) => fetch(`${base}/api/health`));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('GET / serves the Angular index', async () => {
  const res = await withGateway((base) => fetch(`${base}/`));
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(html).toContain('<app-root>');
});

test('a hashed JS asset named by the index is served as JavaScript', async () => {
  const res = await withGateway(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const src = /src="(main-[A-Za-z0-9]+\.js)"/.exec(html)?.[1];
    expect(src).toBeDefined();
    return fetch(`${base}/${src}`);
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toContain('immutable');
});

test('a missing asset answers 404', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/missing.js`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).not.toContain('text/html');
});

test('an unknown route with Accept text/html falls back to the index', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/some/route`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('<app-root>');
});

test('GET /api/nope answers the Nest JSON 404', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/api/nope`, { headers: { Accept: 'text/html' } }),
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
    (base) => fetch(`${base}/api/health`),
    [`PORT=${other}`],
  );
  const otherOpen = await fetch(`http://127.0.0.1:${other}/api/health`).then(
    () => true,
    () => false,
  );
  expect(res.status).toBe(200);
  expect(otherOpen).toBe(false);
});
