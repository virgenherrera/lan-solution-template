import { type DynamicModule, Module } from '@nestjs/common';
import { ASSET_SOURCE, type AssetSource } from './asset-source.tokens.js';
import { DiskAssetSource } from './disk-asset.source.js';
import { EmbeddedAssetSource } from './embedded-asset.source.js';
import { ServeBlobController } from './serve-blob.controller.js';
import { ServeBlobProvider } from './serve-blob.provider.js';

@Module({})
export class ServeBlobModule {
  static register(): readonly DynamicModule[] {
    if (new EmbeddedAssetSource().index().size === 0) {
      return [];
    }
    return [
      {
        module: ServeBlobModule,
        controllers: [ServeBlobController],
        providers: [
          ServeBlobProvider,
          EmbeddedAssetSource,
          DiskAssetSource,
          {
            provide: ASSET_SOURCE,
            useFactory: (
              embedded: EmbeddedAssetSource,
              disk: DiskAssetSource,
            ): AssetSource[] => [embedded, disk],
            inject: [EmbeddedAssetSource, DiskAssetSource],
          },
        ],
      },
    ];
  }
}
