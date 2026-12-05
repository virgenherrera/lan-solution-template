import type { AssetDescriptor } from './asset-index.js';

export const ASSET_SOURCE = Symbol('ASSET_SOURCE');

export interface AssetSource {
  lookup(url: string): Promise<AssetDescriptor | undefined>;
}
