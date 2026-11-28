import { NestFactory } from '@nestjs/core';
import { AppConfig } from './config/app-config.js';
import { baseDir } from './config/base-dir.js';
import { loadConfig } from './config/load-config.js';
import { openDatabase } from './db/open-database.js';
import { RootModule } from './root.module.js';

// Boot order: config, dirs, adapter, migrations, schema gate, app_meta upsert, then listen.
async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(baseDir(), config.db);
  const app = await NestFactory.create(RootModule.register(config, db));
  const { net } = app.get(AppConfig);
  await app.listen(net.httpPort, net.bind);
}
await bootstrap();
