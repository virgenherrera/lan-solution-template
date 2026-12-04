// Host driver for E4. Usage: bun drive.ts <resultsDir> [fromCycle=1] [toCycle=5]
// One container at a time; every container runs all variants once (order rotated per cycle = interleaved); host load1 gate before every run and load1 read after it.
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';

const IMAGE =
  'debian@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e';
const here = import.meta.dir;
const resultsDir = process.argv[2] ?? join(here, 'results');
const fromCycle = Number(process.argv[3] ?? 1);
const toCycle = Number(process.argv[4] ?? 5);
const LOAD_LIMIT = 2;
const NOISY_LIMIT = 4;
const WAIT_LIMIT_MS = Number(process.env['E4_WAIT_MS'] ?? 15000);
const POLL_MS = 2000;
const VARIANTS = ['ctl', 'a', 'b0', 'b', 'c', 'd', 'sql-del', 'sql-wal'];

// unthrottled = S2 flags; onethread = the CPU flags of PI4_FLAGS (tools/spikes/r2-device-profile/profile.sh) with the S2 memory limit, no io throttle.
const PROFILES: Record<string, string[]> = {
  unthrottled: ['--memory=512m', '--cpus=2'],
  onethread: [
    '--memory=512m',
    '--cpuset-cpus=0-3',
    '--cpu-period=100000',
    '--cpu-quota=26000',
  ],
};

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
const scratch = mkdtempSync(join(tmpdir(), 'r2-e4.'));
console.log('scratch', scratch);
const built = await sh(['bash', join(here, 'build.sh'), scratch]);
console.log('build exit', built.code, built.out);
if (built.code !== 0) process.exit(1);

const index = join(resultsDir, 'index.jsonl');
if (fromCycle === 1) writeFileSync(index, '');
const t0 = Date.now();
let run = (fromCycle - 1) * Object.keys(PROFILES).length;
for (let cycle = fromCycle; cycle <= toCycle; cycle++) {
  const shift = (cycle - 1) % VARIANTS.length;
  const order = [...VARIANTS.slice(shift), ...VARIANTS.slice(0, shift)];
  for (const profile of Object.keys(PROFILES)) {
    run++;
    const id = `run${String(run).padStart(2, '0')}-c${cycle}-${profile}`;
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
      IMAGE,
      'bash',
      '/w/measure.sh',
      ...order,
    ]);
    const load1_after = loadavg()[0]!;
    writeFileSync(join(resultsDir, `${id}.txt`), res.out);
    const rec = {
      id,
      cycle,
      profile,
      order,
      exit: res.code,
      waited_ms: quiet.waited_ms,
      load1_before: +load1_before.toFixed(2),
      load1_after: +load1_after.toFixed(2),
      noisy: Math.max(load1_before, load1_after) > NOISY_LIMIT,
      wall_s: +((Date.now() - started) / 1000).toFixed(1),
      lines: res.out.split('\n').length,
      result_lines: (res.out.match(/^RESULT /gm) ?? []).length,
    };
    appendFileSync(index, JSON.stringify(rec) + '\n');
    console.log(
      JSON.stringify(rec),
      `elapsed_min=${((Date.now() - t0) / 60000).toFixed(1)}`,
    );
    if (
      run === 1 &&
      fromCycle === 1 &&
      (rec.exit !== 0 || rec.result_lines === 0)
    ) {
      console.log(
        'first container produced no numbers; stopping to inspect',
        res.out,
      );
      process.exit(1);
    }
    // S7: confirm the first container printed numbers before running the rest (parent inspects results/<id>.txt; the driver only guards).
  }
}
console.log('scratch left at', scratch);
