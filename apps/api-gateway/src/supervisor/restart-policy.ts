// The only place with supervisor timing rules. Values that tests must shrink come from config.supervisor; these two are fixed (same values as the old supervisor).
export const BACKOFF_CAP_MS = 30_000;
export const JITTER_RATIO = 0.2;

// min(base * 2^n, 30000) ms, spread by +-20 %. `random` is a value in [0, 1).
export function backoffMs(restartsInWindow: number, baseMs: number, random: number): number {
  const delay = Math.min(baseMs * 2 ** restartsInWindow, BACKOFF_CAP_MS);
  return Math.round(delay * (1 + (random * 2 - 1) * JITTER_RATIO));
}

// Restart timestamps inside a sliding window; a stable run clears them.
export class RestartBudget {
  private stamps: number[] = [];

  constructor(
    private readonly windowMs: number,
    private readonly maxRestarts: number,
  ) {}

  count(now: number): number {
    this.stamps = this.stamps.filter((at) => now - at < this.windowMs);
    return this.stamps.length;
  }

  exhausted(now: number): boolean {
    return this.count(now) >= this.maxRestarts;
  }

  record(now: number): void {
    this.stamps.push(now);
  }

  reset(): void {
    this.stamps = [];
  }
}
