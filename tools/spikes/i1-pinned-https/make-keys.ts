// usage: bun make-keys.ts <scratch dir>
// Writes <dir>/a and <dir>/b (private key + certificate PEM each) and prints the
// sha256 hex of each certificate's SubjectPublicKeyInfo as `A=<hex>` and `B=<hex>`.
import { createHash, X509Certificate } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCa, issueLeaf } from '../../../libs/tls/src/index.ts';

const out = process.argv[2];
if (out === undefined) {
  process.stderr.write('usage: bun make-keys.ts <scratch dir>\n');
  process.exit(2);
}

// issueLeaf demands one name; it is deliberately not the LAN IP.
// Each pair has its own throwaway CA that is never sent or written.
function pair(label: 'a' | 'b'): string {
  const now = new Date();
  const ca = createCa({ commonName: `i1-ca-${label}`, years: 1, now });
  const leaf = issueLeaf({
    ca,
    commonName: `i1-${label}`,
    dnsNames: [`i1-${label}.invalid`],
    ipAddresses: [],
    days: 30,
    now,
  });
  const dir = join(out, label);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, 'key.pem'), leaf.keyPem, { mode: 0o600 });
  writeFileSync(join(dir, 'cert.pem'), leaf.certPem);
  const spki = new X509Certificate(leaf.certPem).publicKey.export({
    type: 'spki',
    format: 'der',
  });
  return createHash('sha256').update(spki).digest('hex');
}

process.stdout.write(`A=${pair('a')}\nB=${pair('b')}\n`);
