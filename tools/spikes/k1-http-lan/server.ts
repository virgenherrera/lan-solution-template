// usage: bun server.ts <port> <reportFile>
import { appendFileSync } from 'node:fs';

const [portArg, reportFile] = process.argv.slice(2);
if (portArg === undefined || reportFile === undefined) {
  process.stderr.write('usage: bun server.ts <port> <reportFile>\n');
  process.exit(2);
}

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>k1</title>
<pre id="out">running</pre>
<script type="module">
const run = new URLSearchParams(location.search).get('run') ?? 'none';
let fetchOk = false;
let importOk = false;
try {
  const r = await fetch('/api/ping');
  fetchOk = r.ok && (await r.json()).pong === true;
} catch {}
try {
  importOk = (await import('./mod.js')).marker === 'k1-mod';
} catch {}
const report = {
  run,
  fetchOk,
  importOk,
  isSecureContext,
  hasSubtle: !!(crypto && crypto.subtle),
  hasRandomUUID: typeof crypto.randomUUID === 'function',
  hasServiceWorker: 'serviceWorker' in navigator,
  origin: location.origin,
};
document.getElementById('out').textContent = JSON.stringify(report, null, 2);
try {
  await fetch('/report', { method: 'POST', body: JSON.stringify(report) });
} catch {}
</script>
`;

const server = Bun.serve({
  hostname: '0.0.0.0',
  port: Number(portArg),
  async fetch(req, srv) {
    const { pathname } = new URL(req.url);
    if (req.method === 'GET' && pathname === '/') {
      return new Response(PAGE, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    if (req.method === 'GET' && pathname === '/api/ping') {
      return Response.json({ pong: true });
    }
    if (req.method === 'GET' && pathname === '/mod.js') {
      return new Response("export const marker = 'k1-mod';\n", {
        headers: { 'content-type': 'text/javascript' },
      });
    }
    if (req.method === 'POST' && pathname === '/report') {
      let body: unknown;
      try {
        body = JSON.parse(await req.text());
      } catch {
        return new Response('bad json', { status: 400 });
      }
      const line = JSON.stringify({
        ...(body as object),
        remote: srv.requestIP(req)?.address ?? null,
        userAgent: req.headers.get('user-agent'),
      });
      appendFileSync(reportFile, `${line}\n`);
      process.stdout.write(`REPORT ${line}\n`);
      return new Response('ok');
    }
    return new Response('not found', { status: 404 });
  },
});
process.stdout.write(`K1 server listening ${server.port}\n`);
