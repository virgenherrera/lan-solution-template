import { Injectable } from '@nestjs/common';
@Injectable()
export class ProcessSignals {
  onStop(handler: (signal: string) => void): void {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
      process.on(signal, () => handler(signal));
  }

  onStdoutClosed(handler: () => void): void {
    process.stdout.on('error', handler);
  }
}
