// G4.2: Nest HTTPS under Bun. Usage: https-server <express|node> <port> <outDir>
// Generates a CA and a leaf in memory with the archived DER code, serves HTTPS with the leaf,
// and writes only the public CA certificate to <outDir>/ca.crt for `curl --cacert`.
import 'reflect-metadata';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Controller, Get, Injectable, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { NodeAdapter } from '@nestjs/platform-node';
import { createCa, issueLeaf } from './tls/x509.js';

@Injectable()
class RuntimeInfo {
  describe(): Record<string, unknown> {
    return { bun: process.versions['bun'] ?? null, node: process.versions.node, execPath: process.execPath };
  }
}

@Controller('health')
class HealthController {
  // Constructor injection by class: needs emitDecoratorMetadata.
  constructor(private readonly info: RuntimeInfo) {}

  @Get()
  check(@Req() req: { socket?: { encrypted?: boolean; getProtocol?: () => string | null } }): Record<string, unknown> {
    return {
      status: 'ok',
      adapter: process.argv[2],
      encrypted: req.socket?.encrypted === true,
      tlsProtocol: req.socket?.getProtocol?.() ?? null,
      ...this.info.describe(),
    };
  }
}

@Module({ controllers: [HealthController], providers: [RuntimeInfo] })
class AppModule {}

const [kind, portArg, outDir] = process.argv.slice(2);
if ((kind !== 'express' && kind !== 'node') || !portArg || !outDir) {
  console.error('usage: https-server <express|node> <port> <outDir>');
  process.exit(2);
}
const now = new Date();
const ca = createCa({ commonName: `G4 Spike CA ${kind}`, years: 10, now });
const leaf = issueLeaf({ ca, commonName: 'g4-leaf', dnsNames: ['localhost'], ipAddresses: ['127.0.0.1', '::1'], days: 397, now });
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'ca.crt'), ca.certPem);
writeFileSync(join(outDir, 'leaf.crt'), leaf.certPem);

const httpsOptions = { key: leaf.keyPem, cert: leaf.certPem };
const adapter = kind === 'express' ? new ExpressAdapter() : new NodeAdapter();
const app = await NestFactory.create(AppModule, adapter as never, { httpsOptions, logger: ['error', 'warn'] });
app.setGlobalPrefix('api');
await app.listen(Number(portArg), '127.0.0.1');
console.error(`READY adapter=${kind} class=${adapter.constructor.name} port=${portArg}`);
process.on('SIGTERM', () => void app.close().then(() => process.exit(0)));
