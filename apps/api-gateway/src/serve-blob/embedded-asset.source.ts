import { Injectable } from '@nestjs/common';
import { type AssetDescriptor, buildAssetIndex } from './asset-index.js';
import type { AssetSource } from './asset-source.tokens.js';

@Injectable()
export class EmbeddedAssetSource implements AssetSource {
  private cached: ReadonlyMap<string, AssetDescriptor> | undefined;

  index(): ReadonlyMap<string, AssetDescriptor> {
    this.cached ??= buildAssetIndex(Bun.embeddedFiles);
    return this.cached;
  }

  async lookup(url: string): Promise<AssetDescriptor | undefined> {
    return this.index().get(url);
  }
}
