import { Module } from '@nestjs/common';
import { CommandRouter } from './command-router.service.js';
import { ExtensionHostCommand } from './extension-host.command.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Module({
  providers: [
    GatewayCommand,
    SuperviseCommand,
    ExtensionHostCommand,
    CommandRouter,
  ],
  exports: [CommandRouter],
})
export class CommandModule {}
