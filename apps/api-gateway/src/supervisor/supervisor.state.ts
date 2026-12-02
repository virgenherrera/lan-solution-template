import type { ChildProcess } from 'node:child_process';

export class SupervisorState {
  child: ChildProcess | undefined = undefined;
  childReady = false;
  stopping = false;
  finished = false;
  first = true;
  readyTimer: Timer | undefined = undefined;
  stableTimer: Timer | undefined = undefined;
  restartTimer: Timer | undefined = undefined;
  graceTimer: Timer | undefined = undefined;
  buffered = '';
}
