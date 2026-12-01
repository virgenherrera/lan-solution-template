import { type ChildProcess, spawn } from 'node:child_process';
import { isCompiled } from '@lan-solution-template/config';
import type { ConfigData } from '@lan-solution-template/config';
import { parseIpcMessage, stdinCommandSchema } from '../ipc.schema.js';
import { RestartBudget, backoffMs } from './restart-policy.js';

export const EXIT_FAILED = 75;

type State = 'starting' | 'running' | 'restarting' | 'failed' | 'stopped';

const log = (message: string): void => {
  process.stderr.write(`supervisor: ${message}\n`);
};

// stdout carries only these lines.
const emit = (state: State, extra: Record<string, unknown> = {}): void => {
  process.stdout.write(
    `${JSON.stringify({ kind: 'status', state, ...extra })}\n`,
  );
};

// R8 (ADR-001): under `bun run` execPath is bun, so the script path comes first; the compiled binary takes the role flag directly.
const childArgs = (): string[] => [
  ...(isCompiled() ? [] : [Bun.main]),
  '--service',
  'gateway',
];

const killGroup = (child: ChildProcess): void => {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // ESRCH: the group is already gone.
  }
};

// Runs the gateway as a supervised child until it fails (resolves 75) or a stop is requested (resolves 0).
// checkCerts runs every supervisor.certCheckIntervalMs; it returns a reason when the leaf changed, and the child is then restarted as a planned restart.
export function runSupervisor(
  cfg: ConfigData['supervisor'],
  checkCerts: () => string | undefined,
): Promise<number> {
  return new Promise((resolve) => {
    const budget = new RestartBudget(cfg.restartWindowMs, cfg.maxRestarts);
    let child: ChildProcess | undefined;
    // The child being replaced by a planned restart: it has the shutdown message and is not counted as a failure.
    let retiring: ChildProcess | undefined;
    let childReady = false;
    let pendingReason: string | undefined;
    let certTimer: Timer | undefined;
    let stopping = false;
    let finished = false;
    let first = true;
    let readyTimer: Timer | undefined;
    let stableTimer: Timer | undefined;
    let restartTimer: Timer | undefined;
    let graceTimer: Timer | undefined;

    const finish = (code: number): void => {
      if (finished) return;
      finished = true;
      clearTimeout(readyTimer);
      clearTimeout(stableTimer);
      clearTimeout(restartTimer);
      clearTimeout(graceTimer);
      clearInterval(certTimer);
      process.stdout.write('', () => resolve(code));
    };

    // One path for a child that ended: exit, error or a spawn that threw. Stops, or counts the failure and schedules a restart.
    const childGone = (pid: number | undefined, detail: string): void => {
      child = undefined;
      childReady = false;
      clearTimeout(readyTimer);
      clearTimeout(stableTimer);
      if (stopping) {
        clearTimeout(graceTimer);
        emit('stopped');
        return finish(0);
      }
      log(`child ${pid ?? '?'} ${detail}`);
      const now = Date.now();
      if (budget.exhausted(now)) {
        emit('failed', { restarts: budget.count(now) });
        return finish(EXIT_FAILED);
      }
      const delayMs = backoffMs(
        budget.count(now),
        cfg.restartBackoffBaseMs,
        Math.random(),
      );
      budget.record(now);
      emit('restarting', {
        restarts: budget.count(now),
        delayMs,
        reason: detail,
      });
      restartTimer = setTimeout(start, delayMs);
    };

    // Planned restart (the leaf was renewed): the old child gets the shutdown message and the next child starts only after it has exited.
    // Not a failure: the restart budget is not touched.
    const renewChild = (reason: string): void => {
      const old = child;
      if (old === undefined || stopping || finished) return;
      pendingReason = undefined;
      childReady = false;
      child = undefined;
      retiring = old;
      clearTimeout(readyTimer);
      clearTimeout(stableTimer);
      emit('restarting', { reason, restarts: budget.count(Date.now()) });
      const kill = setTimeout(() => {
        log(
          `child ${old.pid} ignored shutdown for ${cfg.stopGraceMs} ms, killing its process group`,
        );
        killGroup(old);
      }, cfg.stopGraceMs);
      old.once('exit', () => {
        clearTimeout(kill);
        retiring = undefined;
        if (stopping) {
          emit('stopped');
          return finish(0);
        }
        start();
      });
      try {
        old.send({ kind: 'shutdown' });
      } catch {
        // The channel is gone: the kill timer ends the child.
      }
    };

    // Every supervisor.certCheckIntervalMs: the same certificate check as the boot. A failure is logged and never stops the supervisor.
    const tick = (): void => {
      if (stopping || finished) return;
      try {
        pendingReason = checkCerts() ?? pendingReason;
      } catch (error) {
        log(
          `certificate check failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (pendingReason !== undefined && childReady) renewChild(pendingReason);
    };

    const onExit = (exited: ChildProcess, detail: string): void => {
      if (exited !== child) return;
      childGone(exited.pid, detail);
    };

    function start(): void {
      if (stopping) return;
      let c: ChildProcess;
      try {
        c = spawn(process.execPath, childArgs(), {
          shell: false,
          stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
          serialization: 'advanced',
          detached: true,
        });
      } catch (error) {
        // A synchronous spawn failure takes the same path as an asynchronous 'error' before 'exit'.
        const message = error instanceof Error ? error.message : String(error);
        log(`child error: ${message}`);
        if (first) emit('starting');
        first = false;
        childGone(undefined, `spawn failed: ${message}`);
        return;
      }
      child = c;
      let ready = false;
      let exitSeen = false;
      const settle = (detail: string): void => {
        if (exitSeen) return;
        exitSeen = true;
        onExit(c, detail);
      };
      if (first) emit('starting', { childPid: c.pid });
      first = false;
      readyTimer = setTimeout(() => {
        log(
          `ready timeout after ${cfg.readyTimeoutMs} ms, killing child ${c.pid}`,
        );
        killGroup(c);
      }, cfg.readyTimeoutMs);
      c.on('message', (message: unknown) => {
        if (c !== child || ready || parseIpcMessage(message)?.kind !== 'ready')
          return;
        ready = true;
        childReady = true;
        clearTimeout(readyTimer);
        if (stopping) return;
        emit('running', {
          childPid: c.pid,
          restarts: budget.count(Date.now()),
        });
        stableTimer = setTimeout(() => budget.reset(), cfg.stableResetMs);
        // A leaf renewed while this child was starting: it may have loaded the old one.
        if (pendingReason !== undefined) renewChild(pendingReason);
      });
      c.on('error', (error) => {
        log(`child error: ${error.message}`);
        if (c.pid === undefined) settle(`spawn failed: ${error.message}`);
      });
      c.on('exit', (code, signal) =>
        settle(
          `exited code=${code} signal=${signal}${ready ? '' : ' before ready'}`,
        ),
      );
    }

    const stop = (why: string): void => {
      if (stopping || finished) return;
      stopping = true;
      log(`stopping (${why})`);
      clearTimeout(restartTimer);
      clearTimeout(readyTimer);
      clearTimeout(stableTimer);
      const c = child ?? retiring;
      if (c === undefined) {
        emit('stopped');
        return finish(0);
      }
      try {
        c.send({ kind: 'shutdown' });
      } catch {
        // The channel is gone: the grace timer ends the child.
      }
      graceTimer = setTimeout(() => {
        log(
          `child ${c.pid} ignored shutdown for ${cfg.stopGraceMs} ms, killing its process group`,
        );
        killGroup(c);
      }, cfg.stopGraceMs);
    };

    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
      process.on(signal, () => stop(signal));
    process.stdout.on('error', () => stop('stdout closed'));

    let buffered = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      buffered += chunk;
      let newline = buffered.indexOf('\n');
      while (newline >= 0) {
        const line = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf('\n');
        if (line === '') continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          log('stdin: invalid line dropped');
          continue;
        }
        if (stdinCommandSchema.safeParse(parsed).success)
          stop('stdin shutdown');
        else log('stdin: unknown command dropped');
      }
    });
    process.stdin.on('end', () => stop('stdin eof'));

    certTimer = setInterval(tick, cfg.certCheckIntervalMs);
    start();
  });
}
