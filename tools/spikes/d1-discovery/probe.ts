// Starts two advertisers, browses from this process, measures discovery and goodbye.
import { Bonjour } from 'bonjour-service';
import { type Subprocess } from 'bun';

type Row = { id: string; want: string; got: string; ok: boolean };
const rows: Row[] = [];
const check = (id: string, want: unknown, got: unknown): void => {
  rows.push({
    id,
    want: String(want),
    got: String(got),
    ok: String(want) === String(got),
  });
  console.log(
    `D1 ${id} want=${want} got=${got} ${String(want) === String(got) ? 'PASS' : 'FAIL'}`,
  );
};
const here = new URL('./advertise.ts', import.meta.url).pathname;
const spawn = (name: string, port: number): Subprocess =>
  Bun.spawn(['bun', here, name, String(port)], {
    stdout: 'ignore',
    stderr: 'inherit',
  });

const found = new Map<
  string,
  { host: string; port: number; txt: Record<string, string>; at: number }
>();
const lost: string[] = [];
const bonjour = new Bonjour();
const t0 = Date.now();
const browser = bonjour.find({ type: 'lanst', protocol: 'tcp' });
browser.on('up', (s) => {
  found.set(s.name, {
    host: s.host,
    port: s.port,
    txt: s.txt as Record<string, string>,
    at: Date.now() - t0,
  });
});
browser.on('down', (s) => lost.push(s.name));

const waitFor = async (cond: () => boolean, ms: number): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await Bun.sleep(100);
  }
  return cond();
};

const a = spawn('store-alpha', 4101);
const b = spawn('store-beta', 4102);
const both = await waitFor(
  () => found.has('store-alpha') && found.has('store-beta'),
  10000,
);
check('D1.1 both servers are listed', 'yes', both ? 'yes' : 'no');
const al = found.get('store-alpha');
check('D1.2 port is carried', 4101, al?.port);
check(
  'D1.3 TXT metadata is carried',
  '1:store-alpha',
  `${al?.txt.v}:${al?.txt.id}`,
);
console.log(
  `D1 info first-seen ms alpha=${al?.at} beta=${found.get('store-beta')?.at} host=${al?.host}`,
);

a.kill('SIGTERM');
const gone = await waitFor(() => lost.includes('store-alpha'), 10000);
check('D1.4 graceful stop removes the entry', 'yes', gone ? 'yes' : 'no');
check(
  'D1.5 the other server stays listed',
  'no',
  lost.includes('store-beta') ? 'yes' : 'no',
);

const killedAt = Date.now();
b.kill('SIGKILL');
const goneHard = await waitFor(() => lost.includes('store-beta'), 15000);
console.log(
  `D1 info SIGKILL removal observed=${goneHard} after ms=${Date.now() - killedAt}`,
);

browser.stop();
bonjour.destroy();
const fail = rows.filter((r) => !r.ok).length;
console.log(
  `D1 RESULT ${fail === 0 ? 'PASS' : 'FAIL'} rows=${rows.length} fail=${fail}`,
);
process.exit(fail === 0 ? 0 : 1);
