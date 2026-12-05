import { Inject, Injectable } from '@nestjs/common';
import type { ChildProcess } from 'node:child_process';
import { type IpcMessage, parseIpcMessage } from '../ipc.schema.js';
import { errorCode } from '../log/error-code.js';
import { SupervisorOutput } from './supervisor-output.service.js';

@Injectable()
export class SupervisorIpc {
  constructor(
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
  ) {}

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
    } catch (error) {
      if (errorCode(error) === 'ERR_IPC_CHANNEL_CLOSED') return;
      this.output.log(
        `ipc ${message.kind} to ${child.pid} failed: ${String(error)}`,
      );
    }
  }
}
