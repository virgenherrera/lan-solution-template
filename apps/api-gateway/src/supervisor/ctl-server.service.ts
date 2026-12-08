import { chmodSync, rmSync } from 'node:fs';
import { type Server, type Socket, createServer } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { type CtlReply, ctlError, ctlRequestSchema } from '../ctl.schema.js';
import { CtlSocketPath } from './ctl-socket-path.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';

export interface CtlHandler {
  restart(name: string): Promise<CtlReply>;
  status(): CtlReply;
}

const COMMANDS_HINT = 'restart <service> | status';

@Injectable()
export class CtlServer {
  private server: Server | undefined = undefined;
  private socketPath: string | undefined = undefined;

  constructor(
    @Inject(CtlSocketPath) private readonly socket: CtlSocketPath,
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
  ) {}

  // The control channel is optional: a failure to open it is logged and the supervisor carries on without it.
  async listen(handler: CtlHandler): Promise<void> {
    const path = this.socket.path();
    try {
      rmSync(path, { force: true }); // stale socket of a supervisor that was SIGKILLed
      const server = createServer((connection) =>
        this.serve(connection, handler),
      );
      await new Promise<void>((done, fail) => {
        server.once('error', fail);
        server.listen(path, done);
      });
      chmodSync(path, 0o600);
      this.server = server;
      this.socketPath = path;
      this.output.log(`ctl socket ${path}`);
    } catch (error) {
      this.output.log(`ctl socket ${path} not opened: ${String(error)}`);
    }
  }

  close(): void {
    this.server?.close();
    if (this.socketPath !== undefined) rmSync(this.socketPath, { force: true });
    this.server = undefined;
    this.socketPath = undefined;
  }

  private serve(connection: Socket, handler: CtlHandler): void {
    let buffered = '';
    connection.setEncoding('utf8');
    connection.on('error', () => connection.destroy());
    connection.on('data', (chunk: string) => {
      buffered += chunk;
      const newline = buffered.indexOf('\n');
      if (newline < 0) return;
      const line = buffered.slice(0, newline);
      buffered = '';
      void this.dispatch(line, handler).then((reply) =>
        connection.end(`${JSON.stringify(reply)}\n`),
      );
    });
  }

  private async dispatch(line: string, handler: CtlHandler): Promise<CtlReply> {
    let words: string[];
    try {
      words = ctlRequestSchema.parse(JSON.parse(line));
    } catch {
      return ctlError('error: malformed request');
    }
    const [command, argument] = words;
    if (command === 'restart' && words.length === 2)
      return handler.restart(argument!);
    if (command === 'status' && words.length === 1) return handler.status();
    return ctlError(
      `error: unknown command '${command ?? ''}' (${COMMANDS_HINT})`,
    );
  }
}
