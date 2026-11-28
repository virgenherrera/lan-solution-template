import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Creates <base>/{data,logs,certs} when missing, mode 0700 on POSIX. Never creates <base>/config.
export function ensureDataDirs(base: string): { readonly data: string } {
  for (const name of ['data', 'logs', 'certs']) {
    const dir = join(base, name);
    if (existsSync(dir)) continue;
    mkdirSync(dir, { mode: 0o700 });
    if (process.platform !== 'win32') chmodSync(dir, 0o700);
  }
  return { data: join(base, 'data') };
}
