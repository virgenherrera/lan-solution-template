import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dir;
const port = 20000 + Math.floor(Math.random() * 15000);
const ttlMs = 3000;
const lan = spawnSync('ipconfig', ['getifaddr', 'en0'])
  .stdout.toString()
  .trim();
if (lan === '') throw new Error('no LAN IP on en0');
const work = mkdtempSync(join(tmpdir(), 'q1-'));
const reportFile = join(work, 'reports.jsonl');
writeFileSync(reportFile, '');

const rows: { row: string; want: string; got: string; ok: boolean }[] = [];
const check = (row: string, want: string, got: string): void => {
  rows.push({ row, want, got, ok: want === got });
  process.stdout.write(
    `Q1 ${row} want=${want} got=${got} ${want === got ? 'PASS' : 'FAIL'}\n`,
  );
};
const sleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

const server = spawn(
  'bun',
  [join(here, 'server.ts'), String(port), reportFile, String(ttlMs)],
  {
    stdio: 'inherit',
  },
);
const stop = (): void => {
  server.kill();
  rmSync(work, { recursive: true, force: true });
};

async function up(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/api/whoami`);
      return;
    } catch {
      await sleep(100);
    }
  }
  throw new Error('server did not start');
}

const loop = `http://127.0.0.1:${port}`;
const net = `http://${lan}:${port}`;
const post = async (url: string, body?: unknown): Promise<Response> =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const newCode = async (): Promise<string> =>
  ((await (await post(`${loop}/admin/pair-code`)).json()) as { code: string })
    .code;
const reports = (): { remote: string; body: { state: string } }[] =>
  readFileSync(reportFile, 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l));
async function waitState(
  state: string,
  from: number,
): Promise<{ remote: string } | null> {
  for (let i = 0; i < 60; i++) {
    const hit = reports()
      .slice(from)
      .find((r) => r.body.state === state);
    if (hit !== undefined) return hit;
    await sleep(500);
  }
  return null;
}

try {
  await up();
  check(
    'Q1.1 admin creates a code from loopback',
    '201',
    String((await post(`${loop}/admin/pair-code`)).status),
  );
  check(
    'Q1.2 admin route refused from the LAN address',
    '403',
    String((await post(`${net}/admin/pair-code`)).status),
  );
  check(
    'Q2.1 whoami without token',
    '401',
    String((await fetch(`${net}/api/whoami`)).status),
  );
  check(
    'Q2.2 whoami with a made-up token',
    '401',
    String(
      (
        await fetch(`${net}/api/whoami`, {
          headers: { authorization: 'Bearer nope' },
        })
      ).status,
    ),
  );

  const first = await newCode();
  const redeem = await post(`${net}/pair/redeem`, {
    code: first,
    name: 'probe',
  });
  check('Q3.1 a fresh code is redeemed', '201', String(redeem.status));
  const token = ((await redeem.json()) as { token: string }).token;
  check(
    'Q3.2 the token authorizes',
    '200',
    String(
      (
        await fetch(`${net}/api/whoami`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ),
  );
  check(
    'Q3.3 the same code twice',
    '410',
    String((await post(`${net}/pair/redeem`, { code: first })).status),
  );
  check(
    'Q3.4 unknown code',
    '404',
    String((await post(`${net}/pair/redeem`, { code: 'x' })).status),
  );

  const stale = await newCode();
  await sleep(ttlMs + 500);
  check(
    'Q4.1 expired code',
    '410',
    String((await post(`${net}/pair/redeem`, { code: stale })).status),
  );

  const phoneCode = await newCode();
  const from = reports().length;
  const open = spawnSync('adb', [
    'shell',
    'am',
    'start',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    `${net}/?c=${phoneCode}`,
    'com.android.chrome',
  ]);
  check(
    'Q5.0 adb opened the pairing URL on the phone',
    '0',
    String(open.status),
  );
  const paired = await waitState('paired', from);
  check('Q5.1 phone redeemed the code', 'yes', paired === null ? 'no' : 'yes');
  check(
    'Q5.2 phone address differs from the Mac',
    'yes',
    paired !== null &&
      !paired.remote.endsWith(lan) &&
      !paired.remote.includes('127.0.0.1')
      ? 'yes'
      : 'no',
  );
  const authorized = await waitState('authorized', from);
  check(
    'Q5.3 phone sends its token and is authorized',
    'yes',
    authorized === null ? 'no' : 'yes',
  );

  const list = (await (await fetch(`${loop}/admin/devices`)).json()) as {
    id: string;
    name: string;
  }[];
  const device = list.find((d) => d.name.includes('Android'));
  check(
    'Q6.1 admin lists the phone as a device',
    'yes',
    device === undefined ? 'no' : 'yes',
  );
  const mark = reports().length;
  const revoke = await post(`${loop}/admin/revoke?id=${device?.id ?? ''}`);
  check('Q6.2 admin revokes it', '200', String(revoke.status));
  const denied = await waitState('unauthorized-401', mark);
  check(
    'Q6.3 phone is refused after revocation',
    'yes',
    denied === null ? 'no' : 'yes',
  );
  check(
    'Q6.4 the Mac token is untouched',
    '200',
    String(
      (
        await fetch(`${net}/api/whoami`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ),
  );
} finally {
  stop();
}

const failed = rows.filter((r) => !r.ok).length;
process.stdout.write(
  `Q1 RESULT ${failed === 0 ? 'PASS' : 'FAIL'} rows=${rows.length} fail=${failed}\n`,
);
process.exit(failed === 0 ? 0 : 1);
