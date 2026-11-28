import { dirname } from 'node:path';

// Compiled binaries run from /$bunfs/; the base is then the binary's directory, otherwise the cwd.
export function baseDir(): string {
  return Bun.main.startsWith('/$bunfs/') ? dirname(process.execPath) : process.cwd();
}
