import { afterEach, describe, expect, test } from 'bun:test';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Black-box E2E of the desktop host binary and its sidecar. Binaries come from `nx run desktop:build`
// (host: $TMPDIR/lan-desktop-target/debug/lan-desktop) and `nx run api-gateway:build` (dist/api-gateway).
const REPO = resolve(import.meta.dir, '../../..');
const SIDECAR_SRC = join(REPO, 'dist', 'api-gateway');
const HOST_SRC = join(tmpdir(), 'lan-desktop-target', 'debug', 'lan-desktop');
const CHECK_TIMEOUT_MS = 60_000;

interface Layout {
  dir: string;
  host: string;
  sidecar: string;
  httpPort: number;
  httpsPort: number;
}

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) =>
    server.listen(0, '127.0.0.1', () => done()),
  );
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

// Same layout as an installed app: host, sidecar and config side by side. Real realpath (macOS /var is a symlink).
async function makeLayout(): Promise<Layout> {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'lan-desktop-e2e-'));
  scratch.push(dir);
  const host = join(dir, 'lan-desktop');
  const sidecar = join(dir, 'api-gateway');
  copyFileSync(HOST_SRC, host);
  copyFileSync(SIDECAR_SRC, sidecar);
  const httpPort = await freePort();
  const httpsPort = await freePort();
  mkdirSync(join(dir, 'config'));
  writeFileSync(
    join(dir, 'config', 'config.json'),
    JSON.stringify({
      net: { bind: '127.0.0.1', httpPort, httpsPort },
      tls: { extraNames: [] },
      db: { engine: 'sqlite', file: 'app.sqlite' },
      supervisor: {
        readyTimeoutMs: 30000,
        restartBackoffBaseMs: 1000,
        restartWindowMs: 300000,
        maxRestarts: 5,
        stableResetMs: 60000,
        stopGraceMs: 10000,
      },
    }),
  );
  return { dir, host, sidecar, httpPort, httpsPort };
}

// `api-gateway --generate-certs` creates the CA and leaf under <dir>/certs and prints the CA fingerprint.
function generateCerts(layout: Layout): string {
  const run = Bun.spawnSync([layout.sidecar, '--generate-certs'], {
    cwd: layout.dir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (run.exitCode !== 0)
    throw new Error(
      `--generate-certs exited ${run.exitCode}: ${run.stderr.toString()}`,
    );
  return JSON.parse(run.stdout.toString().trim()).caSha256 as string;
}

function checkCa(
  host: string,
  path: string,
): {
  exitCode: number;
  json: { ok: boolean; reason?: string; sha256?: string };
} {
  const run = Bun.spawnSync([host, '--check-ca', path], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    exitCode: run.exitCode,
    json: JSON.parse(run.stdout.toString().trim()),
  };
}

async function healthOk(layout: Layout, caPem: string): Promise<boolean> {
  try {
    const response = await fetch(
      `https://127.0.0.1:${layout.httpsPort}/api/health`,
      { tls: { ca: caPem } },
    );
    return (
      response.status === 200 &&
      ((await response.json()) as { status?: string }).status === 'ok'
    );
  } catch {
    return false;
  }
}

function sidecarRunning(layout: Layout): boolean {
  return (
    Bun.spawnSync(['pgrep', '-f', layout.sidecar], {
      stdout: 'ignore',
      stderr: 'ignore',
    }).exitCode === 0
  );
}

describe('desktop CA check (--check-ca)', () => {
  test('refuses a symlink that points at a valid CA', async () => {
    const layout = await makeLayout();
    generateCerts(layout);
    const link = join(layout.dir, 'linked-ca.crt');
    symlinkSync(join(layout.dir, 'certs', 'ca.crt'), link);

    const result = checkCa(layout.host, link);

    expect(result.exitCode).toBe(1);
    expect(result.json.ok).toBe(false);
    expect(result.json.reason).toContain('symlink');
  });

  test('refuses a file larger than 64 KiB', async () => {
    const layout = await makeLayout();
    const big = join(layout.dir, 'big.crt');
    writeFileSync(big, 'A'.repeat(64 * 1024 + 1));

    const result = checkCa(layout.host, big);

    expect(result.exitCode).toBe(1);
    expect(result.json.reason).toContain('64 KiB');
  });

  test('refuses a file that contains a private key block', async () => {
    const layout = await makeLayout();
    generateCerts(layout);
    const mixed = join(layout.dir, 'mixed.crt');
    writeFileSync(
      mixed,
      readFileSync(join(layout.dir, 'certs', 'ca.crt'), 'utf8') +
        readFileSync(join(layout.dir, 'certs', 'ca.key'), 'utf8'),
    );

    const result = checkCa(layout.host, mixed);

    expect(result.exitCode).toBe(1);
    expect(result.json.reason).toContain('private key');
  });

  test('refuses a certificate that is not a CA', async () => {
    const layout = await makeLayout();
    generateCerts(layout);

    const result = checkCa(layout.host, join(layout.dir, 'certs', 'leaf.crt'));

    expect(result.exitCode).toBe(1);
    expect(result.json.reason).toContain('not a CA');
  });

  test('accepts the generated CA and prints the fingerprint --generate-certs prints', async () => {
    const layout = await makeLayout();
    const fingerprint = generateCerts(layout);

    const result = checkCa(layout.host, join(layout.dir, 'certs', 'ca.crt'));

    expect(result.exitCode).toBe(0);
    expect(result.json).toEqual({ ok: true, sha256: fingerprint });
  });
});

describe('desktop host and sidecar lifecycle', () => {
  test(
    'starts the sidecar, serves /api/health over HTTPS, and stops the sidecar on SIGTERM',
    async () => {
      const layout = await makeLayout();
      generateCerts(layout);
      const caPem = readFileSync(join(layout.dir, 'certs', 'ca.crt'), 'utf8');
      const host = Bun.spawn([layout.host], {
        cwd: layout.dir,
        stdout: 'ignore',
        stderr: 'pipe',
      });

      const deadline = Date.now() + CHECK_TIMEOUT_MS;
      while (!(await healthOk(layout, caPem)) && Date.now() < deadline) {
        await Bun.sleep(250);
      }
      const healthyBeforeStop = await healthOk(layout, caPem);
      host.kill('SIGTERM');
      const exitCode = await host.exited;

      expect(healthyBeforeStop).toBe(true);
      expect(exitCode).toBe(0);
      expect(await healthOk(layout, caPem)).toBe(false);
      expect(sidecarRunning(layout)).toBe(false);
    },
    CHECK_TIMEOUT_MS + 30_000,
  );

  test(
    'refuses to spawn the sidecar when the HTTPS port is busy',
    async () => {
      const layout = await makeLayout();
      const holder = Bun.listen({
        hostname: '127.0.0.1',
        port: layout.httpsPort,
        socket: { data() {} },
      });
      try {
        const host = Bun.spawn([layout.host], {
          cwd: layout.dir,
          stdout: 'ignore',
          stderr: 'pipe',
        });
        const exitCode = await host.exited;
        const stderr = await new Response(host.stderr).text();

        expect(exitCode).toBe(70);
        expect(stderr).toContain('port busy');
        expect(sidecarRunning(layout)).toBe(false);
        await expect(
          fetch(`http://127.0.0.1:${layout.httpPort}/api/health`),
        ).rejects.toThrow();
      } finally {
        holder.stop(true);
      }
    },
    CHECK_TIMEOUT_MS,
  );
});
