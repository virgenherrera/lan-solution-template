import {
  type ChildProcessWithoutNullStreams,
  spawn,
  spawnSync,
} from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  stat,
  writeFile,
} from 'node:fs/promises';
import {
  type AddressInfo,
  type Server,
  connect as netConnect,
  createServer,
} from 'node:net';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { pathToFileURL } from 'node:url';

type TlsMode = 'spki' | 'localhost' | 'all';

interface Remote {
  readonly hash: string;
  readonly marker: string;
}

interface Observed {
  url: string;
  status: number;
  fromSw: boolean;
}

interface Row {
  id: string;
  result: string;
  observed: string;
}

interface Gateway {
  readonly child: ChildProcessWithoutNullStreams;
  stdout: string;
  stderr: string;
}

interface PwResponse {
  url(): string;
  status(): number;
  fromServiceWorker(): boolean;
}

interface PwConsole {
  type(): string;
  text(): string;
}

interface PwPage {
  on(event: 'response', cb: (r: PwResponse) => void): void;
  on(event: 'console', cb: (m: PwConsole) => void): void;
  on(event: 'pageerror', cb: (e: unknown) => void): void;
  goto(url: string, options: { waitUntil: string }): Promise<unknown>;
  reload(options: { waitUntil: string }): Promise<unknown>;
  waitForSelector(
    selector: string,
    options: { timeout: number; state: string },
  ): Promise<unknown>;
  evaluate<T>(expression: string): Promise<T>;
}

interface PwContext {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}

interface PwBrowser {
  version(): string;
  newContext(): Promise<PwContext>;
  close(): Promise<void>;
}

interface PwModule {
  chromium: { launch(options: { args: string[] }): Promise<PwBrowser> };
}

const [scratch, playwrightEntry, sourceBinary, pkgDir, probeDir, tlsMode] =
  process.argv.slice(2) as [string, string, string, string, string, TlsMode];

const PLUGIN_ID = 'acme-remote';
const SCOPE_PATH = '/plugins/';
const V1: Remote = { hash: '5e1f0c9a', marker: 'p4-remote-marker-v1-4c1a' };
const V2: Remote = { hash: '9b2d7e41', marker: 'p4-remote-marker-v2-8e07' };
const rows: Row[] = [];

const log = (line: string): void => {
  process.stdout.write(`P4 ${line}\n`);
};
const sleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));
const remotePath = (r: Remote): string =>
  `/plugins/${PLUGIN_ID}/${r.hash}/widget.js`;
const indexUrl = (origin: string): string => `${origin}/plugins/p4/index.html`;
const lastFor = (sink: Observed[], path: string): Observed | undefined =>
  sink.filter((o) => o.url.endsWith(path)).at(-1);
const showObs = (o: Observed | undefined): string =>
  o === undefined ? 'none' : `status=${o.status} fromServiceWorker=${o.fromSw}`;
const hashesOf = (text: string): string[] => [
  ...new Set(text.match(/[0-9a-f]{40}/g) ?? []),
];
const sha256Of = async (file: string): Promise<string> =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex');

const REGISTRATION_EXPR = `(async () => { const r = await navigator.serviceWorker.getRegistration('${SCOPE_PATH}'); return JSON.stringify(r ? { scope: r.scope, active: r.active ? r.active.scriptURL : null, state: r.active ? r.active.state : null, installing: Boolean(r.installing), waiting: Boolean(r.waiting) } : null); })()`;
const CONTROLLER_EXPR = `JSON.stringify(navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : null)`;
const UPDATE_EXPR = `(async () => { const r = await navigator.serviceWorker.getRegistration('${SCOPE_PATH}'); await r.update(); return 'update requested'; })()`;
const STATE_EXPR = `(async () => { const r = await fetch('${SCOPE_PATH}ngsw/state'); return JSON.stringify({ status: r.status, text: await r.text() }); })()`;
const CACHES_EXPR = `(async () => { const out = []; for (const n of await caches.keys()) { const c = await caches.open(n); for (const k of await c.keys()) out.push(n + ' ' + k.url); } return JSON.stringify(out); })()`;

async function freePorts(count: number): Promise<number[]> {
  const probes = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<Server>((done, fail) => {
          const probe = createServer();
          probe.once('error', fail);
          probe.listen(0, '127.0.0.1', () => done(probe));
        }),
    ),
  );
  const ports = probes.map((p) => (p.address() as AddressInfo).port);
  await Promise.all(
    probes.map((p) => new Promise<void>((done) => p.close(() => done()))),
  );
  return ports;
}

