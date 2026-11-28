// Black-box E2E client for the compiled binary. usage: bun src/verify.ts <baseUrl> <assets|noassets> <expected.json>
// Uses raw sockets so paths are sent verbatim (no client-side normalisation) and HEAD bodies are observable.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';

const [baseUrl, mode, expectedPath] = process.argv.slice(2);
if (baseUrl === undefined || (mode !== 'assets' && mode !== 'noassets') || expectedPath === undefined) {
  console.error('usage: bun src/verify.ts <baseUrl> <assets|noassets> <expected.json>');
  process.exit(2);
}
const { hostname, port } = new URL(baseUrl);
const expected = JSON.parse(await readFile(expectedPath, 'utf8')) as Record<string, { sha256: string; size: number }>;

interface Reply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
}

function raw(method: string, path: string, headers: Readonly<Record<string, string>> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(port), hostname);
    const chunks: Buffer[] = [];
    socket.setTimeout(5000, () => socket.destroy(new Error(`timeout ${method} ${path}`)));
    socket.on('connect', () => {
      const lines = [`${method} ${path} HTTP/1.1`, `Host: ${hostname}:${port}`, 'Connection: close'];
      for (const [key, value] of Object.entries(headers)) lines.push(`${key}: ${value}`);
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('close', () => {
      const all = Buffer.concat(chunks);
      const split = all.indexOf('\r\n\r\n');
      const head = all.subarray(0, split === -1 ? all.length : split).toString('latin1').split('\r\n');
      const parsed: Record<string, string> = {};
      for (const line of head.slice(1)) {
        const at = line.indexOf(':');
        parsed[line.slice(0, at).toLowerCase()] = line.slice(at + 1).trim();
      }
      let body = split === -1 ? Buffer.alloc(0) : all.subarray(split + 4);
      if (parsed['transfer-encoding'] === 'chunked') {
        const parts: Buffer[] = [];
        let offset = 0;
        for (;;) {
          const eol = body.indexOf('\r\n', offset);
          const size = Number.parseInt(body.subarray(offset, eol).toString('latin1'), 16);
          if (!(size > 0)) break;
          parts.push(body.subarray(eol + 2, eol + 2 + size));
          offset = eol + 2 + size + 2;
        }
        body = Buffer.concat(parts);
      }
      resolve({ status: Number((head[0] ?? '').split(' ')[1]), headers: parsed, body });
    });
  });
}

