import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';

const base = dirname(process.execPath);
const site = join(base, 'site');
const recorder = join(base, 'recorder');
const csp = readFileSync(join(base, 'csp.txt'), 'utf8').trim();
const config = JSON.parse(
  readFileSync(join(base, 'config', 'config.json'), 'utf8'),
);
const { bind, httpsPort } = config.net as { bind: string; httpsPort: number };
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

mkdirSync(recorder, { recursive: true });

function record(file: string, data: Record<string, unknown>): void {
  appendFileSync(
    join(recorder, `${file}.jsonl`),
    `${JSON.stringify({ at: new Date().toISOString(), ...data })}\n`,
  );
}

function emit(state: string): void {
  process.stdout.write(
    `${JSON.stringify({ kind: 'status', state, childPid: process.pid, restarts: 0 })}\n`,
  );
}

const server = Bun.serve({
  hostname: bind,
  port: httpsPort,
  tls: {
    cert: readFileSync(join(base, 'certs', 'leaf.crt'), 'utf8'),
    key: readFileSync(join(base, 'certs', 'leaf.key'), 'utf8'),
  },
  async fetch(request) {
    const url = new URL(request.url);
    record('access', {
      method: request.method,
      path: url.pathname,
      host: request.headers.get('host'),
      userAgent: request.headers.get('user-agent'),
    });

    if (request.method === 'POST' && url.pathname === '/recorder') {
      record('report', { body: await request.text() });
      return new Response('ok', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('method not allowed', { status: 405 });
    }

    let relative: string;
    try {
      relative =
        url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    } catch {
      return new Response('bad request', { status: 400 });
    }
    const file = resolve(site, `.${relative}`);
    if (
      !file.startsWith(site + sep) ||
      !existsSync(file) ||
      !statSync(file).isFile()
    ) {
      return new Response('not found', {
        status: 404,
        headers: { 'content-security-policy': csp },
      });
    }
    return new Response(request.method === 'HEAD' ? null : Bun.file(file), {
      headers: {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
        'content-security-policy': csp,
        'cache-control': 'max-age=0',
      },
    });
  },
  error(error) {
    record('error', { message: String(error) });
    return new Response('internal error', { status: 500 });
  },
});

let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  server.stop(true);
  emit('stopped');
  process.exit(0);
}

emit('starting');
emit('running');

let buffered = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buffered += chunk;
  let newline = buffered.indexOf('\n');
  while (newline >= 0) {
    const line = buffered.slice(0, newline);
    buffered = buffered.slice(newline + 1);
    newline = buffered.indexOf('\n');
    try {
      if (JSON.parse(line).kind === 'shutdown') stop();
    } catch {
      record('error', { message: `dropped stdin line: ${line.slice(0, 120)}` });
    }
  }
});
process.stdin.on('end', stop);
process.stdin.resume();