function startGateway(binary: string, cwd: string): Gateway {
  const child = spawn('/usr/bin/env', ['-i', binary], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const gateway: Gateway = { child, stdout: '', stderr: '' };
  child.stdout
    .setEncoding('utf8')
    .on('data', (d: string) => (gateway.stdout += d));
  child.stderr
    .setEncoding('utf8')
    .on('data', (d: string) => (gateway.stderr += d));
  return gateway;
}

async function waitReady(port: number): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const ready = await fetch(`http://127.0.0.1:${port}/`, {
      redirect: 'manual',
    }).then(
      async (res) => {
        await res.body?.cancel();
        return res.status === 308;
      },
      () => false,
    );
    if (ready) return;
    await sleep(100);
  }
  throw new Error(`gateway never answered 308 on port ${port}`);
}

async function stopGateway(
  gateway: Gateway,
): Promise<{ code: number | null; signal: string | null; forced: boolean }> {
  const { child } = gateway;
  child.stdin.end();
  const exited = await Promise.race([
    new Promise<{ code: number | null; signal: string | null }>((done) =>
      child.once('exit', (code, signal) => done({ code, signal })),
    ),
    new Promise<'timeout'>((done) => setTimeout(() => done('timeout'), 15000)),
  ]);
  if (exited === 'timeout') {
    child.kill('SIGKILL');
    await new Promise((done) => child.once('exit', done));
    return { code: null, signal: 'SIGKILL', forced: true };
  }
  return { ...exited, forced: false };
}

function probeTcp(port: number): Promise<string> {
  return new Promise((done) => {
    const socket = netConnect({ host: '127.0.0.1', port }, () => {
      socket.end();
      done('connected');
    });
    socket.once('error', (e: NodeJS.ErrnoException) =>
      done(e.code ?? String(e)),
    );
  });
}

function tlsCheck(
  port: number,
  ca: string,
): Promise<{
  authorized: boolean;
  error: string | null;
  protocol: string | null;
}> {
  return new Promise((done, fail) => {
    const socket = tlsConnect(
      { host: '127.0.0.1', port, ca, rejectUnauthorized: false },
      () => {
        const result = {
          authorized: socket.authorized,
          error: socket.authorizationError
            ? String(socket.authorizationError)
            : null,
          protocol: socket.getProtocol(),
        };
        socket.end();
        done(result);
      },
    );
    socket.once('error', fail);
  });
}

function spkiPin(leafPem: string): string {
  const spki = new X509Certificate(leafPem).publicKey.export({
    type: 'spki',
    format: 'der',
  });
  return createHash('sha256').update(spki).digest('base64');
}

function generateCerts(
  binary: string,
  cwd: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = spawn('/usr/bin/env', ['-i', binary, '--generate-certs'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    child.on('exit', (code) => done({ code, stdout, stderr }));
  });
}

async function openPage(
  context: PwContext,
  sink: Observed[],
  errors: string[],
): Promise<PwPage> {
  const page = await context.newPage();
  page.on('response', (r) => {
    sink.push({
      url: r.url(),
      status: r.status(),
      fromSw: r.fromServiceWorker(),
    });
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      errors.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => {
    errors.push(`pageerror: ${String(e)}`);
  });
  return page;
}

async function waitDataset(page: PwPage): Promise<Record<string, string>> {
  await page.waitForSelector('body[data-marker], body[data-error]', {
    timeout: 30000,
    state: 'attached',
  });
  return JSON.parse(
    await page.evaluate<string>('JSON.stringify(document.body.dataset)'),
  ) as Record<string, string>;
}

async function waitRegistration(page: PwPage): Promise<string> {
  let last = 'null';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    last = await page.evaluate<string>(REGISTRATION_EXPR);
    if (last.includes('"active":"')) return last;
    await sleep(1000);
  }
  return last;
}

async function readState(
  page: PwPage,
): Promise<{ status: number; text: string }> {
  return JSON.parse(await page.evaluate<string>(STATE_EXPR)) as {
    status: number;
    text: string;
  };
}

async function writeRemote(base: string, r: Remote): Promise<void> {
  const dir = join(base, 'plugins', PLUGIN_ID, r.hash);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'widget.js'),
    `export const marker = '${r.marker}';\n`,
  );
}

