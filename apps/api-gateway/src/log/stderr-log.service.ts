import { Injectable } from '@nestjs/common';

@Injectable()
export class StderrLog {
  failure(scope: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${scope}: ${message}\n`);
  }
}
