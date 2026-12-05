import { loadConfig } from '../../../libs/config/src/index.js';
import { NestFactory } from '@nestjs/core';
import { DbMigrationService } from '../../../apps/api-gateway/src/db/db-migration.service.js';
import { BootModule } from '../../../apps/api-gateway/src/process/boot.module.js';

const config = loadConfig();
const migrator = await NestFactory.createApplicationContext(
  BootModule.forConfig(config),
  { logger: false },
);
await migrator.get(DbMigrationService).migrate();
await migrator.close();
process.exit(0);
