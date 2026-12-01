import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { DataDirsService } from './data-dirs.service.js';
import {
  passwordFileMetaSchema,
  passwordTextSchema,
} from './password-file.schema.js';

@Injectable()
export class PasswordFileReader {
  constructor(@Inject(DataDirsService) private readonly dirs: DataDirsService) {}

  read(name: string): string {
    const path = join(this.dirs.dataDir(), name);
    const info = readOrThrow(path, () => statSync(path));
    parseOrThrow(path, passwordFileMetaSchema, {
      isFile: info.isFile(),
      mode: process.platform === 'win32' ? undefined : info.mode & 0o777,
    });
    const text = readOrThrow(path, () => readFileSync(path, 'utf8'));
    return parseOrThrow(path, passwordTextSchema, text);
  }
}

function readOrThrow<T>(path: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new ConfigError(
      path,
      `cannot read db.passwordFile (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`,
    );
  }
}

function parseOrThrow<S extends z.ZodType>(
  path: string,
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ConfigError(path, result.error.issues[0]!.message);
  return result.data;
}
