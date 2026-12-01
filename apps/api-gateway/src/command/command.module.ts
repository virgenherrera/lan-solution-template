import { Module } from '@nestjs/common';
import { CertCommand } from './cert.command.js';
import { CommandRouter } from './command-router.service.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Module({
  providers: [
    { provide: CertCommand, useClass: CertCommand },
    { provide: GatewayCommand, useClass: GatewayCommand },
    {
      provide: SuperviseCommand,
      useFactory: (certCommand: CertCommand) =>
        new SuperviseCommand(certCommand),
      inject: [CertCommand],
    },
    {
      provide: CommandRouter,
      useFactory: (
        certCommand: CertCommand,
        gatewayCommand: GatewayCommand,
        superviseCommand: SuperviseCommand,
      ) => new CommandRouter(certCommand, gatewayCommand, superviseCommand),
      inject: [CertCommand, GatewayCommand, SuperviseCommand],
    },
  ],
  exports: [CommandRouter],
})
export class CommandModule {}
