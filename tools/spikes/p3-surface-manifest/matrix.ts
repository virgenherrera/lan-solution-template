import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SURFACES, type Role, type Surface } from './model.js';

interface Row {
  readonly id: string;
  readonly check: string;
  readonly expected: string;
  readonly observed: string;
  readonly pass: boolean;
}

interface Reply {
  readonly status: number;
  readonly text: string;
  readonly headers: Headers;
}

const ALL = 'ui-all-surfaces';
const MOBILE = 'ui-mobile-only';
const DESKTOP_APPS = 'ui-desktop-apps-only';
const ADMIN_PANEL = 'admin-server-panel';
const SERVER = 'server-backend-probe';
const GATED = 'flag-gated-panel';
const FLAG = 'flag-demo-gate';
const SERVER_MARKER = 'P3_FIXTURE_SERVER_ONLY_MODULE';
const ADMIN_MARKER = 'P3_FIXTURE_ADMIN_ONLY_PANEL';
const GATED_MARKER = 'P3_FIXTURE_FLAG_GATED';

const EXPECTED: Record<Surface, readonly string[]> = {
  'server-desktop': [ALL, DESKTOP_APPS, SERVER],
  'client-desktop': [ALL, DESKTOP_APPS],
  'pwa-desktop': [ALL],
  'web-desktop': [ALL],
  'pwa-mobile': [ALL, MOBILE],
  'web-mobile': [ALL, MOBILE],
};

const rows: Row[] = [];
let deviceCounter = 0;

function record(
  id: string,
  check: string,
  expected: string,
  observed: string,
  pass: boolean,
): void {
  rows.push({ id, check, expected, observed, pass });
}

function listOf(ids: readonly string[]): string {
  const sorted = [...ids].sort();
  return sorted.length === 0 ? '(none)' : sorted.join(', ');
}

function remotesOf(reply: Reply): Record<string, string> | null {
  if (reply.status !== 200) return null;
  return JSON.parse(reply.text) as Record<string, string>;
}

function checkManifest(
  id: string,
  check: string,
  expectedIds: readonly string[],
  reply: Reply,
): void {
  const map = remotesOf(reply);
  const observedIds = map === null ? [] : Object.keys(map).sort();
  const sameIds = listOf(observedIds) === listOf(expectedIds);
  const urlsOk =
    map !== null &&
    observedIds.every(
      (key) => map[key] === `./plugins/${key}/1.0.0/remoteEntry.js`,
    );
  const observed = map === null ? `HTTP ${reply.status}` : listOf(observedIds);
  record(id, check, listOf(expectedIds), observed, sameIds && urlsOk);
}

function checkStatus(
  id: string,
  check: string,
  expected: number,
  reply: Reply,
  extra = true,
): void {
  record(
    id,
    check,
    String(expected),
    String(reply.status),
    reply.status === expected && extra,
  );
}

function b64Json(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function readPort(stream: ReadableStream<Uint8Array>): Promise<number> {
  return (async () => {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let text = '';
    while (!/P3 LISTEN (\d+)/.test(text)) {
      const chunk = await reader.read();
      if (chunk.done)
        throw new Error(`server exited before listening: ${text}`);
      text += decoder.decode(chunk.value, { stream: true });
    }
    reader.releaseLock();
    return Number(/P3 LISTEN (\d+)/.exec(text)?.[1]);
  })();
}

function rawGet(port: number, target: string, token: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = createConnection({ host: '127.0.0.1', port }, () => {
      socket.write(
        `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`,
      );
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(raw)?.[1]);
      const bodyStart = raw.indexOf('\r\n\r\n');
      resolve({
        status,
        text: bodyStart < 0 ? '' : raw.slice(bodyStart + 4),
        headers: new Headers(),
      });
    });
  });
}

