import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { selfSigned } from './self-signed.js';
import {
  childStartup,
  exists,
  freePort,
  netConfig,
  portOpen,
  runGateway,
  startupFailure,
  withGatewayBase,
  withSupervisor,
} from './support.js';

const tlsBlock = { keyFile: 'gw-private', certFile: 'gw-public' };

async function writeTlsFiles(dir: string, only?: 'key' | 'cert') {
  const { keyPem, certPem } = selfSigned();
  await mkdir(join(dir, 'certs'), { recursive: true });
  if (only !== 'cert')
    await writeFile(join(dir, 'certs', tlsBlock.keyFile), keyPem);
  if (only !== 'key')
    await writeFile(join(dir, 'certs', tlsBlock.certFile), certPem);
  return certPem;
}

test('without a tls block the gateway serves plain http on net.port', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    const outcome = await runGateway(dir, port, async (base) => ({
      base,
      res: await fetch(`${base}/api/health`),
    }));
    expect(outcome.base).toBe(`http://127.0.0.1:${port}`);
    expect(outcome.res.status).toBe(200);
    expect(await outcome.res.json()).toEqual({ status: 'ok' });
    expect(await exists(join(dir, 'certs'))).toBe(false);
  });
});

test('with tls files the gateway serves https on net.port, trusted only through the configured certificate, and starts no redirect listener', async () => {
  await withGatewayBase(
    async ({ dir, port }) => {
      const certPem = await writeTlsFiles(dir);
      const outcome = await runGateway(dir, port, async (base) => ({
        base,
        trusted: await fetch(`${base}/api/health`, {
          tls: { ca: certPem },
        } as RequestInit),
        untrusted: await fetch(`${base}/api/health`).then(
          () => 'answered',
          () => 'refused',
        ),
        plainHttp: await fetch(`http://127.0.0.1:${port}/`, {
          redirect: 'manual',
        }).then(
          (res) => res.status,
          () => 'refused',
        ),
      }));
      expect(outcome.base).toBe(`https://127.0.0.1:${port}`);
      expect(outcome.trusted.status).toBe(200);
      expect(await outcome.trusted.json()).toEqual({ status: 'ok' });
      expect(outcome.untrusted).toBe('refused');
      expect(outcome.plainHttp).toBe('refused');
    },
    { tls: tlsBlock },
  );
});

test.each([
  ['key file', 'cert' as const],
  ['certificate file', 'key' as const],
  ['both files', undefined],
])(
  'a configured tls %s missing exits 70 with one tls line, never listens and creates no certificate',
  async (_label, present) => {
    await withGatewayBase(
      async ({ dir, port }) => {
        if (present !== undefined) await writeTlsFiles(dir, present);
        const run = await childStartup(dir, port);
        expect(run.code).toBe(70);
        expect(run.stderr).toStartWith('tls: ');
        expect(run.stderr.trim().split('\n')).toHaveLength(1);
        expect(run.listening).toBe(false);
        expect(await exists(join(dir, 'certs', tlsBlock.keyFile))).toBe(
          present === 'key',
        );
        expect(await exists(join(dir, 'certs', tlsBlock.certFile))).toBe(
          present === 'cert',
        );
      },
      { tls: tlsBlock },
    );
  },
);

test('the supervisor with a configured but missing tls file never reports running and never listens', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 1 },
    async ({ proc, port, statuses }) => {
      const code = await proc.exited;
      return {
        code,
        states: statuses().map((s) => s.state),
        listening: await portOpen(port),
      };
    },
    async () => {},
    tlsBlock,
  );
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual(['starting', 'restarting', 'failed']);
  expect(outcome.listening).toBe(false);
});

test.each([
  [
    'a key file with a separator',
    { keyFile: 'a/gw-private', certFile: 'gw-public' },
    'tls.keyFile',
  ],
  [
    'an empty certificate file',
    { keyFile: 'gw-private', certFile: '' },
    'tls.certFile',
  ],
  ['the removed extraNames entry', { extraNames: [] }, 'tls'],
])(
  'a tls block with %s exits 78 naming the field',
  async (_label, tls, field) => {
    const { code, stderr } = await startupFailure(
      netConfig(await freePort(), {}, undefined, tls),
    );
    expect(code).toBe(78);
    expect(stderr).toStartWith('config: ');
    expect(stderr).toContain(field);
  },
);

test('a net block that still carries httpPort and httpsPort exits 78', async () => {
  const port = await freePort();
  const { code, stderr } = await startupFailure(
    netConfig(port, { httpPort: port, httpsPort: port + 1 }),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('net');
});
