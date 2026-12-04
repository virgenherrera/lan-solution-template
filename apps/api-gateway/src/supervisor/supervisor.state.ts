import { Injectable } from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import type { RestartGovernor } from './restart-governor.service.js';
import type { ChildSpec } from './child-registry.js';

// Everything one child needs: process, readiness, its own timers and its own restart budget.
export class ChildSlot {
  proc: ChildProcess | undefined = undefined;
  ready = false;
  readyTimer: Timer | undefined = undefined;
  stableTimer: Timer | undefined = undefined;
  restartTimer: Timer | undefined = undefined;

  constructor(
    readonly spec: ChildSpec,
    readonly governor: RestartGovernor,
  ) {}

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
