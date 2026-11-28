// Throwaway spike script. Usage: bun fetch-vector.ts <pin-table.json> <platform-key> <out-dir>
// Downloads the pinned sqlite-vector tarball, verifies sha512 (registry integrity) and sha256 (binary), writes the binary to <out-dir>.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [tablePath, key, outDir] = process.argv.slice(2);
const table = JSON.parse(await Bun.file(tablePath).text());
const pin = table.platforms[key];
if (!pin) throw new Error(`no pin for ${key}`);

const tgz = new Uint8Array(await (await fetch(pin.tarball)).arrayBuffer());
const sha512 = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
console.log(`tarball bytes=${tgz.length}`);
console.log(`tarball integrity expected=${pin.tarballIntegrity}`);
console.log(`tarball integrity actual  =${sha512}`);
if (sha512 !== pin.tarballIntegrity) throw new Error('sha512 mismatch');

// Minimal ustar reader: enough for an npm tarball.
const tar = Bun.gunzipSync(tgz);
const dec = new TextDecoder();
const cstr = (b: Uint8Array) => dec.decode(b).replace(/\0.*$/s, '');
let found: Uint8Array | undefined;
const names: string[] = [];
for (let off = 0; off + 512 <= tar.length; ) {
  const name = cstr(tar.subarray(off, off + 100));
  if (name === '') break;
  const size = parseInt(cstr(tar.subarray(off + 124, off + 136)).trim(), 8) || 0;
  names.push(`${name} (${size})`);
  if (name === `package/${pin.file}`) found = tar.subarray(off + 512, off + 512 + size);
  off += 512 + Math.ceil(size / 512) * 512;
}
console.log(`tar entries: ${names.join(', ')}`);
if (!found) throw new Error(`${pin.file} not in tarball`);
const sha256 = createHash('sha256').update(found).digest('hex');
console.log(`library sha256 expected=${pin.librarySha256}`);
console.log(`library sha256 actual  =${sha256}`);
if (sha256 !== pin.librarySha256) throw new Error('sha256 mismatch');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, pin.file), found, { mode: 0o600 });
console.log(`wrote ${join(outDir, pin.file)} bytes=${found.length}`);
