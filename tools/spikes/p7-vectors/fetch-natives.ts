import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, normalize } from 'node:path';

const [pinsPath, library, platform, outFile, observe] = process.argv.slice(2);
if (!pinsPath || !library || !platform || !outFile) {
  throw new Error(
    'usage: bun fetch-natives.ts <natives.json> <lib@version> <platform> <out-file> [--observe]',
  );
}
const pins = JSON.parse(await Bun.file(pinsPath).text());
const pin = pins[library]?.platforms?.[platform];
if (!pin) throw new Error(`no pin for ${library} ${platform}`);

const tgz = new Uint8Array(await (await fetch(pin.tarball)).arrayBuffer());
const sha512 = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
console.log(`tarball=${pin.tarball} bytes=${tgz.length}`);
console.log(`tarball integrity expected=${pin.tarballIntegrity}`);
console.log(`tarball integrity actual  =${sha512}`);
if (sha512 !== pin.tarballIntegrity)
  throw new Error('tarball integrity mismatch');

const tar = Bun.gunzipSync(tgz);
const dec = new TextDecoder();
const cstr = (b: Uint8Array) => dec.decode(b).replace(/\0.*$/s, '');
let longName: string | undefined;
let found: Uint8Array | undefined;
const entries: string[] = [];
for (let off = 0; off + 512 <= tar.length; ) {
  const header = tar.subarray(off, off + 512);
  let name = cstr(header.subarray(0, 100));
  if (name === '') break;
  const prefix = cstr(header.subarray(345, 500));
  if (prefix) name = `${prefix}/${name}`;
  const size = parseInt(cstr(header.subarray(124, 136)).trim(), 8) || 0;
  const type = String.fromCharCode(header[156] || 48);
  const data = tar.subarray(off + 512, off + 512 + size);
  off += 512 + Math.ceil(size / 512) * 512;
  if (type === 'L') {
    longName = cstr(data);
    continue;
  }
  if (type === 'x') {
    const m = /\d+ path=([^\n]+)\n/.exec(dec.decode(data));
    if (m) longName = m[1];
    continue;
  }
  if (longName) {
    name = longName;
    longName = undefined;
  }
  if (type !== '0') continue;
  const rel = normalize(name);
  if (rel.startsWith('..') || rel.startsWith('/'))
    throw new Error(`unsafe tar path ${name}`);
  entries.push(`${size}\t${rel}`);
  if (rel === pin.entry) found = data;
}
console.log(`tar regular entries:\n${entries.join('\n')}`);
if (!found) throw new Error(`${pin.entry} not in tarball`);
const sha256 = createHash('sha256').update(found).digest('hex');
console.log(`library entry=${pin.entry} bytes=${found.length}`);
console.log(
  `library sha256 expected=${pin.librarySha256 ?? 'null (unpinned)'}`,
);
console.log(`library sha256 actual  =${sha256}`);
if (pin.librarySha256 === null && observe !== '--observe') {
  throw new Error(
    'librarySha256 is unpinned: pin the observed value after review, or rerun with --observe',
  );
}
if (pin.librarySha256 !== null && sha256 !== pin.librarySha256)
  throw new Error('library sha256 mismatch');
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, found, { mode: 0o600 });
console.log(`wrote ${outFile}`);
