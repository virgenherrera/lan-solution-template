import { type RestartBudget, backoffMs } from './restart-policy.js';

export class RestartGovernor {
  constructor(
    private readonly budget: RestartBudget,
    private readonly backoffBaseMs: number,
  ) {}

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
