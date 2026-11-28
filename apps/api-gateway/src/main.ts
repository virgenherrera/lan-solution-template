import { NestFactory } from '@nestjs/core';
import { AppConfig } from './config/app-config.js';
import { loadConfig } from './config/load-config.js';
import { RootModule } from './root.module.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(RootModule.register(config));
  const { net } = app.get(AppConfig);
  await app.listen(net.httpPort, net.bind);
}
await bootstrap();
