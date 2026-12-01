import { parseCli } from '../cli.schema.js';
import { EXIT_USAGE } from '../process/exit-codes.js';
import { CertCommand } from './cert.command.js';
import { GatewayCommand } from './gateway.command.js';
import { SuperviseCommand } from './supervise.command.js';

export class CommandRouter {
  constructor(
    private readonly certCommand: CertCommand,
    private readonly gatewayCommand: GatewayCommand,
    private readonly superviseCommand: SuperviseCommand,
  ) {}

  async run(args: readonly string[]): Promise<number | undefined> {
    const command = parseCli(args);
    if (command === 'supervise') return this.superviseCommand.run();
    if (command === 'generate-certs') {
      this.certCommand.generateCerts();
      return undefined;
    }
    if (command === 'gateway') return this.gatewayCommand.run();
    process.stderr.write(
      'usage: api-gateway [--generate-certs | --service gateway]\n',
    );
    return EXIT_USAGE;
  }
}