let failures = 0;
function check(id: string, what: string, ok: boolean, observed: string): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${what} :: ${observed}`);
}
const sha = (body: Buffer): string => createHash('sha256').update(body).digest('hex');
const brief = (r: Reply): string =>
  `${r.status} ct=${r.headers['content-type'] ?? '-'} len=${r.body.length} cc=${r.headers['cache-control'] ?? '-'} served-by=${r.headers['x-served-by'] ?? '-'}`;
const HTML = { Accept: 'text/html,application/xhtml+xml' };

async function asset(id: string, path: string, url: string, type: string, headers: Readonly<Record<string, string>> = {}): Promise<Reply> {
  const r = await raw('GET', path, headers);
  const want = expected[url];
  check(
    id,
    `GET ${path} -> 200 ${type}, bytes == fixture ${url}`,
    r.status === 200 && (r.headers['content-type'] ?? '').startsWith(type) && want !== undefined && sha(r.body) === want.sha256 && r.body.length === want.size,
    `${brief(r)} sha256=${sha(r.body).slice(0, 12)} want=${want?.sha256.slice(0, 12)}`,
  );
  return r;
}
async function notFound(id: string, method: string, path: string, headers: Readonly<Record<string, string>> = {}): Promise<Reply> {
  const r = await raw(method, path, headers);
  const text = r.body.toString('utf8');
  check(
    id,
    `${method} ${path} -> real 404, not HTML`,
    r.status === 404 && !(r.headers['content-type'] ?? '').includes('html') && !text.includes('G2-INDEX-HTML') && r.headers['x-served-by'] === undefined,
    `${brief(r)} body=${text.slice(0, 80)}`,
  );
  return r;
}

// K2: API + DI
const health = await raw('GET', '/api/health');
check('K2.health', 'GET /api/health -> 200 {"status":"ok"}', health.status === 200 && health.body.toString() === '{"status":"ok"}', `${brief(health)} body=${health.body.toString()}`);
const probe = await raw('GET', '/api/di-probe');
const di = JSON.parse(probe.body.toString()) as Record<string, unknown>;
check(
  'G2.1.di',
  'GET /api/di-probe -> constructor injection by class resolved, design:paramtypes are the classes',
  probe.status === 200 && di['leafMarker'] === 'leaf-service-instance' && di['middleIsInstance'] === true && di['leafIsInstance'] === true &&
    di['reflectorIsInstance'] === true && di['controllerParamTypesAreTheClasses'] === true && di['middleParamTypesAreTheClasses'] === true,
  probe.body.toString(),
);

if (mode === 'assets') {
  // K3
  await asset('K3.root', '/', '/index.html', 'text/html');
  await asset('K3.index', '/index.html', '/index.html', 'text/html');
  await asset('K3.js', '/main.js', '/main.js', 'text/javascript');
  await asset('K3.css', '/styles.css', '/styles.css', 'text/css');
  const a = await asset('K3.svg', '/assets/logo.svg', '/assets/logo.svg', 'image/svg+xml');
  // K4
  await asset('K4.nested', '/assets/deep/nested/data.json', '/assets/deep/nested/data.json', 'application/json');
  const b = await asset('K4.icons', '/icons/logo.svg', '/icons/logo.svg', 'image/svg+xml');
  check('K4.nocollide', 'assets/logo.svg and icons/logo.svg are distinct', sha(a.body) !== sha(b.body) && a.body.includes('G2-ASSETS-LOGO') && b.body.includes('G2-ICONS-LOGO'), `assets=${sha(a.body).slice(0, 12)} icons=${sha(b.body).slice(0, 12)}`);
  await asset('K4.query', '/main.js?v=1', '/main.js', 'text/javascript');
  // K5
  await notFound('K5.js', 'GET', '/missing.js', HTML);
  await notFound('K5.svg', 'GET', '/assets/missing.svg', HTML);
  await notFound('K5.basename', 'GET', '/logo.svg', HTML);
  // K6
  await asset('K6.nav', '/dashboard/settings', '/index.html', 'text/html', HTML);
  await notFound('K6.noaccept', 'GET', '/dashboard/settings');
  await notFound('K6.anyaccept', 'GET', '/dashboard/settings', { Accept: '*/*' });
  await notFound('K6.json', 'GET', '/dashboard/settings', { Accept: 'application/json' });
  // K7: HEAD + cache
  const getJs = await raw('GET', '/main.js');
  const headJs = await raw('HEAD', '/main.js');
  const same = (['content-type', 'content-length', 'etag', 'cache-control'] as const).every((h) => getJs.headers[h] !== undefined && getJs.headers[h] === headJs.headers[h]);
  check('K7.head', 'HEAD /main.js -> 200, same content-type/content-length/etag/cache-control as GET, empty body', headJs.status === 200 && same && headJs.body.length === 0 && headJs.headers['content-length'] === String(expected['/main.js']?.size), `${brief(headJs)} content-length=${headJs.headers['content-length']} etag=${headJs.headers['etag']} get-etag=${getJs.headers['etag']}`);
  const headNav = await raw('HEAD', '/dashboard/settings', HTML);
  check('K7.headnav', 'HEAD /dashboard/settings (Accept html) -> 200 html, empty body', headNav.status === 200 && (headNav.headers['content-type'] ?? '').startsWith('text/html') && headNav.body.length === 0, brief(headNav));
  const headMissing = await raw('HEAD', '/missing.js', HTML);
  check('K7.headmissing', 'HEAD /missing.js -> 404', headMissing.status === 404 && headMissing.body.length === 0, brief(headMissing));
  const hashed = await raw('GET', '/chunk-ABCD1234.js');
  check('K7.immutable', 'hashed file -> immutable 1y', hashed.status === 200 && hashed.headers['cache-control'] === 'public, max-age=31536000, immutable', brief(hashed));
  const idx = await raw('GET', '/');
  check('K7.nocache', '/ (index.html) -> no-cache', idx.status === 200 && idx.headers['cache-control'] === 'no-cache', brief(idx));
  check('K7.nocache-js', '/main.js (unhashed) -> no-cache', getJs.headers['cache-control'] === 'no-cache', brief(getJs));
  const cond = await raw('GET', '/main.js', { 'If-None-Match': getJs.headers['etag'] ?? '' });
  check('K7.304', 'If-None-Match with current ETag -> 304 empty', cond.status === 304 && cond.body.length === 0, brief(cond));
  // K7: /api never intercepted
  const apiMiss = await notFound('K7.api-miss', 'GET', '/api/nope', HTML);
  check('K7.api-miss-body', '/api/nope 404 comes from the Nest default handler (same body as a build without ServeBlob)', apiMiss.body.toString() === '{"message":"Cannot GET /api/nope","error":"Not Found","statusCode":404}', apiMiss.body.toString());
  await notFound('K7.api-root', 'GET', '/api', HTML);
  await notFound('K7.api-index', 'GET', '/api/index.html', HTML);
  await notFound('K7.api-js', 'GET', '/api/main.js', HTML);
  await notFound('K7.api-post', 'POST', '/api/health', { 'Content-Length': '0' });
  // KT section 7: malformed and traversal paths never return an asset
  for (const [n, path] of ['/../index.html', '/assets/../index.html', '/assets/..%2Findex.html', '/assets%2Flogo.svg', '/%00', '/%zz', '/assets/%2e%2e/index.html', '/assets\\logo.svg'].entries()) {
    const r = await raw('GET', path, HTML);
    check(`K7.sec${n}`, `GET ${path} -> 400 or 404, never an asset`, (r.status === 400 || r.status === 404) && r.headers['x-served-by'] === undefined && !r.body.includes('G2-'), brief(r));
  }
} else {
  // K8: zero assets -> no static routes at all
  for (const path of ['/', '/index.html', '/main.js', '/dashboard/settings', '/assets/logo.svg']) {
    const r = await notFound(`K8${path}`, 'GET', path, HTML);
    check(`K8${path}.body`, 'body is the Nest default "Cannot GET" 404', r.body.toString() === `{"message":"Cannot GET ${path}","error":"Not Found","statusCode":404}`, r.body.toString());
  }
}
console.log(`SUMMARY mode=${mode} failures=${failures}`);
process.exit(failures === 0 ? 0 : 1);
