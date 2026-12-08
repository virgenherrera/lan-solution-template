import { Inject, Injectable, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { baseDir, loadConfig } from '@lan-solution-template/config';
import { loadTlsFiles } from '@lan-solution-template/tls';
import {
  type Observable,
  defer,
  filter,
  firstValueFrom,
  ignoreElements,
  map,
  merge,
  of,
  switchMap,
  take,
  timeout,
} from 'rxjs';
import { DbAdapter } from '../db/db-adapter.js';
import { DbChildService } from '../db/db-child.service.js';
import { StderrLog } from '../log/stderr-log.service.js';
import { ProcessEvents } from '../process/process-events.service.js';
import { BootModule } from '../process/boot.module.js';
import { EXIT_OK } from '../process/exit-codes.js';
import { RootModule } from '../root.module.js';

const SHUTDOWN_GRACE_MS = 2000;

@Injectable()
export class GatewayCommand {
  private app: INestApplication | undefined = undefined;
  private db: DbAdapter | undefined = undefined;

  constructor(
    @Inject(ProcessEvents) private readonly events: ProcessEvents,
    @Inject(StderrLog) private readonly log: StderrLog,
  ) {}

  run(): Promise<number> {
    const exit$ = merge(
      this.events.ipcMessages$.pipe(
        filter((message) => message.kind === 'shutdown'),
      ),
      this.events.disconnected$,
    ).pipe(
      take(1),
      switchMap(() => this.shutdown()),
    );
    const booted$ = defer(() => this.boot()).pipe(ignoreElements());
    return firstValueFrom(merge(exit$, booted$));
  }

  private shutdown(): Observable<number> {
    return defer(() => this.closeAll()).pipe(
      timeout({ first: SHUTDOWN_GRACE_MS, with: () => of(undefined) }),
      map(() => EXIT_OK),
    );
  }

  private async closeAll(): Promise<void> {
    await this.app
      ?.close()
      .catch((error: unknown) => this.log.failure('gateway: app close', error));
    await this.db
      ?.close()
      .catch((error: unknown) => this.log.failure('gateway: db close', error));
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
