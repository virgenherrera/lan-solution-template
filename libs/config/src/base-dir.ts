import { isCompiledIn, resolveBaseDir } from './resolve-base-dir.js';
import { createRuntimeEnv } from './runtime-env.js';

export function isCompiled(): boolean {
  return isCompiledIn(createRuntimeEnv());
}

export function baseDir(): string {
  return resolveBaseDir(createRuntimeEnv());
}
