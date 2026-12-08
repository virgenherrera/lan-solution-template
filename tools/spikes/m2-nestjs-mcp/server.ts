// Official @nestjs/mcp server guarded by a device token (HTTP middleware). argv: port token
import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { McpModule, Tool } from '@nestjs/mcp';
import { z } from 'zod';

const [port = '4400', token = 'device-token'] = process.argv.slice(2);

@Injectable()
class Tools {
  @Tool({
    description: 'Adds two integers',
    inputSchema: z.object({ a: z.number().int(), b: z.number().int() }),
  })
  add({ a, b }: { a: number; b: number }): string {
    return String(a + b);
  }
}

@Module({
  imports: [McpModule.forRoot({ name: 'm2', version: '0.0.0' })],
  providers: [Tools],
})
class AppModule {}

const app = await NestFactory.create(AppModule, { logger: ['error'] });
app.use(
  '/mcp',
  (
    req: { headers: Record<string, string | undefined> },
    res: { status(c: number): { end(): void } },
    next: () => void,
  ) => {
    if (req.headers.authorization === `Bearer ${token}`) next();
    else res.status(401).end();
  },
);
await app.listen(Number(port), '0.0.0.0');
console.log(`m2 listening ${port}`);
