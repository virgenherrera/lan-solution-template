import { Injectable, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { baseDir, loadConfig } from '@lan-solution-template/config';
import { loadTlsFiles } from '@lan-solution-template/tls';
import { DbAdapter } from '../db/db-adapter.js';
import { DbChildService } from '../db/db-child.service.js';
import { parseIpcMessage } from '../ipc.schema.js';
import { BootModule } from '../process/boot.module.js';
import { EXIT_OK } from '../process/exit-codes.js';
import { RootModule } from '../root.module.js';

@Injectable()
export class GatewayCommand {
  private app: INestApplication | undefined = undefined;
  private db: DbAdapter | undefined = undefined;
  private resolveExit: ((code: number) => void) | undefined = undefined;

  run(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.resolveExit = resolve;
      process.on('message', (message: unknown) => {
        if (parseIpcMessage(message)?.kind === 'shutdown') void this.shutdown();
      });
      process.on('disconnect', () => void this.shutdown());
      this.boot().catch(reject);
    });
  }

  private async shutdown(): Promise<void> {
    await Promise.race([
      (async () => {
        await this.app?.close().catch(() => undefined);
        await this.db?.close().catch(() => undefined);
      })(),
      Bun.sleep(2000),
    ]);
    this.resolveExit?.(EXIT_OK);
  }

  private async boot(): Promise<void> {
    const config = loadConfig();
    const tls =
      config.tls === undefined
        ? undefined
        : loadTlsFiles(baseDir(), config.tls);
    const probe = await NestFactory.createApplicationContext(
      BootModule.forConfig(config),
      { logger: false },
    );
    const verified = await probe.get(DbChildService).openVerified();
    await probe.close();
    const app = await NestFactory.create(
      RootModule.register(config, verified),
      tls === undefined
        ? {}
        : { httpsOptions: { key: tls.key, cert: tls.cert } },
    );
    this.app = app;
    this.db = verified;
    await app.listen(config.net.port, config.net.bind);
    process.send?.({ kind: 'ready' });
  }
}
