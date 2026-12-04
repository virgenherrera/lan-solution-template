import { Injectable } from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import { type IpcMessage, parseIpcMessage } from '../ipc.schema.js';

@Injectable()
export class SupervisorIpc {
  sendShutdown(child: ChildProcess): void {
    this.send(child, { kind: 'shutdown' });
  }

  sendPing(child: ChildProcess): void {
    this.send(child, { kind: 'ping' });
  }

  onMessage(child: ChildProcess, handler: (message: IpcMessage) => void): void {
    child.on('message', (message: unknown) => {
      const parsed = parseIpcMessage(message);
      if (parsed !== undefined) handler(parsed);
    });
  }

  private send(child: ChildProcess, message: IpcMessage): void {
    try {
      child.send(message);
    } catch {
      return;
    }
  }
}
