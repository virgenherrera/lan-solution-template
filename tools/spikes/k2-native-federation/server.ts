// K2 server: plain http on 0.0.0.0. Host build at /, remote build under /plugins/k2-remote/, POST /report appends a JSON line.
// Usage: bun server.ts <port> <hostDir> <remoteDir> <reportFile>
import { appendFileSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';

const [portArg, hostDir, remoteDir, reportFile] = Bun.argv.slice(2);
if (!portArg || !hostDir || !remoteDir || !reportFile) {
  console.error(
    'usage: bun server.ts <port> <hostDir> <remoteDir> <reportFile>',
  );
  process.exit(2);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
const PLUGIN_PREFIX = '/plugins/k2-remote/';

async function serveFrom(root: string, rel: string): Promise<Response> {
  const clean = normalize(rel === '' ? 'index.html' : rel);
  if (clean.startsWith('..') || clean.includes(`..${sep}`))
    return new Response('bad path', { status: 400 });
  const file = Bun.file(join(root, clean));
  if (!(await file.exists())) return new Response('not found', { status: 404 });
  const type = TYPES[extname(clean)] ?? 'application/octet-stream';
  return new Response(file, {
    headers: { 'content-type': type, 'cache-control': 'no-store' },
  });
}

const server = Bun.serve({
  hostname: '0.0.0.0',
  port: Number(portArg),
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (req.method === 'POST' && url.pathname === '/report') {
      const line = JSON.stringify({
        at: new Date().toISOString(),
        remoteAddress: srv.requestIP(req)?.address ?? null,
        userAgent: req.headers.get('user-agent'),
        body: JSON.parse((await req.text()) || 'null'),
      });
      appendFileSync(reportFile, `${line}\n`);
      console.log(`REPORT ${line}`);
      return new Response('ok');
    }
    if (req.method !== 'GET')
      return new Response('method not allowed', { status: 405 });
    if (url.pathname.startsWith(PLUGIN_PREFIX))
      return serveFrom(remoteDir, url.pathname.slice(PLUGIN_PREFIX.length));
    return serveFrom(hostDir, url.pathname.replace(/^\//, ''));
  },
});
console.log(`LISTEN http://0.0.0.0:${server.port}`);
