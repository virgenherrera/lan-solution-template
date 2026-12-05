// Usage: bun gen-oom.ts <plugin dir>. Writes fault-oom.js: handle() allocates 7 x 100 MB filled buffers (touched, kept referenced).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2];
if (outDir === undefined) throw new Error('usage: gen-oom.ts <plugin dir>');
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, 'fault-oom.js'),
  `export function handle(input) {
  const keep = (globalThis.__keep ??= []);
  for (let i = 0; i < 7; i++) keep.push(Buffer.alloc(100 * 1024 * 1024, 1));
  return keep.length * 100;
}
`,
);
