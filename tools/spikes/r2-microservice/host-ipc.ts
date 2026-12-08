import 'reflect-metadata';
import { Controller, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  type CustomTransportStrategy,
  MessagePattern,
  Server,
} from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

type Wire = { kind?: string };

class ProcessIpcStrategy extends Server implements CustomTransportStrategy {
  private readonly onMessage = (message: Wire): void => {
    if (message.kind === 'shutdown' || message.kind === undefined) return;
    const handler = this.getHandlerByPattern(message.kind);
    if (!handler) return;
    void firstValueFrom(this.transformToObservable(handler({}, {}))).then(
      (reply) => process.send?.({ kind: reply }),
    );
  };

  listen(callback: () => void): void {
    process.on('message', this.onMessage);
    callback();
  }

  close(): void {
    process.off('message', this.onMessage);
  }

  // Server declares these as abstract-ish hooks in 12.x; unwrap is not used here.
  on<
    EventKey extends string = string,
    EventCallback extends Function = Function,
  >(_event: EventKey, _callback: EventCallback): never {
    throw new Error('not implemented');
  }

  unwrap<T>(): T {
    throw new Error('not implemented');
  }
}

@Controller()
class PingController {
  @MessagePattern('ping')
  ping(): string {
    return 'pong';
  }
}

@Module({ controllers: [PingController] })
class HostModule {}

const app = await NestFactory.createMicroservice(HostModule, {
  strategy: new ProcessIpcStrategy(),
  logger: false,
});
await app.listen();

const stop = async (): Promise<never> => {
  await app.close();
  process.exit(0);
};
process.on('message', (message: Wire) => {
  if (message.kind === 'shutdown') void stop();
});
process.on('disconnect', () => void stop());
process.send?.({ kind: 'ready' });
