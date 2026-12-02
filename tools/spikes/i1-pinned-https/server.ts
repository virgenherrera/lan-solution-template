// usage: bun server.ts <port> <keyDir>   (keyDir holds the private key and certificate PEM files)
import { join } from 'node:path';

const [portArg, dir] = process.argv.slice(2);
if (portArg === undefined || dir === undefined) {
  process.stderr.write('usage: bun server.ts <port> <keyDir>\n');
  process.exit(2);
}
const BIG = new Uint8Array(5 * 1024 * 1024).fill(0x61);

Bun.serve({
  hostname: '0.0.0.0',
  port: Number(portArg),
  tls: {
    key: Bun.file(join(dir, 'key.pem')),
    cert: Bun.file(join(dir, 'cert.pem')),
  },
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (req.method === 'GET' && pathname === '/ping') {
      return Response.json({ pong: true });
    }
    if (req.method === 'GET' && pathname === '/big') {
      return new Response(BIG, {
        headers: { 'content-type': 'application/octet-stream' },
      });
    }
    return new Response('not found', { status: 404 });
  },
});
process.stdout.write(`I1 server listening ${portArg}\n`);
