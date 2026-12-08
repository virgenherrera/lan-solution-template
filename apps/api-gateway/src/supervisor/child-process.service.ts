import { Inject, Injectable } from '@nestjs/common';
import { type ChildProcess, spawn } from 'node:child_process';
import { isCompiled } from '@lan-solution-template/config';
import { errorCode } from '../log/error-code.js';
import { SupervisorOutput } from './supervisor-output.service.js';

@Injectable()
export class ChildProcessService {
  constructor(
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
  ) {}

  spawnChild(name: string): ChildProcess {
    return spawn(process.execPath, this.childArgs(name), {
      shell: false,
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      serialization: 'advanced',
      detached: true,
    });
  }

  killGroup(child: ChildProcess): void {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if (errorCode(error) === 'ESRCH') return;
      this.output.log(`kill group ${child.pid} failed: ${String(error)}`);
    }
  }

  private childArgs(name: string): string[] {
    return [...(isCompiled() ? [] : [Bun.main]), '--service', name];
  }
}
