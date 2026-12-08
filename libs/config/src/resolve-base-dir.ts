import { dirname } from 'node:path';
import type { RuntimeEnv } from './runtime-env.js';

export function isCompiledIn(env: RuntimeEnv): boolean {
  return env.mainPath.startsWith('/$bunfs/');
}

export function resolveBaseDir(env: RuntimeEnv): string {
  return isCompiledIn(env) ? dirname(env.execPath) : env.cwd;
}
