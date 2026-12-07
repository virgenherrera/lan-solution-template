import { connect } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { type CtlReply, ctlReplySchema } from '../ctl.schema.js';
import { errorCode } from '../log/error-code.js';
import { EXIT_BOOT_FAILURE, EXIT_OK } from '../process/exit-codes.js';
import { CtlSocketPath } from '../supervisor/ctl-socket-path.service.js';

const EXIT_CTL_FAILED = 1;

// `ctl <words...>`: one request line to the supervisor's unix socket, prints the reply. 0 = ok, 1 = refused, 70 = unreachable.
@Injectable()
export class CtlCommand {
  constructor(@Inject(CtlSocketPath) private readonly socket: CtlSocketPath) {}

  async run(words: readonly string[]): Promise<number> {
    const path = this.socket.path();
    let reply: CtlReply;
    try {
      reply = await this.ask(path, words);
    } catch (error) {
      const detail = errorCode(error) ?? String(error);
      process.stderr.write(
        `ctl: no supervisor reachable at ${path} (${detail})\n`,
      );
      return EXIT_BOOT_FAILURE;
    }
    if (reply.ok) {
      process.stdout.write(`${reply.text}\n`);
      return EXIT_OK;
    }
    process.stderr.write(`${reply.text}\n`);
    return EXIT_CTL_FAILED;
  }

  private ask(path: string, words: readonly string[]): Promise<CtlReply> {
    return new Promise<CtlReply>((done, fail) => {
      let received = '';
      const connection = connect(path);
      connection.setEncoding('utf8');
      connection.once('error', fail);
      connection.once('connect', () =>
        connection.write(`${JSON.stringify(words)}\n`),
      );
      connection.on('data', (chunk: string) => {
        received += chunk;
      });
      connection.once('end', () => {
        try {
          done(ctlReplySchema.parse(JSON.parse(received)));
        } catch {
          fail(new Error('invalid reply from the supervisor'));
        }
      });
    });
  }
}
