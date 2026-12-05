import { Injectable } from '@nestjs/common';
type SupervisorStatus =
  | 'starting'
  | 'running'
  | 'restarting'
  | 'failed'
  | 'stopped';

@Injectable()
export class SupervisorOutput {
  log(message: string): void {
    process.stderr.write(`supervisor: ${message}\n`);
  }

  emit(state: SupervisorStatus, extra: Record<string, unknown> = {}): void {
    process.stdout.write(
      `${JSON.stringify({ kind: 'status', state, ...extra })}\n`,
    );
  }

  flush(done: () => void): void {
    process.stdout.write('', done);
  }
}
