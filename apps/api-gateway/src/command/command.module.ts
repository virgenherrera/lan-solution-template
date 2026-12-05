import { Module } from '@nestjs/common';
import { StderrLog } from '../log/stderr-log.service.js';
import { ProcessEvents } from '../process/process-events.service.js';
import { CommandRouter } from './command-router.service.js';
import { ExtensionHostCommand } from './extension-host.command.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Module({
  providers: [
    ProcessEvents,
    StderrLog,
    GatewayCommand,
    SuperviseCommand,
    ExtensionHostCommand,
    CommandRouter,
  ],
  exports: [CommandRouter],
})
export class CommandModule {}
