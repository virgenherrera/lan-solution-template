import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { nameKey } from './x509.js';

// Splits a Host header into its name (IPv6 brackets removed) and whether it is an IPv6 literal. Null when it is not a plain host[:port].
function parseHost(header: string | undefined): { name: string; v6: boolean } | null {
  if (header === undefined) return null;
  const match = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9.-]+))(?::\d{1,5})?$/i.exec(header);
  if (match === null) return null;
  const v6 = match[1] !== undefined;
  const name = (match[1] ?? match[2] ?? '').toLowerCase();
  if (v6 && isIP(name) !== 6) return null;
  return { name, v6 };
}

function reply(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

// Plain HTTP listener: answers only 308 to the HTTPS gateway for hosts in the leaf SAN (origin-form target), 400 otherwise, 405 for non GET/HEAD.
// The Host header is never echoed in a body; it is echoed in Location only after it matched a SAN entry.
export function createRedirectServer(sanNames: readonly string[], httpsPort: number): Server {
  const allowed = new Set(sanNames.map(nameKey));
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      reply(res, 405, 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      return;
    }
    const host = parseHost(req.headers.host);
    const target = req.url ?? '';
    if (host === null || !allowed.has(nameKey(host.name)) || !target.startsWith('/')) {
      reply(res, 400, 'Bad Request\n');
      return;
    }
    const authority = host.v6 ? `[${host.name}]` : host.name;
    reply(res, 308, 'Permanent Redirect\n', { Location: `https://${authority}:${httpsPort}${target}` });
  });
}
