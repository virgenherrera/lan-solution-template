import { expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  freePort,
  makeBase,
  netConfig,
  reachable,
  runUntilExit,
  startupFailure,
  withGateway,
} from './support.js';
import { rm } from 'node:fs/promises';

test('missing config exits 78, names the path on stderr and never listens', async () => {
  const port = await freePort();
  const { dir, code, stderr } = await startupFailure(null, [`PORT=${port}`]);
  const open = await reachable(`http://127.0.0.1:${port}/api/health`);
  expect(code).toBe(78);
  expect(stderr).toStartWith(`config: ${join(dir, 'config', 'config.json')}: `);
  expect(stderr.trim().split('\n')).toHaveLength(1);
  expect(open).toBe(false);
});

test('a missing config directory is not created by the boot', async () => {
  const { code, hasConfig } = await startupFailure(null);
  expect(code).toBe(78);
  expect(hasConfig).toBe(false);
});

test('a config with an unknown key exits 78', async () => {
  const { code, stderr } = await startupFailure(
    netConfig(await freePort(), { extra: true }),
  );
  expect(code).toBe(78);
  expect(stderr).toStartWith('config: ');
});

test('a port out of range exits 78', async () => {
  const { code, stderr } = await startupFailure(netConfig(70000));
  expect(code).toBe(78);
  expect(stderr).toContain('net.port');
});

test('a PORT env different from the config is ignored', async () => {
  const other = await freePort();
  const res = await withGateway(
    (base) => fetch(`${base}/api/health`),
    [`PORT=${other}`],
  );
  const otherOpen = await reachable(`http://127.0.0.1:${other}/api/health`);
  expect(res.status).toBe(200);
  expect(otherOpen).toBe(false);
});

test('a config without the supervisor block exits 78 naming the block', async () => {
  const port = await freePort();
  const withoutBlock = JSON.stringify({
    net: { bind: '127.0.0.1', port },
    db: { engine: 'sqlite', file: 'app.sqlite' },
  });
  const { code, stderr } = await startupFailure(withoutBlock);
  expect(code).toBe(78);
  expect(stderr).toContain('supervisor');
});

test('an unknown argument exits 2 with a usage line', async () => {
  const dir = await makeBase(null);
  try {
    const run = await runUntilExit(dir, {
      args: ['--bogus'],
      timeoutMs: 30_000,
    });
    expect(run.code).toBe(2);
    expect(run.stderr).toBe(
      'usage: api-gateway [--service gateway|extension-host | ctl restart <service> | ctl status]\n',
    );
    expect(run.stdout).toBe('');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
