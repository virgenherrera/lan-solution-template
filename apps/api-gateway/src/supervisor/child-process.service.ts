import { type ChildProcess, spawn } from 'node:child_process';
import { isCompiled } from '@lan-solution-template/config';

export class ChildProcessService {
  spawnGateway(): ChildProcess {
    return spawn(process.execPath, this.childArgs(), {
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

  private childArgs(): string[] {
    return [...(isCompiled() ? [] : [Bun.main]), '--service', 'gateway'];
  }
}
