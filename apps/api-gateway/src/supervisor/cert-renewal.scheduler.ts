import type { ConfigData } from '@lan-solution-template/config';
import type { SupervisorState } from './supervisor.state.js';

export class CertRenewalScheduler {
  constructor(
    private readonly config: ConfigData,
    private readonly state: SupervisorState,
  ) {}

  start(tick: () => void): void {
    this.state.certTimer = setInterval(
      tick,
      this.config.supervisor.certCheckIntervalMs,
    );
  }

  stop(): void {
    clearInterval(this.state.certTimer);
  }
}
