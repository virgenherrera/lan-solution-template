import { Injectable } from '@nestjs/common';
import { type ChildProcess, spawn } from 'node:child_process';
import { isCompiled } from '@lan-solution-template/config';

@Injectable()
export class ChildProcessService {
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
    } catch {
      return;
    }
  }

  private childArgs(name: string): string[] {
    return [...(isCompiled() ? [] : [Bun.main]), '--service', name];
  }
}
