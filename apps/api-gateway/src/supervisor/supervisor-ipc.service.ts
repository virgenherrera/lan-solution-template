import type { ChildProcess } from 'node:child_process';
import { parseIpcMessage } from '../ipc.schema.js';

export class SupervisorIpc {
  sendShutdown(child: ChildProcess): void {
    try {
      child.send({ kind: 'shutdown' });
    } catch {
      return;
    }
  }

  onReady(child: ChildProcess, handler: () => void): void {
    child.on('message', (message: unknown) => {
      if (parseIpcMessage(message)?.kind === 'ready') handler();
    });
  }
}
