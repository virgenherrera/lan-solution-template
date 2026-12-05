import type { ConfigData } from '@lan-solution-template/config';
import { type DynamicModule, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { ChildProcessService } from './child-process.service.js';
import { ProcessSignals } from './process-signals.service.js';
import { ConfiguredRestartBudget } from './configured-restart-budget.js';
import { RestartGovernor } from './restart-governor.service.js';
import { StdinCommandReader } from './stdin-command.reader.js';
import { SupervisorIpc } from './supervisor-ipc.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { SupervisorService } from './supervisor.service.js';
import { ChildSlot, SupervisorState } from './supervisor.state.js';

@Module({})
export class SupervisorModule {
  static forConfig(config: ConfigData): DynamicModule {
    return {
      module: SupervisorModule,
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        SupervisorState,
        ConfiguredRestartBudget,
        RestartGovernor,
        ChildSlot,
        ChildProcessService,
        SupervisorIpc,
        SupervisorOutput,
        ProcessSignals,
        StdinCommandReader,
        SupervisorService,
      ],
      exports: [SupervisorService],
    };
  }
}
