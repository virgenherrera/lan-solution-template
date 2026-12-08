import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CertError } from './cert-error.js';

export interface TlsFileNames {
  readonly keyFile: string;
  readonly certFile: string;
}

export interface TlsMaterial {
  readonly key: string;
  readonly cert: string;
}

function read(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown';
    throw new CertError(`cannot read ${path} (${code})`);
  }
}

// Reads the configured private key and certificate from <base>/certs; nothing is created or repaired.
export function loadTlsFiles(base: string, names: TlsFileNames): TlsMaterial {
  const dir = join(base, 'certs');
  return {
    key: read(join(dir, names.keyFile)),
    cert: read(join(dir, names.certFile)),
  };
}