async function writeLoader(base: string, r: Remote): Promise<void> {
  const source = await readFile(
    join(probeDir, 'app', 'p4', 'loader.js'),
    'utf8',
  );
  await writeFile(
    join(base, 'plugins', 'p4', 'loader.js'),
    source.replace(V1.hash, r.hash),
  );
}

async function generateManifest(
  base: string,
  configName: string,
): Promise<{ code: number | null; output: string }> {
  await copyFile(join(probeDir, configName), join(base, configName));
  const r = spawnSync(
    'node',
    [join(pkgDir, 'ngsw-config.js'), 'plugins', configName, SCOPE_PATH],
    { cwd: base, encoding: 'utf8' },
  );
  return { code: r.status, output: `${r.stdout}${r.stderr}`.trim() };
}

async function main(): Promise<number> {
  if (!['spki', 'localhost', 'all'].includes(tlsMode))
    throw new Error(`unknown tls mode ${tlsMode}`);
  const base = join(scratch, 'base');
  const binary = join(base, 'api-gateway');
  const cwd = join(scratch, 'cwd');
  await mkdir(join(base, 'config'), { recursive: true });
  await mkdir(join(base, 'plugins'), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await copyFile(sourceBinary, binary);
  await chmod(binary, 0o755);
  const sourceStat = await stat(sourceBinary);
  log(
    `binary source=${sourceBinary} size=${sourceStat.size} mtime=${sourceStat.mtime.toISOString()} sha256=${await sha256Of(binary)}`,
  );
  log(`service-worker pkg=${pkgDir}`);

  const [port, httpsPort] = (await freePorts(2)) as [number, number];
  await writeFile(
    join(base, 'config', 'config.json'),
    JSON.stringify(
      {
        net: { bind: '127.0.0.1', httpPort: port, httpsPort },
        tls: { extraNames: [] },
        db: { engine: 'sqlite', file: 'app.sqlite' },
        supervisor: {
          readyTimeoutMs: 30000,
          restartBackoffBaseMs: 50,
          restartWindowMs: 300000,
          maxRestarts: 5,
          stableResetMs: 60000,
          stopGraceMs: 5000,
          certCheckIntervalMs: 86400000,
        },
      },
      null,
      2,
    ),
  );
  const gen = await generateCerts(binary, cwd);
  log(
    `generate-certs exit=${gen.code} stdout=${gen.stdout.trim()} stderr=${gen.stderr.trim() || '(empty)'}`,
  );
  if (gen.code !== 0) return 1;
  const caPem = await readFile(join(base, 'certs', 'ca.crt'), 'utf8');
  const leafPem = await readFile(join(base, 'certs', 'leaf.crt'), 'utf8');
  const pin = spkiPin(leafPem);
  log(`leaf SPKI sha256(base64)=${pin}`);

  await cp(join(probeDir, 'app', 'p4'), join(base, 'plugins', 'p4'), {
    recursive: true,
  });
  await copyFile(
    join(pkgDir, 'ngsw-worker.js'),
    join(base, 'plugins', 'ngsw-worker.js'),
  );
  log(
    `ngsw-worker.js sha256=${await sha256Of(join(base, 'plugins', 'ngsw-worker.js'))}`,
  );
  await writeRemote(base, V1);
  await writeLoader(base, V1);
  const gen1 = await generateManifest(base, 'ngsw-config.json');
  log(`ngsw-config main exit=${gen1.code} output=${gen1.output || '(empty)'}`);
  if (gen1.code !== 0) return 1;

  const pwPkg = JSON.parse(
    await readFile(
      join(scratch, 'node_modules', 'playwright', 'package.json'),
      'utf8',
    ),
  ) as { version: string };
  log(`node ${process.version} playwright ${pwPkg.version}`);
  const pw = (await import(pathToFileURL(playwrightEntry).href)) as PwModule;
  const host = tlsMode === 'localhost' ? 'localhost' : '127.0.0.1';
  const origin = `https://${host}:${httpsPort}`;
  const launchArgs =
    tlsMode === 'spki'
      ? [`--ignore-certificate-errors-spki-list=${pin}`]
      : tlsMode === 'localhost'
        ? [
            '--allow-insecure-localhost',
            '--host-resolver-rules=MAP localhost 127.0.0.1',
          ]
        : ['--ignore-certificate-errors'];
  const browser = await pw.chromium.launch({ args: launchArgs });
  log(
    `chromium ${browser.version()} tlsMode=${tlsMode} args=${JSON.stringify(launchArgs)} origin=${origin}`,
  );

  let gateway: Gateway | null = null;
  const stop = async (): Promise<string> => {
    if (gateway === null) return 'not running';
    const s = await stopGateway(gateway);
    gateway = null;
    return `code=${s.code} signal=${s.signal} forced=${s.forced}`;
  };
  const start = async (): Promise<void> => {
    gateway = startGateway(binary, cwd);
    await waitReady(port);
    log(`gateway pid=${gateway.child.pid} ready`);
  };

  try {
    await start();
    const tls = await tlsCheck(httpsPort, caPem);
    log(
      `node tls to 127.0.0.1:${httpsPort} verified against generated CA: ${JSON.stringify(tls)}`,
    );

    const ctxA = await browser.newContext();
    const sinkA1: Observed[] = [];
    const errA1: string[] = [];
    const pageA = await openPage(ctxA, sinkA1, errA1);
    await pageA.goto(indexUrl(origin), { waitUntil: 'load' });
    const first = await waitDataset(pageA);
    const registration = await waitRegistration(pageA);
    const registered = registration.includes('"active":"');
    log(`registration=${registration}`);
    await pageA.reload({ waitUntil: 'load' });
    const second = await waitDataset(pageA);
    const controller = await pageA.evaluate<string>(CONTROLLER_EXPR);
    const state1 = await readState(pageA);
    const caches1 = await pageA.evaluate<string>(CACHES_EXPR);
    const remote1 = lastFor(sinkA1, remotePath(V1));
    const pass1 =
      registered &&
      second.marker === V1.marker &&
      controller !== 'null' &&
      state1.status === 200;
    rows.push({
      id: 'S1',
      result: pass1 ? 'PASS' : 'FAIL',
      observed: `registration=${registration}; first dataset=${JSON.stringify(first)}; after reload dataset=${JSON.stringify(second)}; controller=${controller}; /plugins/ngsw/state status=${state1.status} hashes=${hashesOf(state1.text).join(',') || 'none'}; remote ${showObs(remote1)}; cache entries=${caches1}; page errors=${errA1.join(' | ') || 'none'}; state text=${JSON.stringify(state1.text)}`,
    });
    if (!registered) {
      rows.push({
        id: 'S2',
        result: 'NOT RUN',
        observed: 'no active service worker registration',
      });
      rows.push({
        id: 'S3',
        result: 'NOT RUN',
        observed: 'no active service worker registration',
      });
      rows.push({
        id: 'S4',
        result: 'NOT RUN',
        observed: 'no active service worker registration',
      });
      rows.push({
        id: 'S5',
        result: 'NOT RUN',
        observed: 'no active service worker registration',
      });
      return 2;
    }

    const stop2 = await stop();
    const tcp2 = await probeTcp(httpsPort);
    const sinkA2: Observed[] = [];
    const errA2: string[] = [];
    const pageA2 = await openPage(ctxA, sinkA2, errA2);
    await pageA2.goto(indexUrl(origin), { waitUntil: 'load' });
    const d2 = await waitDataset(pageA2);
    const remote2 = lastFor(sinkA2, remotePath(V1));
    const pass2 =
      d2.marker === V1.marker &&
      remote2 !== undefined &&
      remote2.fromSw &&
      remote2.status === 200 &&
      tcp2 !== 'connected';
    rows.push({
      id: 'S2',
      result: pass2 ? 'PASS' : 'FAIL',
      observed: `gateway stop ${stop2}; tcp to ${httpsPort}=${tcp2}; dataset=${JSON.stringify(d2)}; remote ${showObs(remote2)}; page errors=${errA2.join(' | ') || 'none'}`,
    });

    await writeRemote(base, V2);
    await writeLoader(base, V2);
    const gen3 = await generateManifest(base, 'ngsw-config.json');
    log(
      `ngsw-config main (v2) exit=${gen3.code} output=${gen3.output || '(empty)'}`,
    );
    await start();
    const stateBefore = await readState(pageA2);
    const hashesBefore = hashesOf(stateBefore.text);
    const sinkA3: Observed[] = [];
    const errA3: string[] = [];
    const pageA3 = await openPage(ctxA, sinkA3, errA3);
    await pageA3.goto(indexUrl(origin), { waitUntil: 'load' });
    const d3a = await waitDataset(pageA3);
    const update = await pageA3.evaluate<string>(UPDATE_EXPR);
    let stateAfter = stateBefore;
    let newHash: string | undefined;
    for (let attempt = 0; attempt < 60 && newHash === undefined; attempt += 1) {
      await sleep(1000);
      stateAfter = await readState(pageA3);
      newHash = hashesOf(stateAfter.text).find(
        (h) => !hashesBefore.includes(h),
      );
    }
    let d3 = d3a;
    let reloads = 0;
    while (d3.marker !== V2.marker && reloads < 3) {
      reloads += 1;
      await pageA3.goto(indexUrl(origin), { waitUntil: 'load' });
      d3 = await waitDataset(pageA3);
    }
    const state3 = await readState(pageA3);
    const remote3 = lastFor(sinkA3, remotePath(V2));
    const caches3 = await pageA3.evaluate<string>(CACHES_EXPR);
    const pass3 =
      d3.marker === V2.marker &&
      newHash !== undefined &&
      hashesOf(state3.text).includes(newHash) &&
      state3.status === 200;
    rows.push({
      id: 'S3',
      result: pass3 ? 'PASS' : 'FAIL',
      observed: `before update hashes=${hashesBefore.join(',')}; first dataset after restart=${JSON.stringify(d3a)}; update=${update}; new hash=${newHash ?? 'none'}; reloads=${reloads}; dataset=${JSON.stringify(d3)}; remote v2 ${showObs(remote3)}; state status=${state3.status} hashes=${hashesOf(state3.text).join(',')}; cache entries=${caches3}; state text=${JSON.stringify(state3.text)}; page errors=${errA3.join(' | ') || 'none'}; latest state text before=${JSON.stringify(stateBefore.text)}; latest state text after poll=${JSON.stringify(stateAfter.text)}`,
    });

    const gen4 = await generateManifest(base, 'ngsw-config.nogroup.json');
    log(
      `ngsw-config nogroup exit=${gen4.code} output=${gen4.output || '(empty)'}`,
    );
    const ctxB = await browser.newContext();
    const sinkB5: Observed[] = [];
    const errB5: string[] = [];
    const pageB5 = await openPage(ctxB, sinkB5, errB5);
    await pageB5.goto(indexUrl(origin), { waitUntil: 'load' });
    await waitDataset(pageB5);
    const regB = await waitRegistration(pageB5);
    await pageB5.reload({ waitUntil: 'load' });
    const d5 = await waitDataset(pageB5);
    const controllerB = await pageB5.evaluate<string>(CONTROLLER_EXPR);
    const fetch5 = await pageB5.evaluate<string>(
      `(async () => { const r = await fetch('${remotePath(V2)}'); return String(r.status); })()`,
    );
    const remote5 = lastFor(sinkB5, remotePath(V2));
    const caches5 = await pageB5.evaluate<string>(CACHES_EXPR);
    const stop5 = await stop();
    rows.push({
      id: 'S5',
      result: 'INFO',
      observed: `unmatched URL online: registration=${regB}; controller=${controllerB}; dataset=${JSON.stringify(d5)}; page fetch status=${fetch5}; remote ${showObs(remote5)}; cache entries=${caches5}; gateway stop ${stop5}; page errors=${errB5.join(' | ') || 'none'}`,
    });

    const tcp4 = await probeTcp(httpsPort);
    const sinkB4: Observed[] = [];
    const errB4: string[] = [];
    const pageB4 = await openPage(ctxB, sinkB4, errB4);
    await pageB4.goto(indexUrl(origin), { waitUntil: 'load' });
    const d4 = await waitDataset(pageB4);
    const remote4 = lastFor(sinkB4, remotePath(V2));
    const pass4 =
      d4.error !== undefined && d4.marker === undefined && tcp4 !== 'connected';
    rows.push({
      id: 'S4',
      result: pass4 ? 'PASS' : 'FAIL',
      observed: `offline; tcp to ${httpsPort}=${tcp4}; dataset=${JSON.stringify(d4)}; remote ${showObs(remote4)}; page errors=${errB4.join(' | ') || 'none'}`,
    });

    const pass = pass1 && pass2 && pass3 && pass4;
    log(`VERDICT ${pass ? 'PASS' : 'FAIL'}`);
    return pass ? 0 : 1;
  } finally {
    for (const row of rows)
      log(`ROW ${row.id} result=${row.result} observed=${row.observed}`);
    const finalStop = await stop();
    log(`gateway final stop ${finalStop}`);
    await browser.close();
  }
}

process.exitCode = await main();
