import type { ConfigData } from '@lan-solution-template/config';
import { type DynamicModule, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { CertRenewalScheduler } from './cert-renewal.scheduler.js';
import { ChildProcessService } from './child-process.service.js';
import { ProcessSignals } from './process-signals.service.js';
import { RestartGovernor } from './restart-governor.service.js';
import { RestartBudget } from './restart-policy.js';
import { StdinCommandReader } from './stdin-command.reader.js';
import { SupervisorIpc } from './supervisor-ipc.service.js';
import { SupervisorOutput } from './supervisor-output.service.js';
import { SupervisorService } from './supervisor.service.js';
import { SupervisorState } from './supervisor.state.js';

@Module({})
export class SupervisorModule {
  static forConfig(config: ConfigData): DynamicModule {
    return {
      module: SupervisorModule,
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        { provide: SupervisorState, useClass: SupervisorState },
        { provide: ChildProcessService, useClass: ChildProcessService },
        { provide: SupervisorIpc, useClass: SupervisorIpc },
        { provide: SupervisorOutput, useClass: SupervisorOutput },
        { provide: ProcessSignals, useClass: ProcessSignals },
        {
          provide: RestartGovernor,
          useFactory: (cfg: ConfigData) =>
            new RestartGovernor(
              new RestartBudget(
                cfg.supervisor.restartWindowMs,
                cfg.supervisor.maxRestarts,
              ),
              cfg.supervisor.restartBackoffBaseMs,
            ),
          inject: [GATEWAY_CONFIG],
        },
        {
          provide: StdinCommandReader,
          useFactory: (state: SupervisorState, output: SupervisorOutput) =>
            new StdinCommandReader(state, output),
          inject: [SupervisorState, SupervisorOutput],
        },
        {
          provide: CertRenewalScheduler,
          useFactory: (cfg: ConfigData, state: SupervisorState) =>
            new CertRenewalScheduler(cfg, state),
          inject: [GATEWAY_CONFIG, SupervisorState],
        },
        {
          provide: SupervisorService,
          useFactory: (
            cfg: ConfigData,
            state: SupervisorState,
            children: ChildProcessService,
            governor: RestartGovernor,
            ipc: SupervisorIpc,
            output: SupervisorOutput,
            signals: ProcessSignals,
            stdin: StdinCommandReader,
            certs: CertRenewalScheduler,
          ) =>
            new SupervisorService(
              cfg,
              state,
              children,
              governor,
              ipc,
              output,
              signals,
              stdin,
              certs,
            ),
          inject: [
            GATEWAY_CONFIG,
            SupervisorState,
            ChildProcessService,
            RestartGovernor,
            SupervisorIpc,
            SupervisorOutput,
            ProcessSignals,
            StdinCommandReader,
            CertRenewalScheduler,
          ],
        },
      ],
      exports: [SupervisorService],
    };
  }
}
