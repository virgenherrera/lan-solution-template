import { expect, test } from 'bun:test';
import {
  type Status,
  alive,
  gone,
  lastRunningPid,
  reachable,
  runningCount,
  withSupervisor,
} from './support.js';

type Stdin = { write(s: string): number; flush(): unknown; end(): unknown };

test('stdout carries only JSON status lines and the gateway answers as soon as the first running line is read', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ port, lines, statuses, until }) => {
      const seen = await until(() => runningCount(statuses) >= 1);
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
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
  const holders = await withSupervisor(
    {},
    async ({ proc, statuses, until }) => {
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
    },
  );
  expect(holders).toHaveLength(1);
});

test('stdin shutdown exits 0, reports stopped, closes the port and ends the child', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ proc, port, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const childPid = lastRunningPid(statuses);
      const stdin = proc.stdin as Stdin;
      stdin.write('{"kind":"shutdown"}\n');
      stdin.flush();
      const code = await proc.exited;
      return {
        code,
        open: await reachable(`http://127.0.0.1:${port}/`),
        childAlive: alive(childPid),
        last: statuses().at(-1)!.state,
      };
    },
  );
  expect(outcome).toEqual({
    code: 0,
    open: false,
    childAlive: false,
    last: 'stopped',
  });
});

test('stdin EOF exits 0, reports stopped, closes the port and ends the child', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ proc, port, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const childPid = lastRunningPid(statuses);
      await (proc.stdin as Stdin).end();
      const code = await proc.exited;
      return {
        code,
        open: await reachable(`http://127.0.0.1:${port}/`),
        childAlive: alive(childPid),
        last: statuses().at(-1)!.state,
      };
    },
  );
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
    async ({ proc, statuses, stderr, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const stdin = proc.stdin as Stdin;
      stdin.write('not json\n');
      stdin.flush();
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
    async ({ port, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const first = lastRunningPid(statuses);
      process.kill(first, 'SIGKILL');
      const again = await until(() => runningCount(statuses) >= 2);
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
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
    async ({ proc, statuses, childPids, until }) => {
      for (let kill = 1; kill <= 3; kill += 1) {
        await until(() => runningCount(statuses) >= kill);
        process.kill(lastRunningPid(statuses), 'SIGKILL');
      }
      const code = await proc.exited;
      return {
        code,
        states: statuses().map((s) => s.state),
        anyAlive: childPids().some(alive),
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
    async ({ proc, statuses, until }) => {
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
  expect(outcome.stderr).not.toContain('ready timeout');
});

test('killing the supervisor with SIGKILL makes the child exit', async () => {
  const outcome = await withSupervisor(
    {},
    async ({ proc, statuses, until }) => {
      await until(() => runningCount(statuses) >= 1);
      const childPid = lastRunningPid(statuses);
      const before = alive(childPid);
      process.kill(proc.pid, 'SIGKILL');
      await proc.exited;
      return { before, gone: await gone([childPid], 8000) };
    },
  );
  expect(outcome).toEqual({ before: true, gone: true });
});
