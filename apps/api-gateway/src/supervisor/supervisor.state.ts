import { Inject, Injectable, Scope } from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import { RestartGovernor } from './restart-governor.service.js';
import type { ChildSpec } from './child-registry.js';

@Injectable({ scope: Scope.TRANSIENT })
export class ChildSlot {
  spec!: ChildSpec;
  proc: ChildProcess | undefined = undefined;
  ready = false;
  readyTimer: Timer | undefined = undefined;
  stableTimer: Timer | undefined = undefined;
  restartTimer: Timer | undefined = undefined;
  // On-demand restart (ctl): the exit of the old child is not a failure and takes no budget.
  restarting = false;
  readyWaiters: Array<() => void> = [];

  constructor(@Inject(RestartGovernor) readonly governor: RestartGovernor) {}

  bind(spec: ChildSpec): this {
    this.spec = spec;
    return this;
  }

  clearTimers(): void {
    clearTimeout(this.readyTimer);
    clearTimeout(this.stableTimer);
    clearTimeout(this.restartTimer);
  }
}

@Injectable()
export class SupervisorState {
  slots: ChildSlot[] = [];
  announced: 'starting' | 'running' | 'restarting' | undefined = undefined;
  stopping = false;
  finished = false;
  first = true;
  graceTimer: Timer | undefined = undefined;
  buffered = '';
}
