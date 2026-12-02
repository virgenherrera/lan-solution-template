import { Module } from '@nestjs/common';
import { CommandRouter } from './command-router.service.js';
import { ExtensionHostCommand } from './extension-host.command.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Module({
  providers: [
    { provide: GatewayCommand, useClass: GatewayCommand },
    { provide: SuperviseCommand, useClass: SuperviseCommand },
    { provide: ExtensionHostCommand, useClass: ExtensionHostCommand },
    {
      provide: CommandRouter,
      useFactory: (
        gatewayCommand: GatewayCommand,
        superviseCommand: SuperviseCommand,
        extensionHostCommand: ExtensionHostCommand,
      ) =>
        new CommandRouter(
          gatewayCommand,
          superviseCommand,
          extensionHostCommand,
        ),
      inject: [GatewayCommand, SuperviseCommand, ExtensionHostCommand],
    },
  ],
  exports: [CommandRouter],
})
export class CommandModule {}
