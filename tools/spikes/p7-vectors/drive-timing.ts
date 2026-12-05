import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';

const HERE = import.meta.dir;
const DOCKERFILE = join(HERE, 'docker', 'Dockerfile.timing');
const LOAD_LIMIT = 2;
const WAIT_LIMIT_MS = 300_000;
const POLL_MS = 15_000;
const COLD_RUNS = 10;
const G5_P95_MS = 17.74;
const GATE_CELL: Cell = { n: 10000, d: 384 };
const CELLS: Cell[] = [
  { n: 10000, d: 384 },
  { n: 50000, d: 384 },
  { n: 100000, d: 384 },
  { n: 10000, d: 768 },
  { n: 10000, d: 1536 },
];
const IMPLS = [
  'g5-dot',
  'ts-sqlite',
  'ts-mem',
  'ts-sqlite-int8',
  'ts-mem-int8',
  'sqlite-vector',
  'ts-sqlite-forof',
] as const;
type Impl = (typeof IMPLS)[number];
type Kind = 'ts' | 'ext';
const KIND: Record<Impl, Kind> = {
  'g5-dot': 'ts',
  'ts-sqlite-forof': 'ts',
  'ts-sqlite': 'ts',
  'ts-mem': 'ts',
  'ts-sqlite-int8': 'ts',
  'ts-mem-int8': 'ts',
  'sqlite-vector': 'ext',
};
const DOCKER_PROFILES: Record<string, { cpus: string; memory: string }> = {
  P1: { cpus: '2', memory: '1g' },
  P2: { cpus: '4', memory: '4g' },
};

type Cell = { n: number; d: number };
type Snapshot = { at: string; load1: number; uptime: string; power: string };
type Bench = {
  command: string;
  impl: string;
  target: string;
  bun: string;
  sqlite: string;
  load_ms: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  topk_sha256: string;
  vmhwm_kb: number | null;
  db_bytes: number;
};
type Measure = {
  profile: string;
  cell: string;
  impl: string;
  exit: number;
  load1_before: number;
  listing_before: string[];
  listing_after: string[];
  rss_bytes: number | null;
  bench: Bench | null;
  stderr_tail: string;
};
type Cold = {
  profile: string;
  variant: string;
  impl: string;
  runs_ms: number[];
  p50_ms: number;
  exits: number[];
};
type ProfileRec = {
  before: Snapshot;
  after: Snapshot | null;
  waited_ms: number;
  load1_start: number;
  noisy: boolean;
  note: string;
};
type Results = {
  scratch: string;
  host: Record<string, string>;
  df: Record<string, string>;
  binaries: Record<string, { file: string; bytes: number; sha256: string }[]>;
  gen: Record<string, unknown>[];
  gate: Record<string, unknown> | null;
  profiles: Record<string, ProfileRec>;
  measures: Measure[];
  cold: Cold[];
  recall: Record<string, unknown>[];
};

type Target = {
  program(kind: Kind): string;
  db(c: Cell): string;
  argv(kind: Kind, args: string[], timed: boolean): string[];
  newCwd(): string | undefined;
  listing(cwd: string | undefined): Promise<string[]>;
  release(cwd: string | undefined): void;
  rssBytes(stderr: string, bench: Bench | null): number | null;
};

function load(scratch: string): Results {
  return JSON.parse(
    readFileSync(join(scratch, 'results.json'), 'utf8'),
  ) as Results;
}

function save(results: Results): void {
  writeFileSync(
    join(results.scratch, 'results.json'),
    JSON.stringify(results, null, 2),
  );
}

