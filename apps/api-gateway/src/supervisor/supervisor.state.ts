import type { ChildProcess } from 'node:child_process';

export class SupervisorState {
  child: ChildProcess | undefined = undefined;
  retiring: ChildProcess | undefined = undefined;
  childReady = false;
  pendingReason: string | undefined = undefined;
  certTimer: Timer | undefined = undefined;
  stopping = false;
  finished = false;
  first = true;
  readyTimer: Timer | undefined = undefined;
  stableTimer: Timer | undefined = undefined;
  restartTimer: Timer | undefined = undefined;
  graceTimer: Timer | undefined = undefined;
  buffered = '';
}
