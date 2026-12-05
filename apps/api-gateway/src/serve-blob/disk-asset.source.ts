import { baseDir } from '@lan-solution-template/config';
import { Inject, Injectable } from '@nestjs/common';
import { readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { errorCode } from '../log/error-code.js';
import { StderrLog } from '../log/stderr-log.service.js';
import { type AssetDescriptor, mediaTypeOf } from './asset-index.js';
import type { AssetSource } from './asset-source.tokens.js';

const PREFIX = '/plugins/';
const ABSENT = new Set(['ENOENT', 'ENOTDIR']);

@Injectable()
export class DiskAssetSource implements AssetSource {
  constructor(@Inject(StderrLog) private readonly log: StderrLog) {}

  async lookup(url: string): Promise<AssetDescriptor | undefined> {
    if (!url.startsWith(PREFIX)) return undefined;
    const relative = url.slice(PREFIX.length);
    if (relative === '' || relative.endsWith('/')) return undefined;
    const file = await this.regularFileUnder(relative);
    if (file === undefined) return undefined;
    const bytes = await readFile(file);
    return {
      mediaType: mediaTypeOf(url),
      byteLength: bytes.byteLength,
      blob: new Blob([bytes]),
    };
  }

  private async regularFileUnder(
    relative: string,
  ): Promise<string | undefined> {
    try {
      const root = await realpath(join(baseDir(), 'plugins'));
      const file = await realpath(join(root, relative));
      if (!file.startsWith(root + sep)) return undefined;
      return (await stat(file)).isFile() ? file : undefined;
    } catch (error) {
      const code = errorCode(error);
      if (code === undefined || !ABSENT.has(code)) {
        this.log.failure('plugins: lookup failed', error);
      }
      return undefined;
    }
  }
}
