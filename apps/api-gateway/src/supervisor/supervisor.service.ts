import type { ChildProcess } from 'node:child_process';
import type { ConfigData } from '@lan-solution-template/config';
import { EXIT_TEMPFAIL } from '../process/exit-codes.js';
import { ChildProcessService } from './child-process.service.js';
import { ProcessSignals } from './process-signals.service.js';
import { RestartGovernor } from './restart-governor.service.js';
import { StdinCommandReader } from './stdin-command.reader.js';
import { SupervisorIpc } from './supervisor-ipc.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { SupervisorState } from './supervisor.state.js';

export class SupervisorService {
  private resolveRun: ((code: number) => void) | undefined = undefined;

  constructor(
    private readonly config: ConfigData,
    private readonly state: SupervisorState,
    private readonly children: ChildProcessService,
    private readonly governor: RestartGovernor,
    private readonly ipc: SupervisorIpc,
    private readonly output: SupervisorOutput,
    private readonly signals: ProcessSignals,
    private readonly stdin: StdinCommandReader,
  ) {}

  run(): Promise<number> {
    return new Promise((resolve) => {
      this.resolveRun = resolve;
      this.signals.onStop((signal) => this.stop(signal));
      this.signals.onStdoutClosed(() => this.stop('stdout closed'));
      this.stdin.start((why) => this.stop(why));
      this.start();
    });
  }

  private get cfg(): ConfigData['supervisor'] {
    return this.config.supervisor;
  }

  private finish(code: number): void {
    const s = this.state;
    if (s.finished) return;
    s.finished = true;
    clearTimeout(s.readyTimer);
    clearTimeout(s.stableTimer);
    clearTimeout(s.restartTimer);
    clearTimeout(s.graceTimer);
    const resolve = this.resolveRun;
    this.output.flush(() => resolve?.(code));
  }

  private childGone(pid: number | undefined, detail: string): void {
    const s = this.state;
    s.child = undefined;
    s.childReady = false;
    clearTimeout(s.readyTimer);
    clearTimeout(s.stableTimer);
    if (s.stopping) {
      clearTimeout(s.graceTimer);
      this.output.emit('stopped');
      return this.finish(0);
    }
    this.output.log(`child ${pid ?? '?'} ${detail}`);
    const now = Date.now();
    if (this.governor.exhausted(now)) {
      this.output.emit('failed', { restarts: this.governor.count(now) });
      return this.finish(EXIT_TEMPFAIL);
    }
    const delayMs = this.governor.delayFor(now);
    this.governor.record(now);
    this.output.emit('restarting', {
      restarts: this.governor.count(now),
      delayMs,
      reason: detail,
    });
    s.restartTimer = setTimeout(() => this.start(), delayMs);
  }

  private start(): void {
    const s = this.state;
    if (s.stopping) return;
    let c: ChildProcess;
    try {
      c = this.children.spawnGateway();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.log(`child error: ${message}`);
      if (s.first) this.output.emit('starting');
      s.first = false;
      this.childGone(undefined, `spawn failed: ${message}`);
      return;
    }
    s.child = c;
    let ready = false;
    let exitSeen = false;
    const settle = (detail: string): void => {
      if (exitSeen) return;
      exitSeen = true;
      if (c !== s.child) return;
      this.childGone(c.pid, detail);
    };
    if (s.first) this.output.emit('starting', { childPid: c.pid });
    s.first = false;
    s.readyTimer = setTimeout(() => {
      this.output.log(
        `ready timeout after ${this.cfg.readyTimeoutMs} ms, killing child ${c.pid}`,
      );
      this.children.killGroup(c);
    }, this.cfg.readyTimeoutMs);
    this.ipc.onReady(c, () => {
      if (c !== s.child || ready) return;
      ready = true;
      s.childReady = true;
      clearTimeout(s.readyTimer);
      if (s.stopping) return;
      this.output.emit('running', {
        childPid: c.pid,
        restarts: this.governor.count(Date.now()),
      });
      s.stableTimer = setTimeout(
        () => this.governor.reset(),
        this.cfg.stableResetMs,
      );
    });
    c.on('error', (error) => {
      this.output.log(`child error: ${error.message}`);
      if (c.pid === undefined) settle(`spawn failed: ${error.message}`);
    });
    c.on('exit', (code, signal) =>
      settle(
        `exited code=${code} signal=${signal}${ready ? '' : ' before ready'}`,
      ),
    );
  }

  private stop(why: string): void {
    const s = this.state;
    if (s.stopping || s.finished) return;
    s.stopping = true;
    this.output.log(`stopping (${why})`);
    clearTimeout(s.restartTimer);
    clearTimeout(s.readyTimer);
    clearTimeout(s.stableTimer);
    const c = s.child;
    if (c === undefined) {
      this.output.emit('stopped');
      return this.finish(0);
    }
    this.ipc.sendShutdown(c);
    s.graceTimer = setTimeout(() => {
      this.output.log(
        `child ${c.pid} ignored shutdown for ${this.cfg.stopGraceMs} ms, killing its process group`,
      );
      this.children.killGroup(c);
    }, this.cfg.stopGraceMs);
  }
}
