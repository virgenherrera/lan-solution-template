import type { ConfigData } from '@lan-solution-template/config';
import { type DynamicModule, Module } from '@nestjs/common';
import { GatewayConfigModule } from '../config/gateway-config.module.js';
import { DbModule } from '../db/db.module.js';

@Module({})
export class BootModule {
  static forConfig(config: ConfigData): DynamicModule {
    return {
      module: BootModule,
      imports: [GatewayConfigModule.forRoot(config), DbModule],
    };
  }
}
