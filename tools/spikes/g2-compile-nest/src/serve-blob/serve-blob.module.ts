import { type DynamicModule, Module } from '@nestjs/common';
import { ServeBlobController } from './serve-blob.controller.js';
import { ServeBlobProvider } from './serve-blob.provider.js';

@Module({})
export class ServeBlobModule {
  /** Returns the module only when assets were embedded; with 0 assets the caller imports nothing. */
  static register(): readonly DynamicModule[] {
    if (ServeBlobProvider.assets.size === 0) {
      return [];
    }
    return [{ module: ServeBlobModule, controllers: [ServeBlobController], providers: [ServeBlobProvider] }];
  }
}
