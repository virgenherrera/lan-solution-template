// Usage: bun report.ts <resultsDir>. Reads index.jsonl and the raw run files, writes report-all.md and report-excl-noisy.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? join(import.meta.dir, 'results');
interface Rec {
  id: string;
  cycle: number;
  profile: string;
  order: string[];
  exit: number;
  load1_before: number;
  load1_after: number;
  noisy: boolean;
  waited_ms: number;
}
interface Proc {
  pid: number;
  label: string;
  pss_kb: number | null;
}
interface Res {
  phase: string;
  total: number;
  counts: Record<string, number>;
  errors: Record<string, number>;
  pids: Record<string, number>;
  wall_ms: number;
  processes: Proc[];
}
interface Writer {
  id: string;
  ok: number;
  errors: Record<string, number>;
  t_start: number;
  t_end: number;
  wall_ms: number;
}
interface Check {
  journal_mode: string;
  integrity: { integrity_check: string }[];
  count: number;
  distinct_proc_seq: number;
}

const recs = readFileSync(join(dir, 'index.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as Rec);
const EXPECT: Record<string, string[]> = {
  a: ['a1', 'a2'],
  b0: ['w1', 'w2'],
  b: ['w1', 'w2'],
  c: ['c-b1', 'c-b2'],
  d: ['d1', 'd2'],
  ctl: ['ctl1'],
};
const NAMES: Record<string, string> = {
  ctl: 'control (1 instance)',
  a: '(a) node:http reusePort x2',
  b0: '(b0) node:cluster via runtime role',
  b: '(b) node:cluster, BUN_BE_BUN=1',
  c: '(c) TCP proxy + 2 backends',
  d: '(d) Bun.serve reusePort x2',
};

const median = (xs: number[]): number => {
  const s = [...xs].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length === 0 ? NaN : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const stat = (xs: number[]): string =>
  xs.length === 0
    ? 'n/a'
    : `${Math.min(...xs)} / ${median(xs)} / ${Math.max(...xs)}`;
const json = <T>(text: string, tag: string): T[] =>
  text
    .split('\n')
    .filter((l) => l.startsWith(`${tag} `))
    .map((l) => JSON.parse(l.slice(tag.length + 1)) as T);
const errStr = (e: Record<string, number>): string =>
  Object.keys(e).length === 0
    ? '0'
    : Object.entries(e)
        .map(([k, v]) => `${v}x ${k}`)
        .join('; ');

function section(text: string, variant: string): string {
  const m = new RegExp(
    `VARIANT ${variant} begin[^\\n]*\\n([\\s\\S]*?)VARIANT ${variant} end`,
  ).exec(text);
  return m ? m[1]! : '';
}

function build(label: string, keep: (r: Rec) => boolean): string {
  const out: string[] = [`# E4 report: ${label}`, ''];
  const used = recs.filter(keep);
  out.push(`Runs included: ${used.map((r) => r.id).join(', ') || 'none'}`, '');
  for (const profile of ['unthrottled', 'onethread']) {
    const pr = used.filter((r) => r.profile === profile);
    out.push(
      `## Profile ${profile} (${pr.length} runs)`,
      '',
      '### Part 1: split of 1000 requests (concurrency 8, new connection per request)',
      '',
    );
    out.push(
      '| variant | phase | run | split | errors | PSS kB per process | PSS total kB | within +-20% and 0 errors |',
      '|---|---|---|---|---|---|---|---|',
    );
    const sumPass: Record<
      string,
      { pass: number; n: number; big: number[]; err: number[]; pss: number[] }
    > = {};
    for (const v of ['ctl', 'a', 'b0', 'b', 'c', 'd']) {
      for (const phase of v === 'ctl'
        ? ['ctl-single']
        : [`${v}-balanced`, `${v}-negctl`]) {
        for (const r of pr) {
          const text = readFileSync(join(dir, `${r.id}.txt`), 'utf8');
          const res = json<Res>(section(text, v), 'RESULT').find(
            (x) => x.phase === phase,
          );
          if (!res) {
            out.push(`| ${v} | ${phase} | ${r.id} | MISSING | | | | |`);
            continue;
          }
          const ids = EXPECT[v]!;
          const counts = ids.map((i) => res.counts[i] ?? 0);
          const errs = Object.values(res.errors).reduce((a, b) => a + b, 0);
          const total = counts.reduce((a, b) => a + b, 0);
          const mean = total / ids.length;
          const within =
            ids.length === 2 &&
            counts.every((c) => Math.abs(c - 500) <= 100) &&
            errs === 0;
          const pss = res.processes
            .map((p) => `${p.label}=${p.pss_kb}`)
            .join(', ');
          const pssTotal = res.processes.reduce(
            (a, p) => a + (p.pss_kb ?? 0),
            0,
          );
          out.push(
            `| ${v} | ${phase} | ${r.id.slice(0, 5)} | ${ids.map((i, k) => `${i}:${counts[k]}`).join(' ')} | ${errStr(res.errors)} | ${pss} | ${pssTotal} | ${ids.length === 2 ? (within ? 'yes' : 'NO') : 'n/a'} |`,
          );
          void mean;
          if (phase.endsWith('balanced') || phase === 'ctl-single') {
            const s = (sumPass[phase] ??= {
              pass: 0,
              n: 0,
              big: [],
              err: [],
              pss: [],
            });
            s.n++;
            if (within) s.pass++;
            s.big.push(Math.max(...counts));
            s.err.push(errs);
            s.pss.push(pssTotal);
          }
        }
      }
    }
    out.push(
      '',
      'Summary (balanced phases): min / median / max of the busiest instance count, errors, PSS total kB',
      '',
      '| variant | runs | busiest instance (of 1000) | errors | PSS total kB | runs passing S3 E4 |',
      '|---|---|---|---|---|---|',
    );
    for (const [phase, s] of Object.entries(sumPass))
      out.push(
        `| ${NAMES[phase.split('-')[0]!]} | ${s.n} | ${stat(s.big)} | ${stat(s.err)} | ${stat(s.pss)} | ${phase === 'ctl-single' ? 'n/a (control)' : `${s.pass}/${s.n}`} |`,
      );

    out.push(
      '',
      '### Part 2: two processes, 1000 inserts each, BEGIN IMMEDIATE, busy_timeout 5000',
      '',
      '| variant | run | SQLITE_BUSY / errors w1 | errors w2 | rows ok w1 / w2 | final count | distinct (proc,seq) | integrity | total wall ms | writer wall ms w1 / w2 |',
      '|---|---|---|---|---|---|---|---|---|---|',
    );
    const walls: Record<string, number[]> = {};
    for (const v of ['sql-del', 'sql-wal']) {
      for (const r of pr) {
        const text = section(readFileSync(join(dir, `${r.id}.txt`), 'utf8'), v);
        const w = json<Writer>(text, 'WRITER');
        const c = json<Check>(text, 'CHECK')[0];
        if (w.length !== 2 || !c) {
          out.push(`| ${v} | ${r.id.slice(0, 5)} | MISSING | | | | | | | |`);
          continue;
        }
        const w1 = w.find((x) => x.id === 'w1')!,
          w2 = w.find((x) => x.id === 'w2')!;
        const total =
          Math.max(w1.t_end, w2.t_end) - Math.min(w1.t_start, w2.t_start);
        (walls[v] ??= []).push(total);
        out.push(
          `| ${v} (${c.journal_mode}) | ${r.id.slice(0, 5)} | ${errStr(w1.errors)} | ${errStr(w2.errors)} | ${w1.ok} / ${w2.ok} | ${c.count} | ${c.distinct_proc_seq} | ${c.integrity.map((i) => i.integrity_check).join(',')} | ${total} | ${w1.wall_ms} / ${w2.wall_ms} |`,
        );
      }
    }
    out.push(
      '',
      'Summary: total wall ms min / median / max, ratio to journal_mode delete (median)',
      '',
    );
    const md = median(walls['sql-del'] ?? []);
    for (const v of ['sql-del', 'sql-wal'])
      out.push(
        `- ${v}: ${stat(walls[v] ?? [])} (n=${(walls[v] ?? []).length}), ratio ${(median(walls[v] ?? []) / md || NaN).toFixed(2)}`,
      );
    out.push('');
  }
  return out.join('\n');
}

writeFileSync(
  join(dir, 'report-all.md'),
  build('all runs', () => true),
);
writeFileSync(
  join(dir, 'report-excl-noisy.md'),
  build(
    'excluding noisy runs (load1 before or after above 4)',
    (r) => !r.noisy,
  ),
);
console.log(
  'written',
  recs.length,
  'runs;',
  recs.filter((r) => r.noisy).length,
  'noisy',
);
