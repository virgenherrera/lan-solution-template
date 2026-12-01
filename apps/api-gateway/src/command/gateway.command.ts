import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { baseDir, loadConfig } from '@lan-solution-template/config';
import { createRedirectServer, loadCerts } from '@lan-solution-template/tls';
import { closeQuietly } from '../db/close-quietly.js';
import { DbAdapter } from '../db/db-adapter.js';
import { DbChildService } from '../db/db-child.service.js';
import { parseIpcMessage } from '../ipc.schema.js';
import { BootModule } from '../process/boot.module.js';
import { EXIT_OK } from '../process/exit-codes.js';
import { RootModule } from '../root.module.js';

export class GatewayCommand {
  private app: INestApplication | undefined = undefined;
  private redirect: Server | undefined = undefined;
  private db: DbAdapter | undefined = undefined;
  private resolveExit: ((code: number) => void) | undefined = undefined;

  run(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.resolveExit = resolve;
      process.on('message', (message: unknown) => {
        if (parseIpcMessage(message)?.kind === 'shutdown')
          void this.shutdown();
      });
      process.on('disconnect', () => void this.shutdown());
      this.boot().catch(reject);
    });
  }

  private async shutdown(): Promise<void> {
    await Promise.race([
      (async () => {
        await this.app?.close().catch(() => undefined);
        await this.closeRedirect();
        await this.db?.close().catch(() => undefined);
      })(),
      Bun.sleep(2000),
    ]);
    this.resolveExit?.(EXIT_OK);
  }

  private closeRedirect(): Promise<void> {
    return new Promise((done) => {
      const redirect = this.redirect;
      if (redirect === undefined || !redirect.listening) return done();
      redirect.close(() => done());
      redirect.closeAllConnections();
    });
  }

  private async boot(): Promise<void> {
    const config = loadConfig();
    const probe = await NestFactory.createApplicationContext(
      BootModule.forConfig(config),
      { logger: false },
    );
    const verified = await probe.get(DbChildService).openVerified();
    await closeQuietly(verified);
    await probe.close();
    const certs = loadCerts(baseDir());
    const app = await NestFactory.create(RootModule.register(config), {
      httpsOptions: { key: certs.leafKeyPem, cert: certs.leafCertPem },
    });
    this.app = app;
    this.db = app.get(DbAdapter);
    await app.listen(config.net.httpsPort, config.net.bind);
    const redirect = createRedirectServer(certs.names, config.net.httpsPort);
    this.redirect = redirect;
    await this.listen(redirect, config.net.httpPort, config.net.bind);
    process.send?.({ kind: 'ready' });
  }

  private listen(server: Server, port: number, host: string): Promise<void> {
    return new Promise((done, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        done();
      });
    });
  }
}
