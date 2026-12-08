import { Injectable } from '@nestjs/common';
import { Observable, filter, map } from 'rxjs';
import { type IpcMessage, parseIpcMessage } from '../ipc.schema.js';

@Injectable()
export class ProcessEvents {
  readonly ipcMessages$: Observable<IpcMessage> = new Observable<unknown>(
    (subscriber) => {
      const listener = (message: unknown): void => subscriber.next(message);
      process.on('message', listener);
      return () => process.off('message', listener);
    },
  ).pipe(
    map((message) => parseIpcMessage(message)),
    filter((message): message is IpcMessage => message !== undefined),
  );

  readonly disconnected$: Observable<void> = new Observable<void>(
    (subscriber) => {
      const listener = (): void => subscriber.next();
      process.on('disconnect', listener);
      return () => process.off('disconnect', listener);
    },
  );
}
