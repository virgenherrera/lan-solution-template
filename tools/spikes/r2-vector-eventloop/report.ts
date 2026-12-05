// Usage: bun report.ts <resultsDir>. Prints markdown tables (every run, then min/median/max and ratio to the negative control).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'results';
interface Idx {
  id: string;
  cycle: number;
  profile: string;
  variant: string;
  size: number;
  exit: number;
  load1_before: number;
  load1_after: number;
  noisy: boolean;
}
interface Row extends Idx {
  n: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  sps: number | null;
  sp95: number | null;
  errs: number | null;
  pssIdle: number;
  pssEnd: number;
}

const idx = readFileSync(join(dir, 'index.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Idx);
let rows: Row[] = [];
for (const i of idx) {
  const txt = readFileSync(join(dir, `${i.id}.txt`), 'utf8');
  const h = txt.split('\n').find((l) => l.includes('"role":"health"'));
  const l = txt.split('\n').find((x) => x.includes('"role":"load"'));
  const r = txt.split('\n').find((x) => x.startsWith('RUN '));
  if (!h || !r) {
    console.log(`NO NUMBERS in ${i.id}.txt`);
    continue;
  }
  const hj = JSON.parse(h) as Record<string, number>;
  const lj = l ? (JSON.parse(l) as Record<string, number>) : null;
  const kv = Object.fromEntries(
    r
      .slice(4)
      .split(' ')
      .map((p) => p.split('=')),
  );
  rows.push({
    ...i,
    n: hj['n']!,
    p50: hj['p50_ms']!,
    p95: hj['p95_ms']!,
    p99: hj['p99_ms']!,
    max: hj['max_ms']!,
    sps: lj?.['searches_per_s'] ?? null,
    sp95: lj?.['search_p95_ms'] ?? null,
    errs: lj?.['errors'] ?? null,
    pssIdle: +kv['pss_idle_kb']!,
    pssEnd: +kv['pss_end_kb']!,
  });
}
if (process.env['EXCL'] === '1') rows = rows.filter((r) => !r.noisy);
const med = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const f = (x: number | null): string =>
  x === null ? '-' : String(+x.toFixed(2));

console.log('### Every run\n');
console.log(
  '| run | profile | variant | size | exit | load1 before | load1 after | noisy | health n | p50 ms | p95 ms | p99 ms | max ms | searches/s | search p95 ms | search errors | PSS idle kB | PSS end kB |',
);
console.log(
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
);
for (const r of rows)
  console.log(
    `| ${r.id} | ${r.profile} | ${r.variant} | ${r.variant === 'nc' || r.variant === 'pc' ? '-' : r.size} | ${r.exit} | ${r.load1_before} | ${r.load1_after} | ${r.noisy ? 'yes' : 'no'} | ${r.n} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.max} | ${f(r.sps)} | ${f(r.sp95)} | ${f(r.errs)} | ${r.pssIdle} | ${r.pssEnd} |`,
  );

console.log(
  '\n### Summary (all runs, noisy ones included; min / median / max over the runs of one cell)\n',
);
console.log(
  '| profile | variant | size | runs | health p50 ms | health p95 ms min / median / max | p95 ratio to NC median | health p99 median ms | health max median ms | searches/s median | PSS idle kB median | PSS end kB median |',
);
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const profile of ['unthrottled', 'onethread']) {
  const nc = rows.filter((r) => r.profile === profile && r.variant === 'nc');
  const ncMed = med(nc.map((r) => r.p95));
  for (const [variant, size] of [
    ['nc', 50000],
    ['pc', 50000],
    ['v0', 10000],
    ['v1', 10000],
    ['v0', 50000],
    ['v1', 50000],
  ] as const) {
    const c = rows.filter(
      (r) => r.profile === profile && r.variant === variant && r.size === size,
    );
    if (!c.length) continue;
    const p95 = c.map((r) => r.p95);
    const sps = c.filter((r) => r.sps !== null).map((r) => r.sps!);
    console.log(
      `| ${profile} | ${variant} | ${variant === 'nc' || variant === 'pc' ? '-' : size} | ${c.length} | ${f(med(c.map((r) => r.p50)))} | ${Math.min(...p95)} / ${f(med(p95))} / ${Math.max(...p95)} | ${f(med(p95) / ncMed)} | ${f(med(c.map((r) => r.p99)))} | ${f(med(c.map((r) => r.max)))} | ${sps.length ? f(med(sps)) : '-'} | ${med(c.map((r) => r.pssIdle))} | ${med(c.map((r) => r.pssEnd))} |`,
    );
  }
}
const noisy = rows.filter((r) => r.noisy).length;
console.log(
  `\nRuns: ${rows.length}, flagged noisy (load1 before or after above 4): ${noisy}, exit codes: ${[...new Set(rows.map((r) => r.exit))].join(', ')}`,
);
