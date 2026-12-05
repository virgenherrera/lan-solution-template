import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable, Scope } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { RestartBudget } from './restart-policy.js';

@Injectable({ scope: Scope.TRANSIENT })
export class ConfiguredRestartBudget extends RestartBudget {
  constructor(@Inject(GATEWAY_CONFIG) config: ConfigData) {
    super(config.supervisor.restartWindowMs, config.supervisor.maxRestarts);
  }
}
