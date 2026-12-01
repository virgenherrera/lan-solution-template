import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { baseDir } from '@lan-solution-template/config';
import { Injectable } from '@nestjs/common';

@Injectable()
export class DataDirsService {
  dataDir(): string {
    return join(baseDir(), 'data');
  }

  ensure(): { readonly data: string } {
    const base = baseDir();
    for (const name of ['data', 'logs', 'certs']) {
      const dir = join(base, name);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      chmodSync(dir, 0o700);
    }
    return { data: join(base, 'data') };
  }
}
