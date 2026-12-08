import type { ChildProcess } from 'node:child_process';
import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Subject, firstValueFrom } from 'rxjs';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { ctlOk } from '../ctl.schema.js';
import { EXIT_TEMPFAIL } from '../process/exit-codes.js';
import { CHILD_REGISTRY } from './child-registry.js';
import { ChildProcessService } from './child-process.service.js';
import { CtlServer } from './ctl-server.service.js';
import { OnDemandRestart } from './on-demand-restart.service.js';
import { ProcessSignals } from './process-signals.service.js';
import { StdinCommandReader } from './stdin-command.reader.js';
import { SupervisorIpc } from './supervisor-ipc.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { ChildSlot, SupervisorState } from './supervisor.state.js';

@Injectable()
export class SupervisorService {
  private readonly exitCode$ = new Subject<number>();

  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(SupervisorState) private readonly state: SupervisorState,
    @Inject(ChildProcessService)
    private readonly children: ChildProcessService,
    @Inject(SupervisorIpc) private readonly ipc: SupervisorIpc,
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
    @Inject(ProcessSignals) private readonly signals: ProcessSignals,
    @Inject(StdinCommandReader)
    private readonly stdin: StdinCommandReader,
    @Inject(CtlServer) private readonly ctl: CtlServer,
    @Inject(OnDemandRestart) private readonly onDemand: OnDemandRestart,
    @Inject(ModuleRef) private readonly modules: ModuleRef,
  ) {}

  async run(): Promise<number> {
    const exitCode = firstValueFrom(this.exitCode$);
    this.state.slots = await Promise.all(
      CHILD_REGISTRY.map(async (spec) =>
        (await this.modules.resolve(ChildSlot)).bind(spec),
      ),
    );
    this.signals.onStop((signal) => this.stop(signal));
    this.signals.onStdoutClosed(() => this.stop('stdout closed'));
    this.stdin.start((why) => this.stop(why));
    await this.ctl.listen({
      restart: (name) =>
        this.onDemand.restart(name, (slot) => this.start(slot)),
      status: () =>
        ctlOk(
          this.state.slots
            .map((slot) => `${slot.spec.name} pid=${slot.proc?.pid ?? 'none'}`)
            .join('\n'),
        ),
    });
    for (const slot of this.state.slots) this.start(slot);
    return exitCode;
  }

  private get cfg(): ConfigData['supervisor'] {
    return this.config.supervisor;
  }

  private restarts(): number {
    const now = Date.now();
    return this.state.slots.reduce((sum, s) => sum + s.governor.count(now), 0);
  }

  private finish(code: number): void {
    const s = this.state;
    if (s.finished) return;
    s.finished = true;
    this.ctl.close();
    for (const slot of s.slots) slot.clearTimers();
    clearTimeout(s.graceTimer);
    this.output.flush(() => this.exitCode$.next(code));
  }

  private childGone(
    slot: ChildSlot,
    pid: number | undefined,
    detail: string,
  ): void {
    const s = this.state;
    if (s.finished) return;
    slot.proc = undefined;
    slot.ready = false;
    slot.clearTimers();
    if (s.stopping) {
      if (s.slots.some((other) => other.proc !== undefined)) return;
      clearTimeout(s.graceTimer);
      this.output.emit('stopped');
      return this.finish(0);
    }
    if (slot.restarting) return; // on-demand restart: ctl starts the new child, no budget taken
    this.output.log(`${slot.spec.name} ${pid ?? '?'} ${detail}`);
    const now = Date.now();
    if (slot.governor.exhausted(now)) {
      this.output.emit('failed', {
        restarts: slot.governor.count(now),
        child: slot.spec.name,
      });
      for (const other of s.slots) {
        other.clearTimers();
        if (other.proc !== undefined) this.children.killGroup(other.proc);
      }
      return this.finish(EXIT_TEMPFAIL);
    }
    const delayMs = slot.governor.delayFor(now);
    slot.governor.record(now);
    if (s.announced !== 'restarting') {
      s.announced = 'restarting';
      this.output.emit('restarting', {
        restarts: slot.governor.count(now),
        delayMs,
        reason: detail,
        child: slot.spec.name,
      });
    }
    slot.restartTimer = setTimeout(() => this.start(slot), delayMs);
  }

  // `running` is announced once, when every child is ready (and, for pinged children, has answered).
  private childReady(slot: ChildSlot, c: ChildProcess): void {
    const s = this.state;
    slot.ready = true;
    clearTimeout(slot.readyTimer);
    for (const wake of slot.readyWaiters.splice(0)) wake();
    if (s.stopping) return;
    slot.stableTimer = setTimeout(
      () => slot.governor.reset(),
      this.cfg.stableResetMs,
    );
    if (c.pid === undefined || !s.slots.every((other) => other.ready)) return;
    s.announced = 'running';
    this.output.emit('running', {
      childPid: s.slots[0]?.proc?.pid,
      restarts: this.restarts(),
      children: Object.fromEntries(
        s.slots.map((other) => [other.spec.name, other.proc?.pid]),
      ),
    });
  }

  private start(slot: ChildSlot): void {
    const s = this.state;
    if (s.stopping) return;
    const name = slot.spec.name;
    let c: ChildProcess;
    try {
      c = this.children.spawnChild(name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.log(`${name} error: ${message}`);
      if (s.first) this.announceStarting(undefined);
      this.childGone(slot, undefined, `spawn failed: ${message}`);
      return;
    }
    slot.proc = c;
    let ready = false;
    let exitSeen = false;
    const settle = (detail: string): void => {
      if (exitSeen) return;
      exitSeen = true;
      if (c !== slot.proc) return;
      this.childGone(slot, c.pid, detail);
    };
    if (s.first) this.announceStarting(c.pid);
    slot.readyTimer = setTimeout(() => {
      this.output.log(
        `ready timeout after ${this.cfg.readyTimeoutMs} ms, killing ${name} ${c.pid}`,
      );
      this.children.killGroup(c);
    }, this.cfg.readyTimeoutMs);
    this.ipc.onMessage(c, (message) => {
      if (c !== slot.proc || ready) return;
      if (message.kind === 'ready' && slot.spec.ping) {
        this.ipc.sendPing(c);
        return;
      }
      if (message.kind === (slot.spec.ping ? 'pong' : 'ready')) {
        if (slot.spec.ping) this.output.log(`${name} pong`);
        ready = true;
        this.childReady(slot, c);
      }
    });
    c.on('error', (error) => {
      this.output.log(`${name} error: ${error.message}`);
      if (c.pid === undefined) settle(`spawn failed: ${error.message}`);
    });
    c.on('exit', (code, signal) =>
      settle(
        `exited code=${code} signal=${signal}${ready ? '' : ' before ready'}`,
      ),
    );
  }

  private announceStarting(childPid: number | undefined): void {
    this.state.first = false;
    this.state.announced = 'starting';
    this.output.emit('starting', childPid === undefined ? {} : { childPid });
  }

  private stop(why: string): void {
    const s = this.state;
    if (s.stopping || s.finished) return;
    s.stopping = true;
    this.output.log(`stopping (${why})`);
    const alive = s.slots.filter((slot) => slot.proc !== undefined);
    for (const slot of s.slots) slot.clearTimers();
    if (alive.length === 0) {
      this.output.emit('stopped');
      return this.finish(0);
    }
    for (const slot of alive) this.ipc.sendShutdown(slot.proc!);
    s.graceTimer = setTimeout(() => {
      for (const slot of alive) {
        if (slot.proc === undefined) continue;
        this.output.log(
          `${slot.spec.name} ${slot.proc.pid} ignored shutdown for ${this.cfg.stopGraceMs} ms, killing its process group`,
        );
        this.children.killGroup(slot.proc);
      }
    }, this.cfg.stopGraceMs);
  }
}
