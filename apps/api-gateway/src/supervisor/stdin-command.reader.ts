import { Inject, Injectable } from '@nestjs/common';
import { stdinCommandSchema } from '../ipc.schema.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { SupervisorState } from './supervisor.state.js';

@Injectable()
export class StdinCommandReader {
  constructor(
    @Inject(SupervisorState) private readonly state: SupervisorState,
    @Inject(SupervisorOutput) private readonly output: SupervisorOutput,
  ) {}

  start(onStop: (why: string) => void): void {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      this.state.buffered += chunk;
      let newline = this.state.buffered.indexOf('\n');
      while (newline >= 0) {
        const line = this.state.buffered.slice(0, newline).trim();
        this.state.buffered = this.state.buffered.slice(newline + 1);
        newline = this.state.buffered.indexOf('\n');
        if (line === '') continue;
        this.handleLine(line, onStop);
      }
    });
    process.stdin.on('end', () => onStop('stdin eof'));
  }

  private handleLine(line: string, onStop: (why: string) => void): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      this.output.log('stdin: invalid line dropped');
      return;
    }
    if (stdinCommandSchema.safeParse(parsed).success) onStop('stdin shutdown');
    else this.output.log('stdin: unknown command dropped');
  }
}
