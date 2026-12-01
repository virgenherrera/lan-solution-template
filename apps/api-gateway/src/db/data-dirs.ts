import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Creates <base>/{data,logs,certs} when missing and sets mode 0700, existing dirs included. Never creates <base>/config. Supervisor only.
export function ensureDataDirs(base: string): { readonly data: string } {
  for (const name of ['data', 'logs', 'certs']) {
    const dir = join(base, name);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
  }
  return { data: join(base, 'data') };
}
