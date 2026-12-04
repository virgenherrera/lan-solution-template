import { Injectable } from '@nestjs/common';
import { loadConfig } from '@lan-solution-template/config';
import { NestFactory } from '@nestjs/core';
import { DbMigrationService } from '../db/db-migration.service.js';
import { BootModule } from '../process/boot.module.js';
import { SupervisorModule } from '../supervisor/supervisor.module.js';
import { SupervisorService } from '../supervisor/supervisor.service.js';

@Injectable()
export class SuperviseCommand {
  async run(): Promise<number> {
    const config = loadConfig();
    const migrator = await NestFactory.createApplicationContext(
      BootModule.forConfig(config),
      { logger: false },
    );
    await migrator.get(DbMigrationService).migrate();
    await migrator.close();
    const supervisor = await NestFactory.createApplicationContext(
      SupervisorModule.forConfig(config),
      { logger: false },
    );
    return supervisor.get(SupervisorService).run();
  }
}
