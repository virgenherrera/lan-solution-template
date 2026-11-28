import { type DynamicModule, Global, Module } from '@nestjs/common';
import { DbAdapter } from './db-adapter.js';

@Global()
@Module({})
export class DbModule {
  static forRoot(db: DbAdapter): DynamicModule {
    return { module: DbModule, providers: [{ provide: DbAdapter, useValue: db }], exports: [DbAdapter] };
  }
}
