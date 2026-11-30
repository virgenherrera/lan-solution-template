import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseDir } from './base-dir.js';
import { type ConfigData, configSchema } from './app-config.js';
import { ConfigError } from './config-error.js';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

// Reads <base>/config/config.json once. Any problem throws a ConfigError; the entry point prints it and exits 78.
export function loadConfig(): Readonly<ConfigData> {
  const path = join(baseDir(), 'config', 'config.json');
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ConfigError(
      path,
      `cannot read file (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(path, `invalid JSON (${(error as Error).message})`);
  }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) {
    throw new ConfigError(
      path,
      parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; '),
    );
  }
  return deepFreeze(parsed.data);
}