async function sh(
  argv: string[],
  cwd?: string,
): Promise<{ code: number; out: string; err: string }> {
  const proc = Bun.spawn(argv, {
    ...(cwd === undefined ? {} : { cwd }),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code: await proc.exited, out, err };
}

function tail(text: string, lines = 6): string {
  return text.trim().split('\n').slice(-lines).join('\n');
}

async function snapshot(): Promise<Snapshot> {
  const up = await sh(['uptime']);
  const batt = await sh(['pmset', '-g', 'batt']);
  return {
    at: new Date().toISOString(),
    load1: loadavg()[0]!,
    uptime: up.out.trim(),
    power: batt.out.split('\n')[0]?.trim() ?? '',
  };
}

async function waitForQuiet(): Promise<{ waited_ms: number; load1: number }> {
  const started = Date.now();
  while (loadavg()[0]! > LOAD_LIMIT && Date.now() - started < WAIT_LIMIT_MS)
    await Bun.sleep(POLL_MS);
  return { waited_ms: Date.now() - started, load1: loadavg()[0]! };
}

function parseBench(out: string): Bench | null {
  const line = out
    .trim()
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .at(-1);
  if (!line) return null;
  const parsed = JSON.parse(line) as Bench;
  return parsed.command === 'bench' ? parsed : null;
}

function cellName(c: Cell): string {
  return `${c.n}x${c.d}`;
}

function dbName(c: Cell): string {
  return `cell-${cellName(c)}.db`;
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function hostTarget(scratch: string, binDir: string): Target {
  const program = (kind: Kind) =>
    join(binDir, kind === 'ts' ? 'p7-vectors-ts-only' : 'p7-vectors');
  return {
    program,
    db: (c) => join(scratch, 'cells', dbName(c)),
    argv: (kind, args, timed) => {
      const core = ['/usr/bin/env', '-i', program(kind), ...args];
      return timed ? ['/usr/bin/time', '-l', ...core] : core;
    },
    newCwd: () => mkdtempSync(join(scratch, 'run-')),
    listing: async (cwd) => (cwd ? readdirSync(cwd) : []),
    release: (cwd) => {
      if (cwd) rmdirSync(cwd);
    },
    rssBytes: (stderr) => {
      const match = /(\d+)\s+maximum resident set size/.exec(stderr);
      return match ? Number(match[1]) : null;
    },
  };
}

function dockerTarget(cid: string): Target {
  const program = (kind: Kind) =>
    `/usr/local/bin/${kind === 'ts' ? 'p7-vectors-ts-only' : 'p7-vectors'}`;
  return {
    program,
    db: (c) => `/srv/p7-data/${dbName(c)}`,
    argv: (kind, args, timed) => {
      void timed;
      return [
        'docker',
        'exec',
        '-w',
        '/srv/p7-empty',
        cid,
        '/usr/bin/env',
        '-i',
        program(kind),
        ...args,
      ];
    },
    newCwd: () => undefined,
    listing: async () => {
      const r = await sh([
        'docker',
        'exec',
        '-w',
        '/srv/p7-empty',
        cid,
        '/usr/bin/env',
        '-i',
        '/bin/ls',
        '-A',
      ]);
      return r.out.trim() ? r.out.trim().split('\n') : [];
    },
    release: () => {},
    rssBytes: (_stderr, bench) =>
      bench && bench.vmhwm_kb !== null ? bench.vmhwm_kb * 1024 : null,
  };
}

async function measure(
  t: Target,
  profile: string,
  c: Cell,
  impl: Impl,
): Promise<Measure> {
  const args = [
    'bench',
    '--impl',
    impl,
    '--db',
    t.db(c),
    '--n',
    String(c.n),
    '--d',
    String(c.d),
    '--k',
    '10',
    '--warmup',
    '20',
    '--timed',
    '200',
  ];
  const cwd = t.newCwd();
  const listing_before = await t.listing(cwd);
  const load1_before = loadavg()[0]!;
  const r = await sh(t.argv(KIND[impl], args, true), cwd);
  const listing_after = await t.listing(cwd);
  t.release(cwd);
  const bench = parseBench(r.out);
  return {
    profile,
    cell: cellName(c),
    impl,
    exit: r.code,
    load1_before,
    listing_before,
    listing_after,
    rss_bytes: t.rssBytes(r.err, bench),
    bench,
    stderr_tail: tail(r.err),
  };
}

async function untilMarker(
  stdout: ReadableStream<Uint8Array>,
  t0: number,
): Promise<number> {
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let ms = NaN;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (Number.isNaN(ms) && text.includes('first-answer'))
      ms = performance.now() - t0;
  }
  return ms;
}

async function coldRuns(
  results: Results,
  t: Target,
  profile: string,
  variant: string,
  impl: Impl,
): Promise<void> {
  const args = [
    'bench',
    '--impl',
    impl,
    '--db',
    t.db(GATE_CELL),
    '--n',
    String(GATE_CELL.n),
    '--d',
    String(GATE_CELL.d),
    '--k',
    '10',
    '--warmup',
    '0',
    '--timed',
    '1',
    '--marker',
  ];
  const runs_ms: number[] = [];
  const exits: number[] = [];
  for (let i = 0; i < COLD_RUNS; i++) {
    const cwd = t.newCwd();
    const argv = t.argv(KIND[impl], args, false);
    const t0 = performance.now();
    const proc = Bun.spawn(argv, {
      ...(cwd === undefined ? {} : { cwd }),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stderrText = new Response(proc.stderr).text();
    const ms = await untilMarker(proc.stdout, t0);
    exits.push(await proc.exited);
    await stderrText;
    t.release(cwd);
    runs_ms.push(Math.round(ms * 1000) / 1000);
  }
  const sorted = runs_ms.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  results.cold.push({
    profile,
    variant,
    impl,
    runs_ms,
    p50_ms: sorted.length ? percentile(sorted, 0.5) : NaN,
    exits,
  });
}

async function runProfile(
  results: Results,
  name: string,
  t: Target,
  cold: boolean,
  gate: boolean,
  note: string,
): Promise<number> {
  const quiet = await waitForQuiet();
  const before = await snapshot();
  const rec: ProfileRec = {
    before,
    after: null,
    waited_ms: quiet.waited_ms,
    load1_start: quiet.load1,
    noisy: quiet.load1 > LOAD_LIMIT,
    note,
  };
  results.profiles[name] = rec;
  save(results);

  if (gate) {
    const g = await measure(t, name, GATE_CELL, 'g5-dot');
    results.measures.push(g);
    save(results);
    const p95 = g.bench?.p95_ms ?? NaN;
    const lower = G5_P95_MS * 0.75;
    const upper = G5_P95_MS * 1.25;
    const pass = p95 >= lower && p95 <= upper;
    results.gate = {
      cell: cellName(GATE_CELL),
      impl: 'g5-dot',
      profile: name,
      p95_ms: p95,
      g5_p95_ms: G5_P95_MS,
      band_ms: [lower, upper],
      pass,
      exit: g.exit,
      load1_before: g.load1_before,
    };
    save(results);
    if (!pass) {
      rec.after = await snapshot();
      save(results);
      return 3;
    }
  }

  for (const c of CELLS)
    for (const impl of IMPLS) {
      if (
        results.measures.some(
          (m) =>
            m.profile === name && m.cell === cellName(c) && m.impl === impl,
        )
      )
        continue;
      const m = await measure(t, name, c, impl);
      results.measures.push(m);
      if (m.load1_before > LOAD_LIMIT) rec.noisy = true;
      save(results);
    }

  if (cold) {
    await coldRuns(results, t, name, 'ts-only binary', 'ts-sqlite');
    await coldRuns(results, t, name, 'with-extension binary', 'sqlite-vector');
    save(results);
  }

  rec.after = await snapshot();
  if (rec.after.load1 > LOAD_LIMIT) rec.noisy = true;
  save(results);
  return 0;
}

async function stageInit(): Promise<string> {
  const scratch = mkdtempSync(join(tmpdir(), 'p7-timing-'));
  const results: Results = {
    scratch,
    host: {},
    df: {},
    binaries: {},
    gen: [],
    gate: null,
    profiles: {},
    measures: [],
    cold: [],
    recall: [],
  };
  const facts: [string, string[]][] = [
    ['cpu', ['sysctl', '-n', 'machdep.cpu.brand_string']],
    ['memsize_bytes', ['sysctl', '-n', 'hw.memsize']],
    ['ncpu', ['sysctl', '-n', 'hw.ncpu']],
    ['macos', ['sw_vers', '-productVersion']],
    ['uname', ['uname', '-a']],
    ['bun', ['bun', '--version']],
    ['docker', ['docker', 'version', '--format', '{{.Server.Version}}']],
    [
      'docker_info',
      [
        'docker',
        'info',
        '--format',
        'ncpu={{.NCPU}} mem_total={{.MemTotal}} arch={{.Architecture}} os={{.OperatingSystem}}',
      ],
    ],
    ['df_h', ['df', '-h', '/']],
    ['df_k', ['df', '-k', '/']],
  ];
  for (const [key, argv] of facts) {
    const r = await sh(argv);
    results.host[key] =
      r.code === 0 ? r.out.trim() : `exit ${r.code}: ${tail(r.err, 2)}`;
  }
  results.df.before = results.host.df_h!;
  mkdirSync(join(scratch, 'cells'));
  save(results);
  return scratch;
}

async function stageBuild(scratch: string): Promise<void> {
  const results = load(scratch);
  for (const target of ['darwin-arm64', 'linux-arm64']) {
    const out = join(scratch, 'bin', target);
    mkdirSync(out, { recursive: true });
    const r = await sh(['bash', join(HERE, 'build.sh'), target, out]);
    if (r.code !== 0)
      throw new Error(`build ${target} exit ${r.code}: ${tail(r.err, 20)}`);
    results.binaries[target] = ['p7-vectors', 'p7-vectors-ts-only'].map(
      (file) => {
        const bytes = readFileSync(join(out, file));
        return {
          file,
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      },
    );
  }
  save(results);
}

async function stageGen(scratch: string): Promise<void> {
  const results = load(scratch);
  const bin = join(scratch, 'bin', 'darwin-arm64', 'p7-vectors');
  for (const c of CELLS) {
    const cwd = mkdtempSync(join(scratch, 'gen-run-'));
    const r = await sh(
      [
        '/usr/bin/env',
        '-i',
        bin,
        'gen',
        '--n',
        String(c.n),
        '--d',
        String(c.d),
        '--out',
        join(scratch, 'cells', dbName(c)),
      ],
      cwd,
    );
    rmdirSync(cwd);
    const parsed =
      r.code === 0
        ? JSON.parse(r.out.trim().split('\n').at(-1)!)
        : { error: tail(r.err, 4) };
    results.gen.push({ cell: cellName(c), exit: r.code, ...parsed });
    if (r.code !== 0) break;
  }
  save(results);
}

async function stageHost(scratch: string): Promise<number> {
  const results = load(scratch);
  const t = hostTarget(scratch, join(scratch, 'bin', 'darwin-arm64'));
  return runProfile(
    results,
    'P0',
    t,
    true,
    true,
    'macOS arm64 native, /usr/bin/time -l, env -i',
  );
}

async function stageDocker(scratch: string, name: string): Promise<number> {
  const results = load(scratch);
  const { cpus, memory } = DOCKER_PROFILES[name]!;
  const ctx = mkdtempSync(join(scratch, `ctx-${name}-`));
  for (const file of ['p7-vectors', 'p7-vectors-ts-only'])
    copyFileSync(join(scratch, 'bin', 'linux-arm64', file), join(ctx, file));
  const image = `p7-timing-${name.toLowerCase()}-arm64:${Date.now()}`;
  const built = await sh([
    'docker',
    'build',
    '--platform',
    'linux/arm64',
    '-f',
    DOCKERFILE,
    '-t',
    image,
    ctx,
  ]);
  if (built.code !== 0)
    throw new Error(`docker build exit ${built.code}: ${tail(built.err, 10)}`);
  const cname = `p7-timing-${name.toLowerCase()}-${Date.now()}`;
  const started = await sh([
    'docker',
    'run',
    '-d',
    '--name',
    cname,
    '--platform',
    'linux/arm64',
    `--cpus=${cpus}`,
    `--memory=${memory}`,
    '--entrypoint',
    '/bin/sleep',
    image,
    'infinity',
  ]);
  if (started.code !== 0)
    throw new Error(
      `docker run exit ${started.code}: ${tail(started.err, 10)}`,
    );
  const cid = started.out.trim();
  let code = 0;
  try {
    for (const c of CELLS) {
      const cp = await sh([
        'docker',
        'cp',
        join(scratch, 'cells', dbName(c)),
        `${cid}:/srv/p7-data/${dbName(c)}`,
      ]);
      if (cp.code !== 0)
        throw new Error(`docker cp exit ${cp.code}: ${tail(cp.err, 4)}`);
    }
    const inspect = await sh([
      'docker',
      'inspect',
      '--format',
      'nanocpus={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}} memswap={{.HostConfig.MemorySwap}} platform={{.Platform}}',
      cid,
    ]);
    code = await runProfile(
      results,
      name,
      dockerTarget(cid),
      name === 'P1',
      false,
      `docker linux/arm64 --cpus=${cpus} --memory=${memory}; image=${image}; cid=${cid}; inspect: ${inspect.out.trim()}`,
    );
  } finally {
    await sh(['docker', 'rm', '-f', cid]);
    await sh(['docker', 'rmi', '-f', image]);
    rmSync(ctx, { recursive: true, force: true });
  }
  return code;
}

async function stageRecall(scratch: string): Promise<void> {
  const results = load(scratch);
  const bin = join(scratch, 'bin', 'darwin-arm64', 'p7-vectors-ts-only');
  for (const c of CELLS) {
    const cwd = mkdtempSync(join(scratch, 'recall-run-'));
    const r = await sh(
      [
        '/usr/bin/env',
        '-i',
        bin,
        'recall',
        '--n',
        String(c.n),
        '--d',
        String(c.d),
        '--k',
        '10',
        '--db',
        join(scratch, 'cells', dbName(c)),
      ],
      cwd,
    );
    rmdirSync(cwd);
    const parsed =
      r.code === 0
        ? JSON.parse(r.out.trim().split('\n').at(-1)!)
        : { error: tail(r.err, 4) };
    results.recall.push({ cell: cellName(c), exit: r.code, ...parsed });
  }
  save(results);
}

function md(headers: string[], rows: unknown[][]): string {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `|${headers.map(() => '---').join('|')}|`;
  const body = rows.map(
    (r) =>
      `| ${r.map((v) => (v === null || v === undefined ? '' : String(v))).join(' | ')} |`,
  );
  return [head, sep, ...body].join('\n');
}

function mb(bytes: number | null): string {
  return bytes === null ? 'not measured' : (bytes / 1048576).toFixed(1);
}

async function stageReport(scratch: string): Promise<void> {
  const results = load(scratch);
  const df = await sh(['df', '-h', '/']);
  results.df.after = df.out.trim();
  save(results);
  const sections: string[] = [];
  sections.push(
    '## Matrix\n\n' +
      md(
        [
          'cell',
          'impl',
          'profile',
          'p50 ms',
          'p95 ms',
          'p99 ms',
          'peak RSS MB',
          'db bytes',
          'load ms',
          'exit',
          'load1 before',
          'notes',
        ],
        results.measures.map((m) => [
          m.cell,
          m.impl,
          m.profile,
          m.bench?.p50_ms ?? 'not measured',
          m.bench?.p95_ms ?? 'not measured',
          m.bench?.p99_ms ?? 'not measured',
          mb(m.rss_bytes),
          m.bench?.db_bytes ?? 'not measured',
          m.bench?.load_ms ?? 'not measured',
          m.exit,
          m.load1_before.toFixed(2),
          m.bench
            ? `topk ${m.bench.topk_sha256.slice(0, 12)}`
            : `no result: ${m.stderr_tail.split('\n').slice(-1)[0] ?? ''}`,
        ]),
      ),
  );
  sections.push(
    '## Reference profile P1 thresholds (listed only)\n\n' +
      md(
        ['cell', 'impl', 'p95 <= 200 ms', 'RSS <= 400 MB'],
        results.measures
          .filter((m) => m.profile === 'P1')
          .map((m) => [
            m.cell,
            m.impl,
            m.bench ? m.bench.p95_ms <= 200 : 'not measured',
            m.rss_bytes === null
              ? 'not measured'
              : m.rss_bytes <= 400 * 1048576,
          ]),
      ),
  );
  sections.push(
    '## Cold start (exec to first answer, 10k x 384)\n\n' +
      md(
        ['profile', 'variant', 'impl', 'p50 ms', 'runs ms', 'exits'],
        results.cold.map((c) => [
          c.profile,
          c.variant,
          c.impl,
          c.p50_ms.toFixed(1),
          c.runs_ms.map((x) => x.toFixed(1)).join(' '),
          c.exits.join(' '),
        ]),
      ),
  );
  sections.push(
    '## Recall@10 int8 vs f32 (host, 200 queries)\n\n' +
      md(
        ['cell', 'recall mean', 'recall min', 'identical lists', 'exit'],
        results.recall.map((r) => [
          r.cell,
          r.recall_mean ?? r.error,
          r.recall_min ?? '',
          r.identical_lists ?? '',
          r.exit,
        ]),
      ),
  );
  sections.push(
    '## Profiles and power/load snapshots\n\n' +
      md(
        [
          'profile',
          'waited s',
          'load1 at start',
          'NOISY',
          'power before',
          'uptime before',
          'uptime after',
          'power after',
        ],
        Object.entries(results.profiles).map(([name, p]) => [
          name,
          (p.waited_ms / 1000).toFixed(0),
          p.load1_start.toFixed(2),
          p.noisy,
          p.before.power,
          p.before.uptime,
          p.after?.uptime ?? 'not taken',
          p.after?.power ?? '',
        ]),
      ),
  );
  sections.push(
    '## Binaries\n\n' +
      md(
        ['target', 'file', 'bytes', 'sha256'],
        Object.entries(results.binaries).flatMap(([t, bs]) =>
          bs.map((b) => [t, b.file, b.bytes, b.sha256]),
        ),
      ),
  );
  sections.push(
    '## Generated datasets\n\n' +
      md(
        ['cell', 'exit', 'db bytes'],
        results.gen.map((g) => [
          g.cell as string,
          g.exit as number,
          (g.db_bytes ?? 'error') as number | string,
        ]),
      ),
  );
  sections.push(
    '## Gate\n\n```json\n' + JSON.stringify(results.gate, null, 2) + '\n```',
  );
  sections.push(
    '## Host\n\n```json\n' +
      JSON.stringify(
        {
          ...results.host,
          df_before: results.df.before,
          df_after: results.df.after,
        },
        null,
        2,
      ) +
      '\n```',
  );
  writeFileSync(join(scratch, 'results.md'), sections.join('\n\n') + '\n');
  console.log(join(scratch, 'results.md'));
}

const [stage, scratchArg] = process.argv.slice(2);
let code = 0;
if (stage === 'init') console.log(await stageInit());
else if (stage === 'build') await stageBuild(scratchArg!);
else if (stage === 'gen') await stageGen(scratchArg!);
else if (stage === 'p0') code = await stageHost(scratchArg!);
else if (stage === 'p1' || stage === 'p2')
  code = await stageDocker(scratchArg!, stage.toUpperCase());
else if (stage === 'recall') await stageRecall(scratchArg!);
else if (stage === 'report') await stageReport(scratchArg!);
else throw new Error(`unknown stage ${stage}`);
process.exit(code);
