// MCP server inside a NestJS app, guarded by a device token. argv: port token
import 'reflect-metadata';
import { Controller, Injectable, Module, UseGuards } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Ctx, Payload } from '@nestjs/microservices';
import {
  McpController,
  McpHttpControllerFor,
  McpStrategy,
  StreamableHttpTransport,
  Tool,
} from '@rekog/mcp-nest';
import type { McpContext } from '@rekog/mcp-nest';
import { z } from 'zod';

const [port = '4300', token = 'device-token'] = process.argv.slice(2);

@Injectable()
class DeviceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();
    return req.headers.authorization === `Bearer ${token}`;
  }
}

const transport = new StreamableHttpTransport();
const strategy = new McpStrategy({
  name: 'm1',
  version: '0.0.0',
  transports: [transport],
});

@McpController()
class Tools {
  @Tool({
    name: 'add',
    description: 'Adds two integers',
    parameters: z.object({ a: z.number().int(), b: z.number().int() }),
  })
  add(@Payload() { a, b }: { a: number; b: number }, @Ctx() _ctx: McpContext) {
    return { content: [{ type: 'text', text: String(a + b) }] };
  }
}

@Controller('mcp')
@UseGuards(DeviceGuard)
class McpHttp extends McpHttpControllerFor(transport) {}

@Module({ controllers: [McpHttp, Tools], providers: [DeviceGuard] })
class AppModule {}

const app = await NestFactory.create(AppModule, { logger: ['error'] });
strategy.setHttpAdapter(app.getHttpAdapter());
app.connectMicroservice({ strategy });
await app.startAllMicroservices();
await app.listen(Number(port), '0.0.0.0');
console.log(`m1 listening ${port}`);
