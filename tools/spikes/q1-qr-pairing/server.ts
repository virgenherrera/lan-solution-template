import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const [portArg, reportFile, ttlArg] = process.argv.slice(2);
if (portArg === undefined || reportFile === undefined) {
  process.stderr.write(
    'usage: bun server.ts <port> <reportFile> [codeTtlMs]\n',
  );
  process.exit(2);
}
const codeTtlMs = Number(ttlArg ?? '120000');

interface Code {
  readonly expires: number;
  used: boolean;
}
interface Device {
  readonly id: string;
  readonly name: string;
  revoked: boolean;
}

const codes = new Map<string, Code>();
const devices = new Map<string, Device>();
const sha = (value: string): string =>
  createHash('sha256').update(value).digest('hex');
const json = (status: number, body: unknown): Response =>
  Response.json(body, { status });
const isLoopback = (address: string | undefined): boolean =>
  address === '127.0.0.1' ||
  address === '::1' ||
  address === '::ffff:127.0.0.1';

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>q1</title>
<pre id="out">pairing</pre>
<script type="module">
const out = document.getElementById('out');
const say = (state, extra = {}) => {
  out.textContent = JSON.stringify({ state, ...extra });
  fetch('/report', { method: 'POST', body: JSON.stringify({ state, ...extra }) }).catch(() => {});
};
const code = new URLSearchParams(location.search).get('c');
if (code) {
  const r = await fetch('/pair/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name: navigator.userAgent.slice(0, 60) }),
  });
  if (r.ok) {
    const { token, deviceId } = await r.json();
    localStorage.setItem('token', token);
    history.replaceState(null, '', '/');
    say('paired', { deviceId, isSecureContext });
  } else {
    say('pair-failed', { status: r.status });
  }
}
let last = '';
const poll = async () => {
  const token = localStorage.getItem('token');
  const r = await fetch('/api/whoami', { headers: token ? { authorization: 'Bearer ' + token } : {} });
  const state = r.ok ? 'authorized' : 'unauthorized-' + r.status;
  if (state !== last) {
    last = state;
    say(state);
  }
};
setInterval(poll, 500);
</script>
`;

const server = Bun.serve({
  hostname: '0.0.0.0',
  port: Number(portArg),
  async fetch(req, srv) {
    const { pathname, searchParams } = new URL(req.url);
    const peer = srv.requestIP(req)?.address;
    if (req.method === 'GET' && pathname === '/')
      return new Response(PAGE, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    if (req.method === 'POST' && pathname === '/admin/pair-code') {
      if (!isLoopback(peer)) return json(403, { error: 'loopback only' });
      const code = randomBytes(16).toString('base64url');
      codes.set(sha(code), { expires: Date.now() + codeTtlMs, used: false });
      return json(201, { code, expiresInMs: codeTtlMs });
    }
    if (req.method === 'POST' && pathname === '/pair/redeem') {
      const body = (await req.json().catch(() => null)) as {
        code?: unknown;
        name?: unknown;
      } | null;
      if (typeof body?.code !== 'string') return json(400, { error: 'code' });
      const entry = codes.get(sha(body.code));
      if (entry === undefined) return json(404, { error: 'unknown code' });
      if (entry.used) return json(410, { error: 'code already used' });
      if (entry.expires <= Date.now())
        return json(410, { error: 'code expired' });
      entry.used = true;
      const token = randomBytes(32).toString('base64url');
      const id = randomBytes(6).toString('hex');
      devices.set(sha(token), {
        id,
        name: typeof body.name === 'string' ? body.name : 'device',
        revoked: false,
      });
      return json(201, { token, deviceId: id });
    }
    if (req.method === 'GET' && pathname === '/api/whoami') {
      const match = /^Bearer (\S+)$/.exec(
        req.headers.get('authorization') ?? '',
      );
      const device =
        match?.[1] === undefined ? undefined : devices.get(sha(match[1]));
      if (device === undefined || device.revoked)
        return json(401, { error: 'unauthorized' });
      return json(200, { deviceId: device.id, name: device.name });
    }
    if (req.method === 'GET' && pathname === '/admin/devices') {
      if (!isLoopback(peer)) return json(403, { error: 'loopback only' });
      return json(200, [...devices.values()]);
    }
    if (req.method === 'POST' && pathname === '/admin/revoke') {
      if (!isLoopback(peer)) return json(403, { error: 'loopback only' });
      const device = [...devices.values()].find(
        (d) => d.id === searchParams.get('id'),
      );
      if (device === undefined) return json(404, { error: 'unknown device' });
      device.revoked = true;
      return json(200, { revoked: device.id });
    }
    if (req.method === 'POST' && pathname === '/report') {
      const body = await req.text();
      appendFileSync(
        reportFile,
        `${JSON.stringify({ at: Date.now(), remote: peer, body: JSON.parse(body) })}\n`,
      );
      return new Response(null, { status: 204 });
    }
    return json(404, { error: 'not found' });
  },
});

process.stdout.write(`Q1 server listening ${server.port}\n`);
