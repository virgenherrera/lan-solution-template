import { expect, test } from 'bun:test';
import {
  alive,
  children,
  ctlPids,
  exists,
  makeBase,
  runCtl,
  runningCount,
  withSupervisor,
} from './support.js';
import { rm } from 'node:fs/promises';

type Stdin = { write(s: string): number; flush(): unknown };

test.each(['gateway', 'extension-host'] as const)(
  'ctl restart %s gives that child a new pid, keeps the other pid and the gateway answers health',
  async (service) => {
    const other = service === 'gateway' ? 'extension-host' : 'gateway';
    const outcome = await withSupervisor(
      {},
      async ({ dir, port, statuses, until }) => {
        await until(() => runningCount(statuses) >= 1);
        const before = { ...children(statuses) };
        const run = await runCtl(dir, ['restart', service]);
        await until(() => runningCount(statuses) >= 2);
        const after = { ...children(statuses) };
        const res = await fetch(`http://127.0.0.1:${port}/api/health`);
        return {
          run,
          before,
          after,
          status: res.status,
          oldAlive: alive(before[service]!),
          states: statuses().map((s) => s.state),
        };
      },
    );
    expect(outcome.run.code).toBe(0);
    expect(outcome.run.stdout).toBe(
      `ok ${service} old=${outcome.before[service]} new=${outcome.after[service]}\n`,
    );
    expect(outcome.after[service]).not.toBe(outcome.before[service]);
    expect(outcome.after[other]).toBe(outcome.before[other]!);
    expect(outcome.status).toBe(200);
    expect(outcome.oldAlive).toBe(false);
    expect(outcome.states).toEqual([
      'starting',
      'running',
      'restarting',
      'running',
    ]);
  },
);

test('on-demand restarts do not consume the restart budget', async () => {
  const outcome = await withSupervisor(
    { maxRestarts: 2 },
    async ({ dir, proc, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      for (let n = 1; n <= 3; n += 1) {
        await runCtl(dir, ['restart', 'gateway']);
        await until(() => runningCount(statuses) >= 1 + n);
      }
      for (let kill = 1; kill <= 3; kill += 1) {
        await until(() => runningCount(statuses) >= 3 + kill);
        process.kill(children(statuses).gateway!, 'SIGKILL');
      }
      const code = await proc.exited;
      return { code, states: statuses().map((s) => s.state) };
    },
  );
  const cycle = ['restarting', 'running'];
  expect(outcome.code).toBe(75);
  expect(outcome.states).toEqual([
    'starting',
    'running',
    ...cycle,
    ...cycle,
    ...cycle,
    ...cycle,
    ...cycle,
    'failed',
  ]);
});

test('ctl restart of an unknown service exits 1 and changes no pid', async () => {
  const outcome = await withSupervisor({}, async ({ dir, statuses, until }) => {
    await until(() => runningCount(statuses) >= 1);
    const before = await runCtl(dir, ['status']);
    const run = await runCtl(dir, ['restart', 'nope']);
    const after = await runCtl(dir, ['status']);
    return { before, run, after, running: runningCount(statuses) };
  });
  expect(outcome.run.code).toBe(1);
  expect(outcome.run.stdout).toBe('');
  expect(outcome.run.stderr).toBe(
    "error: unknown service 'nope' (known: gateway, extension-host)\n",
  );
  expect(ctlPids(outcome.after.stdout)).toEqual(ctlPids(outcome.before.stdout));
  expect(outcome.running).toBe(1);
});

test('ctl with an unknown command exits 1 with the command list', async () => {
  const run = await withSupervisor({}, async ({ dir, statuses, until }) => {
    await until(() => runningCount(statuses) >= 1);
    return runCtl(dir, ['bogus']);
  });
  expect(run.code).toBe(1);
  expect(run.stdout).toBe('');
  expect(run.stderr).toBe(
    "error: unknown command 'bogus' (restart <service> | status)\n",
  );
});

test('ctl status exits 0 and prints each child with its pid', async () => {
  const outcome = await withSupervisor({}, async ({ dir, statuses, until }) => {
    await until(() => runningCount(statuses) >= 1);
    return { run: await runCtl(dir, ['status']), pids: children(statuses) };
  });
  expect(outcome.run.code).toBe(0);
  expect(outcome.run.stdout).toBe(
    `gateway pid=${outcome.pids.gateway}\nextension-host pid=${outcome.pids['extension-host']}\n`,
  );
});

test('ctl without a running supervisor exits 70 with one stderr line', async () => {
  const dir = await makeBase(null);
  try {
    const run = await runCtl(dir, ['status']);
    expect(run.code).toBe(70);
    expect(run.stdout).toBe('');
    expect(run.stderr).toMatch(
      /^ctl: no supervisor reachable at \/\S+\.sock \(ENOENT\)\n$/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('stopping the supervisor removes the control socket', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ proc, statuses, stderr, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const path = /supervisor: ctl socket (\S+)\n/.exec(stderr())?.[1] ?? '';
      const during = await exists(path);
      (proc.stdin as Stdin).write('{"kind":"shutdown"}\n');
      (proc.stdin as Stdin).flush();
      const code = await proc.exited;
      return { during, code, after: await exists(path) };
    },
  );
  expect(outcome).toEqual({ during: true, code: 0, after: false });
});
