import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { type AddressInfo, type Server, createServer } from 'node:net';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { pathToFileURL } from 'node:url';

const [scratch, playwrightEntry, sourceBinary] = process.argv.slice(2) as [
  string,
  string,
  string,
];
const MARKER = 'p1-remote-marker-7d3a';
const PLUGIN_ID = 'acme-remote';
const PLUGIN_HASH = '5e1f0c9a';

interface PwPage {
  on(event: string, cb: (arg: unknown) => void): void;
  goto(
    url: string,
    options: { waitUntil: string },
  ): Promise<{ status(): number } | null>;
  waitForSelector(
    selector: string,
    options: { timeout: number; state: string },
  ): Promise<unknown>;
  evaluate<T>(expression: string): Promise<T>;
}
interface PwBrowser {
  version(): string;
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}
interface PwModule {
  chromium: { launch(options: { args: string[] }): Promise<PwBrowser> };
}

const log = (line: string) => process.stdout.write(`P1 ${line}\n`);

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

interface Gateway {
  readonly child: ChildProcessWithoutNullStreams;
  stdout: string;
  stderr: string;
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
    await new Promise((done) => setTimeout(done, 100));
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

function tlsCheck(
  port: number,
  ca: string,
): Promise<{
  authorized: boolean;
  error: string | null;
  protocol: string | null;
}> {
  return new Promise((done, fail) => {
    const socket = connect(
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

async function browserCheck(
  pw: PwModule,
  pin: string,
  url: string,
): Promise<{
  version: string;
  httpStatus: number | null;
  dataset: string;
  pageErrors: string[];
}> {
  const browser = await pw.chromium.launch({
    args: [`--ignore-certificate-errors-spki-list=${pin}`],
  });
  try {
    const page = await browser.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    const response = await page.goto(url, { waitUntil: 'load' });
    await page.waitForSelector('body[data-marker], body[data-error]', {
      timeout: 20000,
      state: 'attached',
    });
    const dataset = await page.evaluate<string>(
      'JSON.stringify(document.body.dataset)',
    );
    return {
      version: browser.version(),
      httpStatus: response?.status() ?? null,
      dataset,
      pageErrors,
    };
  } finally {
    await browser.close();
  }
}

async function treeHashes(dir: string): Promise<string> {
  const names = (await readdir(dir, { recursive: true })).sort();
  const lines: string[] = [];
  for (const name of names) {
    const full = join(dir, name);
    if ((await stat(full)).isFile()) {
      lines.push(
        `${createHash('sha256')
          .update(await readFile(full))
          .digest('hex')}  ${name}`,
      );
    }
  }
  return lines.join('\n');
}

async function main(): Promise<number> {
  const base = join(scratch, 'base');
  const binary = join(base, 'api-gateway');
  const cwd = join(scratch, 'cwd');
  await mkdir(join(base, 'config'), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await copyFile(sourceBinary, binary);
  await chmod(binary, 0o755);
  const sourceStat = await stat(sourceBinary);
  log(`binary source=${sourceBinary} mtime=${sourceStat.mtime.toISOString()}`);
  log(
    `binary sha256 ${createHash('sha256')
      .update(await readFile(binary))
      .digest('hex')}`,
  );

  const [port, httpsPort] = (await freePorts(2)) as [number, number];
  const config = {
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
  };
  await writeFile(
    join(base, 'config', 'config.json'),
    JSON.stringify(config, null, 2),
  );
  log(`config ports http=${port} https=${httpsPort}`);

  const gen = await new Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
  }>((done) => {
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
  log(
    `generate-certs exit=${gen.code} stdout=${gen.stdout.trim()} stderr=${gen.stderr.trim() || '(empty)'}`,
  );
  if (gen.code !== 0) return 1;

  const caPem = await readFile(join(base, 'certs', 'ca.crt'), 'utf8');
  const leafPem = await readFile(join(base, 'certs', 'leaf.crt'), 'utf8');
  const pin = spkiPin(leafPem);
  log(`leaf SPKI sha256(base64)=${pin}`);

  const pluginDir = join(base, 'plugins', PLUGIN_ID, PLUGIN_HASH);
  await mkdir(pluginDir, { recursive: true });
  await writeFile(
    join(pluginDir, 'remoteEntry.json'),
    JSON.stringify({
      name: 'acme_remote',
      exposes: { './widget': './widget.js' },
      shared: {},
    }),
  );
  await writeFile(
    join(pluginDir, 'widget.js'),
    `export const marker = '${MARKER}';\n`,
  );
  await writeFile(
    join(pluginDir, 'probe.html'),
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>p1 probe</title></head><body>',
      '<script type="module">',
      'try {',
      "  const entry = await (await fetch('./remoteEntry.json')).json();",
      "  const mod = await import(new URL(entry.exposes['./widget'], location.href).href);",
      '  document.body.dataset.marker = mod.marker;',
      '  document.body.textContent = mod.marker;',
      '} catch (e) {',
      '  document.body.dataset.error = String(e);',
      '}',
      '</script></body></html>',
    ].join('\n'),
  );
  log(
    `plugin dir written at ${new Date().toISOString()} (after binary mtime ${sourceStat.mtime.toISOString()}): ${pluginDir}`,
  );
  const before = await treeHashes(join(base, 'plugins'));
  log(`plugins tree before run:\n${before}`);

  const pwPkg = JSON.parse(
    await readFile(
      join(scratch, 'node_modules', 'playwright', 'package.json'),
      'utf8',
    ),
  ) as { version: string };
  log(`node ${process.version} playwright ${pwPkg.version}`);
  const pw = (await import(pathToFileURL(playwrightEntry).href)) as PwModule;
  const pageUrl = `https://127.0.0.1:${httpsPort}/plugins/${PLUGIN_ID}/${PLUGIN_HASH}/probe.html`;

  let allPassed = true;
  for (const run of ['first start', 'after restart']) {
    const gateway = startGateway(binary, cwd);
    try {
      await waitReady(port);
      log(`[${run}] gateway pid=${gateway.child.pid} ready`);
      const tls = await tlsCheck(httpsPort, caPem);
      log(
        `[${run}] node tls to 127.0.0.1:${httpsPort} verified against generated CA: ${JSON.stringify(tls)}`,
      );
      const result = await browserCheck(pw, pin, pageUrl);
      log(
        `[${run}] chromium ${result.version} GET ${pageUrl} status=${result.httpStatus}`,
      );
      log(`[${run}] page dataset ${result.dataset}`);
      if (result.pageErrors.length > 0)
        log(`[${run}] page errors ${JSON.stringify(result.pageErrors)}`);
      const printed = (JSON.parse(result.dataset) as { marker?: string })
        .marker;
      const ok = printed === MARKER && tls.authorized;
      log(
        `[${run}] MARKER printed=${printed ?? 'none'} expected=${MARKER} result=${ok ? 'PASS' : 'FAIL'}`,
      );
      allPassed &&= ok;
    } finally {
      const stop = await stopGateway(gateway);
      log(
        `[${run}] stop: code=${stop.code} signal=${stop.signal} forced=${stop.forced}`,
      );
      if (gateway.stderr.trim() !== '')
        log(`[${run}] gateway stderr: ${gateway.stderr.trim()}`);
      if (gateway.stdout.trim() !== '')
        log(
          `[${run}] gateway stdout: ${gateway.stdout.trim().split('\n').join(' | ')}`,
        );
    }
  }
  const after = await treeHashes(join(base, 'plugins'));
  const unchanged = before === after;
  log(`plugins tree unchanged across restart: ${unchanged}`);
  allPassed &&= unchanged;
  log(`P1 VERDICT ${allPassed ? 'PASS' : 'FAIL'}`);
  return allPassed ? 0 : 1;
}

process.exitCode = await main();
