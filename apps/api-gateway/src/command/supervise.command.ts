import { baseDir, loadConfig } from '@lan-solution-template/config';
import { ensureCerts } from '@lan-solution-template/tls';
import { NestFactory } from '@nestjs/core';
import { DbMigrationService } from '../db/db-migration.service.js';
import { BootModule } from '../process/boot.module.js';
import { SupervisorModule } from '../supervisor/supervisor.module.js';
import { SupervisorService } from '../supervisor/supervisor.service.js';
import { CertCommand } from './cert.command.js';

export class SuperviseCommand {
  constructor(private readonly certCommand: CertCommand) {}

  async run(): Promise<number> {
    const config = loadConfig();
    const migrator = await NestFactory.createApplicationContext(
      BootModule.forConfig(config),
      { logger: false },
    );
    await migrator.get(DbMigrationService).migrate();
    await migrator.close();
    const boot = ensureCerts(baseDir(), config.tls.extraNames);
    this.certCommand.reportCerts(boot);
    let knownLeaf = boot.leafCertPem;
    const checkCerts = (): string | undefined => {
      const certs = ensureCerts(baseDir(), config.tls.extraNames);
      this.certCommand.reportCerts(certs);
      if (certs.leafCertPem === knownLeaf) return undefined;
      knownLeaf = certs.leafCertPem;
      return 'leaf renewed';
    };
    const supervisor = await NestFactory.createApplicationContext(
      SupervisorModule.forConfig(config),
      { logger: false },
    );
    return supervisor.get(SupervisorService).run(checkCerts);
  }
}
