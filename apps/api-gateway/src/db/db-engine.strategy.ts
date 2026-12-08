import type { DbAdapter } from './db-adapter.js';
import type { DbConfig, Engine } from './db.types.js';

export interface DbEngineStrategy<E extends Engine> {
  open(config: Extract<DbConfig, { engine: E }>, create: boolean): Promise<DbAdapter>;
}

export type DbEngineStrategies = { readonly [E in Engine]: DbEngineStrategy<E> };
