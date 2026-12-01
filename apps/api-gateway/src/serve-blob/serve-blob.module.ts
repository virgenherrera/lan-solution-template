import { type DynamicModule, Module } from '@nestjs/common';
import { ASSET_SOURCE } from './asset-source.tokens.js';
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
          { provide: ASSET_SOURCE, useClass: EmbeddedAssetSource },
        ],
      },
    ];
  }
}