async function main(): Promise<void> {
  const scratch = await mkdtemp(join(tmpdir(), 'p3-matrix-'));
  const flagsPath = join(scratch, 'flags.json');
  const adminSecret = randomBytes(24).toString('hex');
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'server.ts')],
    {
      env: {
        P3_PORT: '0',
        P3_ADMIN_SECRET: adminSecret,
        P3_SERVER_KEY: randomBytes(32).toString('hex'),
        P3_FLAGS_FILE: flagsPath,
      },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );
  try {
    await writeFile(flagsPath, `${JSON.stringify({ [FLAG]: false })}\n`);
    const port = await readPort(child.stdout);
    const base = `http://127.0.0.1:${port}`;

    const call = async (
      path: string,
      init: {
        method?: string;
        token?: string;
        headers?: Record<string, string>;
        body?: unknown;
      } = {},
    ): Promise<Reply> => {
      const headers: Record<string, string> = { ...(init.headers ?? {}) };
      if (init.token !== undefined)
        headers.authorization = `Bearer ${init.token}`;
      if (init.body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(base + path, {
        method: init.method ?? 'GET',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        redirect: 'manual',
      });
      return {
        status: response.status,
        text: await response.text(),
        headers: response.headers,
      };
    };

    const pair = async (
      surface: Surface,
      role: Role,
      ttlSeconds?: number,
    ): Promise<string> => {
      deviceCounter += 1;
      const deviceId = `dev-${deviceCounter}`;
      const body = {
        deviceId,
        surface,
        role,
        ...(ttlSeconds === undefined ? {} : { ttlSeconds }),
      };
      const reply = await call('/pair', {
        method: 'POST',
        headers: { 'x-admin-secret': adminSecret },
        body,
      });
      if (reply.status !== 201)
        throw new Error(
          `pair ${deviceId} failed: ${reply.status} ${reply.text}`,
        );
      return (JSON.parse(reply.text) as { token: string }).token;
    };

    const manifestFor = (
      token: string,
      path = '/manifest',
      headers: Record<string, string> = {},
    ): Promise<Reply> => call(path, { token, headers });

    const tokens = new Map<string, string>();
    for (const surface of SURFACES) {
      tokens.set(surface, await pair(surface, 'operator'));
    }
    const tokenOf = (surface: Surface): string => {
      const token = tokens.get(surface);
      if (token === undefined) throw new Error(`no token for ${surface}`);
      return token;
    };
    const adminToken = await pair('web-desktop', 'admin');
    const serverAdminToken = await pair('server-desktop', 'admin');
    const serverViewerToken = await pair('server-desktop', 'viewer');

    for (const surface of SURFACES) {
      checkManifest(
        `1.${surface}`,
        `${surface} operator manifest`,
        EXPECTED[surface],
        await manifestFor(tokenOf(surface)),
      );
    }
    checkManifest(
      '1.x1',
      'server-desktop admin adds admin-only panel',
      [...EXPECTED['server-desktop'], ADMIN_PANEL],
      await manifestFor(serverAdminToken),
    );
    checkManifest(
      '1.x2',
      'server-desktop viewer does not get admin panel',
      EXPECTED['server-desktop'],
      await manifestFor(serverViewerToken),
    );
    checkManifest(
      '1.x3',
      'web-desktop admin still excludes disabled flag and mobile-only',
      EXPECTED['web-desktop'],
      await manifestFor(adminToken),
    );

    const mobileToken = tokenOf('pwa-mobile');
    checkManifest(
      '2a',
      'pwa-mobile token with ?surface=server-desktop keeps pwa-mobile list',
      EXPECTED['pwa-mobile'],
      await manifestFor(mobileToken, '/manifest?surface=server-desktop'),
    );
    checkManifest(
      '2b',
      'pwa-mobile token with x-surface: server-desktop keeps pwa-mobile list',
      EXPECTED['pwa-mobile'],
      await manifestFor(mobileToken, '/manifest', {
        'x-surface': 'server-desktop',
      }),
    );
    const hinted = await manifestFor(
      mobileToken,
      '/manifest?surface=server-desktop',
    );
    checkStatus(
      '2c',
      'effective surface header is the grant surface',
      200,
      hinted,
      hinted.headers.get('x-p3-effective-surface') === 'pwa-mobile',
    );

    const valid = tokenOf('pwa-mobile');
    const [validBody = '', validSignature = ''] = valid.split('.');
    const flipped = `${validSignature.slice(0, -1)}${validSignature.endsWith('A') ? 'B' : 'A'}`;
    checkStatus(
      '3a',
      'tampered signature gets 401',
      401,
      await manifestFor(`${validBody}.${flipped}`),
    );
    const forgedBody = b64Json({
      deviceId: 'dev-forged',
      surface: 'server-desktop',
      role: 'admin',
      exp: Date.now() + 3_600_000,
    });
    checkStatus(
      '3b',
      'payload re-encoded to admin/server-desktop with old signature gets 401',
      401,
      await manifestFor(`${forgedBody}.${validSignature}`),
    );
    const expiring = await pair('pwa-mobile', 'viewer', 1);
    checkStatus(
      '3c',
      'expiring token is accepted before expiry',
      200,
      await manifestFor(expiring),
    );
    await Bun.sleep(1100);
    checkStatus(
      '3d',
      'expired token gets 401',
      401,
      await manifestFor(expiring),
    );

    checkStatus(
      '4a',
      'no token on /manifest gets 401',
      401,
      await call('/manifest'),
    );
    checkStatus(
      '4b',
      'no token on /plugins gets 401',
      401,
      await call(`/plugins/${ALL}/1.0.0/remoteEntry.js`),
    );
    checkStatus(
      '4c',
      'garbage bearer on /manifest gets 401',
      401,
      await call('/manifest', { headers: { authorization: 'Bearer nope' } }),
    );
    checkStatus(
      '4d',
      'no token on server module gets 401',
      401,
      await call(`/plugins/${SERVER}/1.0.0/remoteEntry.js`),
    );

    const serverModule = `/plugins/${SERVER}/1.0.0/remoteEntry.js`;
    const adminModule = `/plugins/${ADMIN_PANEL}/1.0.0/remoteEntry.js`;
    const desktopModule = `/plugins/${DESKTOP_APPS}/1.0.0/remoteEntry.js`;
    const serverOkReply = await call(serverModule, {
      token: tokenOf('server-desktop'),
    });
    checkStatus(
      '5a',
      'server-kind module on server-desktop operator token gets 200 (control)',
      200,
      serverOkReply,
      serverOkReply.text.includes(SERVER_MARKER),
    );
    const mobileServer = await call(serverModule, { token: mobileToken });
    checkStatus(
      '5b',
      'server-kind module on pwa-mobile token gets 403',
      403,
      mobileServer,
      !mobileServer.text.includes(SERVER_MARKER),
    );
    const pwaServer = await call(serverModule, {
      token: tokenOf('pwa-desktop'),
    });
    checkStatus(
      '5c',
      'server-kind module on pwa-desktop token gets 403',
      403,
      pwaServer,
      !pwaServer.text.includes(SERVER_MARKER),
    );
    const clientServer = await call(serverModule, {
      token: tokenOf('client-desktop'),
    });
    checkStatus(
      '5d',
      'server-kind module on client-desktop token gets 403',
      403,
      clientServer,
      !clientServer.text.includes(SERVER_MARKER),
    );
    const adminOk = await call(adminModule, { token: serverAdminToken });
    checkStatus(
      '5e',
      'admin-only panel on server-desktop admin token gets 200 (control)',
      200,
      adminOk,
      adminOk.text.includes(ADMIN_MARKER),
    );
    const lowerRole = await call(adminModule, { token: serverViewerToken });
    checkStatus(
      '5f',
      'admin-only panel on server-desktop operator token gets 403',
      403,
      lowerRole,
      !lowerRole.text.includes(ADMIN_MARKER),
    );
    const wrongSurface = await call(adminModule, { token: adminToken });
    checkStatus(
      '5g',
      'admin-only panel on web-desktop admin token gets 403',
      403,
      wrongSurface,
      !wrongSurface.text.includes(ADMIN_MARKER),
    );
    const desktopOnMobile = await call(desktopModule, { token: mobileToken });
    checkStatus(
      '5h',
      'desktop-apps-only module on pwa-mobile token gets 403',
      403,
      desktopOnMobile,
      !desktopOnMobile.text.includes('P3_FIXTURE_UI_DESKTOP_APPS'),
    );
    checkStatus(
      '5i',
      'file not listed in exposes gets 404',
      404,
      await call(`/plugins/${ALL}/1.0.0/secret.js`, { token: mobileToken }),
    );

    const traversalEncoded = await call(
      `/plugins/${ALL}/1.0.0/..%2F..%2Fserver.ts`,
      { token: mobileToken },
    );
    checkStatus(
      '6a',
      'encoded slash traversal rejected with 400',
      400,
      traversalEncoded,
      !traversalEncoded.text.includes('Bun.serve'),
    );
    const traversalDots = await call(
      `/plugins/${ALL}/1.0.0/%2e%2e%2f%2e%2e%2fserver.ts`,
      { token: mobileToken },
    );
    checkStatus(
      '6b',
      'percent-encoded dot traversal rejected with 400',
      400,
      traversalDots,
      !traversalDots.text.includes('Bun.serve'),
    );
    const rawDots = await rawGet(
      port,
      `/plugins/${ALL}/1.0.0/../../server.ts`,
      mobileToken,
    );
    record(
      '6c',
      'raw ../ traversal is not 200 and leaks no server source',
      'not 200, no source',
      `HTTP ${rawDots.status}`,
      rawDots.status !== 200 && !rawDots.text.includes('Bun.serve'),
    );
    const rawBare = await rawGet(port, `/plugins/${ALL}/1.0.0/..`, mobileToken);
    record(
      '6d',
      'raw bare ".." file segment is not 200 and leaks no server source',
      'not 200, no source',
      `HTTP ${rawBare.status}`,
      rawBare.status !== 200 && !rawBare.text.includes('Bun.serve'),
    );

    const flagUrl = `/plugins/${GATED}/1.0.0/remoteEntry.js`;
    checkStatus(
      '7a',
      'disabled flag: gated module on web-desktop operator token gets 403',
      403,
      await call(flagUrl, { token: tokenOf('web-desktop') }),
    );
    for (const surface of SURFACES) {
      checkManifest(
        `7b.${surface}`,
        `flag off: ${surface} operator list without gated`,
        EXPECTED[surface],
        await manifestFor(tokenOf(surface)),
      );
    }
    const enable = await call('/admin/flags', {
      method: 'POST',
      token: adminToken,
      body: { name: FLAG, enabled: true },
    });
    checkStatus(
      '7c',
      'admin enables flag via POST /admin/flags',
      200,
      enable,
      enable.text.includes(`"${FLAG}":true`),
    );
    for (const surface of SURFACES) {
      checkManifest(
        `7d.${surface}`,
        `flag on: ${surface} operator list with gated`,
        [...EXPECTED[surface], GATED],
        await manifestFor(tokenOf(surface)),
      );
    }
    const gatedOn = await call(flagUrl, { token: tokenOf('web-mobile') });
    checkStatus(
      '7e',
      'flag on: gated module on web-mobile operator token gets 200',
      200,
      gatedOn,
      gatedOn.text.includes(GATED_MARKER),
    );
    const pid = child.pid;
    record(
      '7f',
      'server process not restarted across flag change',
      `pid ${pid} running`,
      `exitCode=${child.exitCode}`,
      child.exitCode === null,
    );
    await writeFile(flagsPath, `${JSON.stringify({ [FLAG]: false })}\n`);
    checkManifest(
      '7g',
      'config file re-read: flag off again removes gated for admin on web-desktop',
      EXPECTED['web-desktop'],
      await manifestFor(adminToken),
    );
    checkStatus(
      '7h',
      'config file re-read: gated module gets 403 again',
      403,
      await call(flagUrl, { token: tokenOf('web-mobile') }),
    );
    const viewerFlag = await call('/admin/flags', {
      method: 'POST',
      token: serverViewerToken,
      body: { name: FLAG, enabled: true },
    });
    checkStatus('7i', 'non-admin cannot change flags (403)', 403, viewerFlag);
    const anonFlag = await call('/admin/flags', {
      method: 'POST',
      body: { name: FLAG, enabled: true },
    });
    checkStatus('7j', 'anonymous cannot change flags (401)', 401, anonFlag);
  } finally {
    child.kill();
    await child.exited;
    await rm(scratch, { recursive: true, force: true });
  }
}

