import { RestartBudget } from '../../../apps/api-gateway/src/supervisor/restart-policy.js';

const WINDOW_MS = 60_000;
const MAX_RESTARTS = 3;
const attempts: Array<{ at: number; expected: 'ALLOWED' | 'REFUSED' }> = [
  { at: 0, expected: 'ALLOWED' },
  { at: 10_000, expected: 'ALLOWED' },
  { at: 20_000, expected: 'ALLOWED' },
  { at: 30_000, expected: 'REFUSED' },
  { at: 59_999, expected: 'REFUSED' },
  { at: 60_000, expected: 'ALLOWED' },
  { at: 60_001, expected: 'REFUSED' },
];

const budget = new RestartBudget(WINDOW_MS, MAX_RESTARTS);
let mismatches = 0;
for (const { at, expected } of attempts) {
  const countBefore = budget.count(at);
  const refused = budget.exhausted(at);
  if (!refused) budget.record(at);
  const verdict = refused ? 'REFUSED' : 'ALLOWED';
  if (verdict !== expected) mismatches++;
  console.log(
    `t=${at}ms restarts_in_window_before=${countBefore} verdict=${verdict} expected=${expected}`,
  );
}
console.log(
  mismatches === 0 ? 'BUDGET_OK' : `BUDGET_MISMATCH count=${mismatches}`,
);
process.exitCode = mismatches === 0 ? 0 : 1;
