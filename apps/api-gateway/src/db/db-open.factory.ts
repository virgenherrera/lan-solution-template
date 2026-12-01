import type { ConfigData } from '@lan-solution-template/config';
import { asBootError } from './boot-error.js';
import type { DbAdapter } from './db-adapter.js';
import type { DbEngineStrategies } from './db-engine.strategy.js';
import type { OpenMode } from './db.tokens.js';
import type { DbConfig } from './db.types.js';

export async function openAdapterFactory(
  config: ConfigData,
  strategies: DbEngineStrategies,
  mode: OpenMode,
): Promise<DbAdapter> {
  try {
    return await openEngine(config.db, strategies, mode === 'create');
  } catch (error) {
    throw asBootError(error);
  }
}

function openEngine(
  db: DbConfig,
  strategies: DbEngineStrategies,
  create: boolean,
): Promise<DbAdapter> {
  switch (db.engine) {
    case 'sqlite':
      return strategies.sqlite.open(db, create);
    case 'pg':
      return strategies.pg.open(db, create);
  }
}