function printTable(): void {
  const header = ['ID', 'CHECK', 'EXPECTED', 'OBSERVED', 'RESULT'];
  const body = rows.map((r) => [
    r.id,
    r.check,
    r.expected,
    r.observed,
    r.pass ? 'PASS' : 'FAIL',
  ]);
  const widths = header.map((h, i) =>
    Math.max(h.length, ...body.map((b) => (b[i] ?? '').length)),
  );
  const line = (cells: readonly string[]) =>
    cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join('  ');
  process.stdout.write(`${line(header)}\n`);
  process.stdout.write(`${widths.map((w) => '-'.repeat(w)).join('  ')}\n`);
  for (const cells of body) process.stdout.write(`${line(cells)}\n`);
}

let fatal: unknown = null;
try {
  await main();
} catch (error) {
  fatal = error;
}
if (fatal !== null) {
  record(
    'setup',
    'matrix ran to completion',
    'no exception',
    String(fatal),
    false,
  );
}
printTable();
const failed = rows.filter((r) => !r.pass).length;
process.stdout.write(
  `\nP3 MATRIX rows=${rows.length} pass=${rows.length - failed} fail=${failed} verdict=${failed === 0 ? 'PASS' : 'FAIL'}\n`,
);
process.exitCode = failed === 0 ? 0 : 1;
