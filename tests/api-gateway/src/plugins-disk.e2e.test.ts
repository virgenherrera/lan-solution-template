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
import { request as httpRequest } from 'node:http';
import { type AddressInfo, type Server, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const binary = resolve(import.meta.dir, '../../../dist/api-gateway');

const manifest = JSON.stringify({
  name: 'acme_remote',
  exposes: { './widget': './widget.js' },
  shared: {},
});
const moduleSource = "export const marker = 'extension-remote-ok';\n";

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

async function makeBase(): Promise<{
  dir: string;
  port: number;
}> {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'plugins-e2e-'));
  await copyFile(binary, join(dir, 'api-gateway'));
  await chmod(join(dir, 'api-gateway'), 0o755);
  const [port] = (await freePorts(1)) as [number];
  await mkdir(join(dir, 'config'));
  await writeFile(
    join(dir, 'config', 'config.json'),
    JSON.stringify({
      net: { bind: '127.0.0.1', port },
      db: { engine: 'sqlite', file: 'app.sqlite' },
      supervisor: {
        readyTimeoutMs: 30000,
        restartBackoffBaseMs: 50,
        restartWindowMs: 300000,
        maxRestarts: 5,
        stableResetMs: 60000,
        stopGraceMs: 5000,
      },
    }),
  );
  return { dir, port };
}

async function runGateway<T>(
  dir: string,
  port: number,
  act: (base: string) => Promise<T>,
): Promise<T> {
  const cwd = await mkdtemp(join(await realpath(tmpdir()), 'plugins-e2e-cwd-'));
  const child = Bun.spawn(['/usr/bin/env', '-i', join(dir, 'api-gateway')], {
    cwd,
    stdin: 'pipe',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
      if (child.exitCode !== null)
        throw new Error(`gateway exited early with code ${child.exitCode}`);
      ready = await portOpen(port);
      if (!ready) await Bun.sleep(100);
    }
    if (!ready) throw new Error(`gateway never became ready on ${port}`);
    return await act(base);
  } finally {
    child.kill();
    await child.exited;
    await rm(cwd, { recursive: true, force: true });
  }
}

async function portOpen(port: number): Promise<boolean> {
  return Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: { data() {} },
  }).then(
    (socket) => {
      socket.end();
      return true;
    },
    () => false,
  );
}

const tfetch = (url: string, init: RequestInit = {}): Promise<Response> =>
  fetch(url, init);

function rawGet(
  port: number,
  path: string,
): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method: 'GET' },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          done({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', fail);
    req.end();
  });
}

test('a file under base/plugins is served over http with the embedded-asset rules, and a directory is not listed', async () => {
  const { dir, port } = await makeBase();
  try {
    await runGateway(dir, port, async (base) => {
      const remoteUrl = `${base}/plugins/acme-remote/0123abcd/remoteEntry.json`;
      const moduleUrl = `${base}/plugins/acme-remote/0123abcd/widget.js`;
      const before = await tfetch(remoteUrl);
      await before.body?.cancel();
      expect(before.status).toBe(404);

      await mkdir(join(dir, 'plugins', 'acme-remote', '0123abcd'), {
        recursive: true,
      });
      await writeFile(
        join(dir, 'plugins', 'acme-remote', '0123abcd', 'remoteEntry.json'),
        manifest,
      );
      await writeFile(
        join(dir, 'plugins', 'acme-remote', '0123abcd', 'widget.js'),
        moduleSource,
      );

      const entry = await tfetch(remoteUrl);
      expect(entry.status).toBe(200);
      expect(entry.headers.get('content-type')).toContain('application/json');
      expect(entry.headers.get('cache-control')).toBe('no-cache');
      const etag = entry.headers.get('etag');
      expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
      expect(await entry.text()).toBe(manifest);

      const revalidated = await tfetch(remoteUrl, {
        headers: { 'If-None-Match': etag! },
      });
      expect(revalidated.status).toBe(304);
      await revalidated.body?.cancel();

      const mod = await tfetch(moduleUrl);
      expect(mod.status).toBe(200);
      expect(mod.headers.get('content-type')).toContain('text/javascript');
      expect(await mod.text()).toBe(moduleSource);

      const listing = await tfetch(`${base}/plugins/acme-remote/`);
      expect(listing.status).toBe(404);
      await listing.body?.cancel();
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a traversal path and a missing plugins dir are rejected without leaking a path', async () => {
  const { dir, port } = await makeBase();
  try {
    await runGateway(dir, port, async () => {
      const traversal = await rawGet(port, '/plugins/../api-gateway');
      const encoded = await rawGet(port, '/plugins/%2e%2e/%2e%2e/api-gateway');
      const missing = await rawGet(
        port,
        '/plugins/acme-remote/0123abcd/remoteEntry.json',
      );

      expect(traversal.status).toBe(400);
      expect(encoded.status).toBe(400);
      expect(missing.status).toBe(404);
      for (const res of [traversal, encoded, missing]) {
        expect(res.body).not.toContain(dir);
        expect(res.body).not.toContain('plugins');
        expect(res.body).not.toContain('api-gateway');
      }
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
