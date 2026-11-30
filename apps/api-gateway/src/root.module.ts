import { type DynamicModule, Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { AppConfig } from '@lan-solution-template/config';
import { ConfigModule } from './config/config.module.js';
import type { DbAdapter } from './db/db-adapter.js';
import { DbModule } from './db/db.module.js';
import { ServeBlobModule } from './serve-blob/serve-blob.module.js';

// The API lives under /api through RouterModule, not setGlobalPrefix, so ServeBlob can own the root.
@Module({
  imports: [AppModule, RouterModule.register([{ path: 'api', module: AppModule }]), ...ServeBlobModule.register()],
})
export class RootModule {
  static register(config: AppConfig, db: DbAdapter): DynamicModule {
    return { module: RootModule, imports: [ConfigModule.forRoot(config), DbModule.forRoot(db)] };
  }
}
