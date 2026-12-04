import { Injectable } from '@nestjs/common';
import { parseIpcMessage } from '../ipc.schema.js';
import { EXIT_OK } from '../process/exit-codes.js';

// Stub role of the first-party extension host: ready, answers a ping, nothing else (no plugins, no network).
// `EXTENSION_HOST_STUB_FAULT` (never-ready | no-pong) exists only so the E2E suite can break the stub.
@Injectable()
export class ExtensionHostCommand {
  run(): Promise<number> {
    return new Promise((resolve) => {
      const fault = process.env.EXTENSION_HOST_STUB_FAULT;
      process.on('message', (message: unknown) => {
        const kind = parseIpcMessage(message)?.kind;
        if (kind === 'shutdown') resolve(EXIT_OK);
        if (kind === 'ping' && fault !== 'no-pong')
          process.send?.({ kind: 'pong' });
      });
      process.on('disconnect', () => resolve(EXIT_OK));
      if (fault !== 'never-ready') process.send?.({ kind: 'ready' });
    });
  }
}
