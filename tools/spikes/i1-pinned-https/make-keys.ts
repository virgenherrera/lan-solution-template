// usage: bun make-keys.ts <scratch dir>
// Writes <dir>/a and <dir>/b (private key + certificate PEM each) and prints the
// sha256 hex of each certificate's SubjectPublicKeyInfo as `A=<hex>` and `B=<hex>`.
import { createHash, X509Certificate } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { selfSigned } from '../../../tests/api-gateway/src/self-signed.js';

const outArg = process.argv[2];
if (outArg === undefined) {
  process.stderr.write('usage: bun make-keys.ts <scratch dir>\n');
  process.exit(2);
}
const out: string = outArg;

// Two independent self-signed pairs; the certificate carries no LAN IP, so the pin replaces the name check.
function pair(label: 'a' | 'b'): string {
  const leaf = selfSigned();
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
