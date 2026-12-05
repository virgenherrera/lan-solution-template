import type { ConfigData } from '@lan-solution-template/config';
import { type DynamicModule, Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { GatewayConfigModule } from './config/gateway-config.module.js';
import type { DbAdapter } from './db/db-adapter.js';
import { DbModule } from './db/db.module.js';
import { ServeBlobModule } from './serve-blob/serve-blob.module.js';
import { VectorsModule } from './vectors/vectors.module.js';

@Module({
  imports: [
    AppModule,
    RouterModule.register([
      { path: 'api', module: AppModule },
      { path: 'api', module: VectorsModule },
    ]),
    ...ServeBlobModule.register(),
  ],
})
export class RootModule {
  static register(config: ConfigData, db: DbAdapter): DynamicModule {
    return {
      module: RootModule,
      imports: [GatewayConfigModule.forRoot(config), DbModule.forAdapter(db)],
    };
  }
}
