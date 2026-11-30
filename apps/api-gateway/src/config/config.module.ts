import { type DynamicModule, Module } from '@nestjs/common';
import { AppConfig } from '@lan-solution-template/config';

@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return { module: ConfigModule, providers: [{ provide: AppConfig, useValue: config }], exports: [AppConfig] };
  }
}
