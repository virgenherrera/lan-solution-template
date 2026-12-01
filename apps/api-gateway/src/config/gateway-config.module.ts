import type { ConfigData } from '@lan-solution-template/config';
import { type DynamicModule, Global, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from './config.tokens.js';

@Global()
@Module({})
export class GatewayConfigModule {
  static forRoot(config: ConfigData): DynamicModule {
    return {
      module: GatewayConfigModule,
      providers: [{ provide: GATEWAY_CONFIG, useValue: config }],
      exports: [GATEWAY_CONFIG],
    };
  }
}
