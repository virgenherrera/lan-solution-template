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
import { X509Certificate, createHash } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { selfSigned } from './self-signed.js';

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
  port: number;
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
async function makeLayout(bind = '127.0.0.1'): Promise<Layout> {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'lan-desktop-e2e-'));
  scratch.push(dir);
  const host = join(dir, 'lan-desktop');
  const sidecar = join(dir, 'api-gateway');
  copyFileSync(HOST_SRC, host);
  copyFileSync(SIDECAR_SRC, sidecar);
  const port = await freePort();
  mkdirSync(join(dir, 'config'));
  writeFileSync(
    join(dir, 'config', 'config.json'),
    JSON.stringify({
      net: { bind, port },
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
  return { dir, host, sidecar, port };
}

// Writes a CA certificate, a non-CA certificate and a private key under <dir>/certs (made here: the gateway never creates certificates).
function writeCerts(layout: Layout): { caFingerprint: string } {
  const ca = selfSigned(true);
  const leaf = selfSigned(false);
  mkdirSync(join(layout.dir, 'certs'));
  writeFileSync(join(layout.dir, 'certs', 'ca.crt'), ca.certPem);
  writeFileSync(join(layout.dir, 'certs', 'ca.key'), ca.keyPem);
  writeFileSync(join(layout.dir, 'certs', 'leaf.crt'), leaf.certPem);
  return {
    caFingerprint: createHash('sha256')
      .update(new X509Certificate(ca.certPem).raw)
      .digest('hex'),
  };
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

async function healthOk(layout: Layout): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${layout.port}/api/health`);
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

// The host uses a single-instance guard (identifier com.lansolution.desktop): a second copy exits at once
// without starting anything. Fail early with a clear message instead of a misleading exit code.
function assertNoRunningHost(): void {
  const running =
    Bun.spawnSync(['pgrep', '-x', 'lan-desktop'], {
      stdout: 'ignore',
      stderr: 'ignore',
    }).exitCode === 0;
  if (running)
    throw new Error(
      'a lan-desktop process is already running: the single-instance guard would make this E2E host exit at once; quit it and rerun',
    );
}

// Starts the host from the layout, waits for /api/health over http, sends SIGTERM and records what is observable.
async function runLifecycle(layout: Layout) {
  assertNoRunningHost();
  const host = Bun.spawn([layout.host], {
    cwd: layout.dir,
    stdout: 'ignore',
    stderr: 'inherit',
  });

  const deadline = Date.now() + CHECK_TIMEOUT_MS;
  while (!(await healthOk(layout)) && Date.now() < deadline) {
    await Bun.sleep(250);
  }
  const healthyBeforeStop = await healthOk(layout);
  host.kill('SIGTERM');
  const exitCode = await host.exited;

  return {
    healthyBeforeStop,
    exitCode,
    healthyAfterStop: await healthOk(layout),
    sidecarRunning: sidecarRunning(layout),
  };
}

describe('desktop CA check (--check-ca)', () => {
  test('refuses a symlink that points at a valid CA', async () => {
    const layout = await makeLayout();
    writeCerts(layout);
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
    writeCerts(layout);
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
    writeCerts(layout);

    const result = checkCa(layout.host, join(layout.dir, 'certs', 'leaf.crt'));

    expect(result.exitCode).toBe(1);
    expect(result.json.reason).toContain('not a CA');
  });

  test('accepts a CA certificate and prints its SHA-256 fingerprint', async () => {
    const layout = await makeLayout();
    const { caFingerprint: fingerprint } = writeCerts(layout);

    const result = checkCa(layout.host, join(layout.dir, 'certs', 'ca.crt'));

    expect(result.exitCode).toBe(0);
    expect(result.json).toEqual({ ok: true, sha256: fingerprint });
  });

  test('refuses a valid CA followed by a second PEM block', async () => {
    const layout = await makeLayout();
    writeCerts(layout);
    const twoBlocks = join(layout.dir, 'two-blocks.crt');
    writeFileSync(
      twoBlocks,
      readFileSync(join(layout.dir, 'certs', 'ca.crt'), 'utf8') +
        readFileSync(join(layout.dir, 'certs', 'leaf.crt'), 'utf8'),
    );

    const result = checkCa(layout.host, twoBlocks);

    expect(result.exitCode).toBe(1);
    expect(result.json.ok).toBe(false);
    expect(result.json.reason).toContain('exactly one PEM certificate');
  });

  test('refuses a valid CA followed by garbage', async () => {
    const layout = await makeLayout();
    writeCerts(layout);
    const trailing = join(layout.dir, 'trailing-garbage.crt');
    writeFileSync(
      trailing,
      readFileSync(join(layout.dir, 'certs', 'ca.crt'), 'utf8') +
        'not a certificate\n',
    );

    const result = checkCa(layout.host, trailing);

    expect(result.exitCode).toBe(1);
    expect(result.json.ok).toBe(false);
    expect(result.json.reason).toContain('exactly one PEM certificate');
  });
});

describe('desktop host and sidecar lifecycle', () => {
  test(
    'starts the sidecar, serves /api/health over http, and stops the sidecar on SIGTERM',
    async () => {
      const layout = await makeLayout();

      const observed = await runLifecycle(layout);

      expect(observed.healthyBeforeStop).toBe(true);
      expect(observed.exitCode).toBe(0);
      expect(observed.healthyAfterStop).toBe(false);
      expect(observed.sidecarRunning).toBe(false);
    },
    CHECK_TIMEOUT_MS + 30_000,
  );

  test(
    'derives the window host from a 0.0.0.0 bind: the gateway answers on 127.0.0.1 and stops on SIGTERM',
    async () => {
      const layout = await makeLayout('0.0.0.0');

      const observed = await runLifecycle(layout);

      expect(observed.healthyBeforeStop).toBe(true);
      expect(observed.exitCode).toBe(0);
      expect(observed.healthyAfterStop).toBe(false);
      expect(observed.sidecarRunning).toBe(false);
    },
    CHECK_TIMEOUT_MS + 30_000,
  );

  test(
    'refuses to spawn the sidecar when the port is busy',
    async () => {
      const layout = await makeLayout();
      assertNoRunningHost();
      const holder = Bun.listen({
        hostname: '127.0.0.1',
        port: layout.port,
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
        // The holder owned the port until now; once released, nothing may answer there.
        holder.stop(true);
        await expect(
          fetch(`http://127.0.0.1:${layout.port}/api/health`),
        ).rejects.toThrow();
      } finally {
        holder.stop(true);
      }
    },
    CHECK_TIMEOUT_MS,
  );
});
