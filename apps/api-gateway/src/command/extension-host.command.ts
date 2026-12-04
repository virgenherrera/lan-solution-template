import { Inject, Injectable } from '@nestjs/common';
import { EMPTY, filter, firstValueFrom, map, merge, tap } from 'rxjs';
import { EXIT_OK } from '../process/exit-codes.js';
import { ProcessEvents } from '../process/process-events.service.js';

@Injectable()
export class ExtensionHostCommand {
  constructor(@Inject(ProcessEvents) private readonly events: ProcessEvents) {}

  run(): Promise<number> {
    const fault = process.env.EXTENSION_HOST_STUB_FAULT;
    const kinds$ = this.events.ipcMessages$.pipe(
      map((message) => message.kind),
    );
    const pongs$ =
      fault === 'no-pong'
        ? EMPTY
        : kinds$.pipe(
            filter((kind) => kind === 'ping'),
            tap(() => process.send?.({ kind: 'pong' })),
          );
    const exit$ = merge(
      kinds$.pipe(filter((kind) => kind === 'shutdown')),
      this.events.disconnected$,
    ).pipe(map(() => EXIT_OK));

    const answering = pongs$.subscribe();
    const exited = firstValueFrom(exit$);
    if (fault !== 'never-ready') process.send?.({ kind: 'ready' });
    return exited.finally(() => answering.unsubscribe());
  }
}
