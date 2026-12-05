import { Inject, Injectable } from '@nestjs/common';
import { parseCli } from '../cli.schema.js';
import { EXIT_USAGE } from '../process/exit-codes.js';
import { CHILD_NAMES } from '../supervisor/child-registry.js';
import { ExtensionHostCommand } from './extension-host.command.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

@Injectable()
export class CommandRouter {
  constructor(
    @Inject(GatewayCommand) private readonly gatewayCommand: GatewayCommand,
    @Inject(SuperviseCommand)
    private readonly superviseCommand: SuperviseCommand,
    @Inject(ExtensionHostCommand)
    private readonly extensionHostCommand: ExtensionHostCommand,
  ) {}

  async run(args: readonly string[]): Promise<number | undefined> {
    const command = parseCli(args);
    if (command === 'supervise') return this.superviseCommand.run();
    if (command === 'gateway') return this.gatewayCommand.run();
    if (command === 'extension-host') return this.extensionHostCommand.run();
    process.stderr.write(
      `usage: api-gateway [--service ${CHILD_NAMES.join('|')}]\n`,
    );
    return EXIT_USAGE;
  }
}
