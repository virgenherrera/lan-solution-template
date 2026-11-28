// Throwaway spike script. Usage: bun fetch-npm.ts <package> <version> <expected-sha512-integrity> <empty-out-dir>
// Downloads an npm tarball, verifies the given integrity, extracts regular files. Runs no package code.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const [name, version, integrity, outDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
if (readdirSync(outDir).length) throw new Error('out dir must be empty');
const base = name.split('/').pop();
const url = `https://registry.npmjs.org/${name}/-/${base}-${version}.tgz`;
const tgz = new Uint8Array(await (await fetch(url)).arrayBuffer());
const actual = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
console.log(`url=${url} bytes=${tgz.length}`);
console.log(`integrity expected=${integrity}`);
console.log(`integrity actual  =${actual}`);
if (actual !== integrity) throw new Error('integrity mismatch');
const tar = Bun.gunzipSync(tgz);
const dec = new TextDecoder();
const cstr = (b: Uint8Array) => dec.decode(b).replace(/\0.*$/s, '');
let longName: string | undefined;
for (let off = 0; off + 512 <= tar.length; ) {
  const h = tar.subarray(off, off + 512);
  let entry = cstr(h.subarray(0, 100));
  if (entry === '') break;
  const prefix = cstr(h.subarray(345, 500));
  if (prefix) entry = `${prefix}/${entry}`;
  const size = parseInt(cstr(h.subarray(124, 136)).trim(), 8) || 0;
  const type = String.fromCharCode(h[156] || 48);
  const data = tar.subarray(off + 512, off + 512 + size);
  off += 512 + Math.ceil(size / 512) * 512;
  if (type === 'L') { longName = cstr(data); continue; }
  if (type === 'x') { const m = /\d+ path=([^\n]+)\n/.exec(dec.decode(data)); if (m) longName = m[1]; continue; }
  if (longName) { entry = longName; longName = undefined; }
  if (type !== '0') { console.log(`skip type=${type} ${entry}`); continue; }
  const rel = normalize(entry);
  if (rel.startsWith('..') || rel.startsWith('/')) throw new Error(`unsafe path ${entry}`);
  const target = join(outDir, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data, { mode: 0o600 });
  console.log(`${size}\t${rel}`);
}
