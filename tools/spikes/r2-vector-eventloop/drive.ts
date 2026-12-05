// Host driver for E6. Usage: bun drive.ts <resultsDir> [cycles=5] [durationMs=10000]
// Interleaved runs, one container at a time, host load1 gate before every run and load1 read after it.
import { loadavg } from 'node:os';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const IMAGE =
  'debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e';
const VOLUME = 'r2-e6-data';
const here = import.meta.dir;
const resultsDir = process.argv[2] ?? join(here, 'results');
const cycles = Number(process.argv[3] ?? 5);
const durationMs = Number(process.argv[4] ?? 10000);
const LOAD_LIMIT = 2;
const NOISY_LIMIT = 4;
const WAIT_LIMIT_MS = Number(process.env['E6_WAIT_MS'] ?? 10000);
const POLL_MS = 2000;

// Profiles. unthrottled = S2 flags; one-thread = the CPU flags of PI4_FLAGS (tools/spikes/r2-device-profile/profile.sh)
// with the S2 memory limit; no io throttle (see the evidence).
const PROFILES: Record<string, string[]> = {
  unthrottled: ['--memory=512m', '--cpus=2'],
  onethread: [
    '--memory=512m',
    '--cpuset-cpus=0-3',
    '--cpu-period=100000',
    '--cpu-quota=26000',
  ],
};
const MATRIX: { variant: string; size: number }[] = [
  { variant: 'nc', size: 50000 },
  { variant: 'pc', size: 50000 },
  { variant: 'v0', size: 10000 },
  { variant: 'v1', size: 10000 },
  { variant: 'v0', size: 50000 },
  { variant: 'v1', size: 50000 },
];

async function sh(cmd: string[]): Promise<{ code: number; out: string }> {
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
  const [out, err] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
  ]);
  return { code: await p.exited, out: out + err };
}

async function waitForQuiet(): Promise<{ waited_ms: number; load1: number }> {
  const t0 = Date.now();
  while (loadavg()[0]! > LOAD_LIMIT && Date.now() - t0 < WAIT_LIMIT_MS)
    await Bun.sleep(POLL_MS);
  return { waited_ms: Date.now() - t0, load1: loadavg()[0]! };
}

mkdirSync(resultsDir, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), 'r2-e6.'));
console.log('scratch', scratch);
let r = await sh(['bash', join(here, 'build.sh'), scratch]);
console.log('build exit', r.code, r.out);
if (r.code !== 0) process.exit(1);

if (process.env['E6_SETUP'] === '1') {
  console.log((await sh(['docker', 'volume', 'create', VOLUME])).out);
  for (const n of [10000, 50000]) {
    r = await sh([
      'docker',
      'run',
      '--rm',
      '--platform',
      'linux/arm64',
      '--memory=512m',
      '--cpus=2',
      '-v',
      `${scratch}:/w`,
      '-v',
      `${VOLUME}:/data`,
      IMAGE,
      '/w/e6',
      'build-db',
      `/data/v${n}.db`,
      String(n),
    ]);
    console.log('build-db', n, r.code, r.out);
    if (r.code !== 0) process.exit(1);
  }
}

const index = join(resultsDir, 'index.jsonl');
writeFileSync(index, '');
const t0 = Date.now();
let run = 0;
for (let cycle = 1; cycle <= cycles; cycle++) {
  for (const profile of Object.keys(PROFILES)) {
    for (const { variant, size } of MATRIX) {
      run++;
      const id = `run${String(run).padStart(2, '0')}-c${cycle}-${profile}-${variant}-${size}`;
      const quiet = await waitForQuiet();
      const load1_before = loadavg()[0]!;
      const started = Date.now();
      const res = await sh([
        'docker',
        'run',
        '--rm',
        '--platform',
        'linux/arm64',
        ...PROFILES[profile]!,
        '-v',
        `${scratch}:/w:ro`,
        '-v',
        `${VOLUME}:/data:ro`,
        IMAGE,
        'bash',
        '/w/measure.sh',
        variant,
        String(size),
        String(durationMs),
      ]);
      const load1_after = loadavg()[0]!;
      writeFileSync(join(resultsDir, `${id}.txt`), res.out);
      const rec = {
        id,
        cycle,
        profile,
        variant,
        size,
        exit: res.code,
        waited_ms: quiet.waited_ms,
        load1_before: +load1_before.toFixed(2),
        load1_after: +load1_after.toFixed(2),
        noisy: Math.max(load1_before, load1_after) > NOISY_LIMIT,
        wall_s: +((Date.now() - started) / 1000).toFixed(1),
      };
      appendFileSync(index, JSON.stringify(rec) + '\n');
      console.log(
        JSON.stringify(rec),
        `elapsed_min=${((Date.now() - t0) / 60000).toFixed(1)}`,
      );
    }
  }
}
console.log('scratch left at', scratch);
