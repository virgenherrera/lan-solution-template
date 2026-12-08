import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { type CtlReply, ctlError, ctlOk } from '../ctl.schema.js';
import { CHILD_NAMES } from './child-registry.js';
import { ChildProcessService } from './child-process.service.js';
import { SupervisorIpc } from './supervisor-ipc.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { type ChildSlot, SupervisorState } from './supervisor.state.js';

// `ctl restart <service>`: stop one child (IPC shutdown, process-group kill after stopGraceMs), start a new one and
// answer once it is ready. It never touches the slot's restart budget: the exit of the old child is not a failure.
@Injectable()
export class OnDemandRestart {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: ConfigData,
    @Inject(SupervisorState) private readonly state: SupervisorState,
    @Inject(ChildProcessService)
    private readonly children: ChildProcessService,
    @Inject(SupervisorIpc) private readonly ipc: SupervisorIpc,
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
  ) {}

  async restart(
    name: string,
    start: (slot: ChildSlot) => void,
  ): Promise<CtlReply> {
    const s = this.state;
    const slot = s.slots.find((candidate) => candidate.spec.name === name);
    if (slot === undefined)
      return ctlError(
        `error: unknown service '${name}' (known: ${CHILD_NAMES.join(', ')})`,
      );
    if (s.stopping || s.finished)
      return ctlError('error: supervisor is stopping');
    if (slot.restarting)
      return ctlError(`error: restart of ${name} already in progress`);
    slot.restarting = true;
    const old = slot.proc;
    this.announce(slot);
    slot.clearTimers();
    slot.ready = false;
    try {
      if (old !== undefined) await this.stopChild(old);
    } finally {
      slot.restarting = false;
    }
    if (s.stopping || s.finished)
      return ctlError('error: supervisor is stopping');
    const ready = this.untilReady(slot);
    start(slot);
    const isReady = await ready;
    return isReady
      ? ctlOk(`ok ${name} old=${old?.pid ?? 'none'} new=${slot.proc?.pid}`)
      : ctlError(`error: ${name} was not ready after the restart`);
  }

  private announce(slot: ChildSlot): void {
    const s = this.state;
    if (s.announced === 'restarting') return;
    s.announced = 'restarting';
    this.output.emit('restarting', {
      restarts: slot.governor.count(Date.now()),
      delayMs: 0,
      reason: 'on-demand restart',
      child: slot.spec.name,
    });
  }

  private untilReady(slot: ChildSlot): Promise<boolean> {
    return new Promise<boolean>((done) => {
      const timer = setTimeout(
        () => done(false),
        this.config.supervisor.readyTimeoutMs + 1000,
      );
      slot.readyWaiters.push(() => {
        clearTimeout(timer);
        done(true);
      });
    });
  }

  private async stopChild(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise<void>((done) =>
      child.once('exit', () => done()),
    );
    this.ipc.sendShutdown(child);
    const grace = setTimeout(
      () => this.children.killGroup(child),
      this.config.supervisor.stopGraceMs,
    );
    await exited;
    clearTimeout(grace);
  }
}
