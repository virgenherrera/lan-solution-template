import { Module } from '@nestjs/common';
import { CommandRouter } from './command-router.service.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Module({
  providers: [
    { provide: GatewayCommand, useClass: GatewayCommand },
    { provide: SuperviseCommand, useClass: SuperviseCommand },
    {
      provide: CommandRouter,
      useFactory: (
        gatewayCommand: GatewayCommand,
        superviseCommand: SuperviseCommand,
      ) => new CommandRouter(gatewayCommand, superviseCommand),
      inject: [GatewayCommand, SuperviseCommand],
    },
  ],
  exports: [CommandRouter],
})
export class CommandModule {}
