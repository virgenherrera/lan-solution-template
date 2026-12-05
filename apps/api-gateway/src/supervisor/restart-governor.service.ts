import type { ConfigData } from '@lan-solution-template/config';
import { Inject, Injectable, Scope } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/config.tokens.js';
import { ConfiguredRestartBudget } from './configured-restart-budget.js';
import type { RestartBudget } from './restart-policy.js';
import { backoffMs } from './restart-policy.js';

@Injectable({ scope: Scope.TRANSIENT })
export class RestartGovernor {
  private readonly backoffBaseMs: number;

  constructor(
    @Inject(ConfiguredRestartBudget) private readonly budget: RestartBudget,
    @Inject(GATEWAY_CONFIG) config: ConfigData,
  ) {
    this.backoffBaseMs = config.supervisor.restartBackoffBaseMs;
  }

  count(now: number): number {
    return this.budget.count(now);
  }

  exhausted(now: number): boolean {
    return this.budget.exhausted(now);
  }

  delayFor(now: number): number {
    return backoffMs(this.budget.count(now), this.backoffBaseMs, Math.random());
  }

  record(now: number): void {
    this.budget.record(now);
  }

  reset(): void {
    this.budget.reset();
  }
}
