import { Inject, Injectable } from '@nestjs/common';
import { StderrLog } from '../log/stderr-log.service.js';
import type { DbAdapter } from './db-adapter.js';

@Injectable()
export class CloseQuietly {
  constructor(@Inject(StderrLog) private readonly log: StderrLog) {}

  async close(db: DbAdapter): Promise<void> {
    try {
      await db.close();
    } catch (error) {
      this.log.failure('db: close after failure', error);
    }
  }
}
