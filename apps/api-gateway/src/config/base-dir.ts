import { dirname } from 'node:path';

// Compiled binaries run from /$bunfs/; under `bun run` the entry is a real script path.
export function isCompiled(): boolean {
  return Bun.main.startsWith('/$bunfs/');
}

// The base is the binary's directory when compiled, otherwise the cwd.
export function baseDir(): string {
  return isCompiled() ? dirname(process.execPath) : process.cwd();
}
