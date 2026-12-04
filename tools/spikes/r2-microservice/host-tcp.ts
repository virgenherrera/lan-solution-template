import 'reflect-metadata';
import { Controller, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { MessagePattern, Transport } from '@nestjs/microservices';

type Wire = { kind?: string };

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
  transport: Transport.TCP,
  options: { host: '127.0.0.1', port: 4000 },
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
