import { baseDir } from '@lan-solution-template/config';
import { Injectable } from '@nestjs/common';
import { readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { type AssetDescriptor, mediaTypeOf } from './asset-index.js';
import type { AssetSource } from './asset-source.tokens.js';

const PREFIX = '/plugins/';

@Injectable()
export class DiskAssetSource implements AssetSource {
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
    } catch {
      return undefined;
    }
  }
}
