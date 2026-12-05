import { expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  Watch,
  alive,
  children,
  gone,
  makeBase,
  runningCount,
  withSupervisor,
} from './support.js';

test('both children run, the extension host answers the ping and the pong is recorded', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ statuses, stderr, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const pids = children(statuses);
      return {
        pids,
        states: statuses().map((s) => s.state),
        stderr: stderr(),
        alive: Object.values(pids).map(alive),
      };
    },
  );
  expect(Object.keys(outcome.pids)).toEqual(['gateway', 'extension-host']);
  expect(outcome.alive).toEqual([true, true]);
  expect(outcome.states).toEqual(['starting', 'running']);
  expect(outcome.stderr).toContain('extension-host pong');
});

test('an extension host killed alone is restarted while the gateway keeps its pid', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ port, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const first = children(statuses);
      process.kill(first['extension-host']!, 'SIGKILL');
      const again = await until(() => runningCount(statuses) >= 2);
      const second = children(statuses);
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      return {
        again,
        first,
        second,
        status: res.status,
        states: statuses().map((s) => s.state),
        restarting: statuses().find((s) => s.state === 'restarting'),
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
  expect(outcome.restarting?.child).toBe('extension-host');
  expect(outcome.second.gateway).toBe(outcome.first.gateway!);
  expect(outcome.second['extension-host']).not.toBe(
    outcome.first['extension-host']!,
  );
  expect(outcome.status).toBe(200);
});

test('a gateway killed alone is restarted while the extension host keeps its pid', async () => {
  const outcome = await withSupervisor({}, async ({ statuses, until }) => {
    await until(() => runningCount(statuses) >= 1);
    const first = children(statuses);
    process.kill(first.gateway!, 'SIGKILL');
    const again = await until(() => runningCount(statuses) >= 2);
    return { again, first, second: children(statuses) };
  });
  expect(outcome.again).toBe(true);
  expect(outcome.second['extension-host']).toBe(
    outcome.first['extension-host']!,
  );
  expect(outcome.second.gateway).not.toBe(outcome.first.gateway!);
});

test.each(['never-ready', 'no-pong'] as const)(
  'an extension host that fails with %s ends in failed with exit 75 and no child survives',
  async (fault) => {
    const outcome = await withSupervisor(
      { readyTimeoutMs: 5000, maxRestarts: 1 },
      async ({ proc, statuses, stderr, childPids }) => {
        const code = await proc.exited;
        return {
          code,
          states: statuses().map((s) => s.state),
          stderr: stderr(),
          gatewayGone: await gone(childPids(), 5000),
        };
      },
      async () => {},
      undefined,
      fault,
    );
    expect(outcome.code).toBe(75);
    expect(outcome.states.at(-1)).toBe('failed');
    expect(outcome.stderr).toContain('ready timeout after 5000 ms');
    expect(outcome.gatewayGone).toBe(true);
  },
);

test('the extension host role sends ready and answers a ping with a pong', async () => {
  const dir = await makeBase(null);
  const seen: unknown[] = [];
  const watch = new Watch();
  const child = Bun.spawn(
    [join(dir, 'api-gateway'), '--service', 'extension-host'],
    {
      cwd: dir,
      env: {},
      stdout: 'ignore',
      stderr: 'ignore',
      ipc(message) {
        seen.push(message);
        watch.notify();
      },
    },
  );
  try {
    const ready = await watch.waitFor(() => seen.length >= 1, 8000);
    child.send({ kind: 'ping' });
    const ponged = await watch.waitFor(() => seen.length >= 2, 8000);
    expect(ready).toBe(true);
    expect(ponged).toBe(true);
    expect(seen).toEqual([{ kind: 'ready' }, { kind: 'pong' }]);
  } finally {
    child.kill();
    await child.exited;
    await rm(dir, { recursive: true, force: true });
  }
});
