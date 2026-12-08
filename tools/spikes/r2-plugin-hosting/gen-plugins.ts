// Usage: bun gen-plugins.ts <outdir>. Writes p0..p19 and fault-{throw,async,loop,mem}.js, about 50 KB each.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2];
if (outDir === undefined) throw new Error('usage: gen-plugins.ts <outdir>');
mkdirSync(outDir, { recursive: true });

const ENTRIES = 650;
const ENTRY_LENGTH = 72;

function table(seed: number): string {
  let state = (seed * 2654435761) >>> 0;
  const rows: string[] = [];
  for (let i = 0; i < ENTRIES; i++) {
    let row = '';
    while (row.length < ENTRY_LENGTH) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      row += state.toString(16).padStart(8, '0');
    }
    rows.push(JSON.stringify(row.slice(0, ENTRY_LENGTH)));
  }
  return `const TABLE = [\n${rows.join(',\n')}\n];`;
}

function source(id: string, seed: number, handleBody: string): string {
  return `${table(seed)}
export function lookup(index) {
  return TABLE[Math.abs(index) % TABLE.length];
}
export function checksum(text) {
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) >>> 0;
  return sum;
}
export function transform(n) {
  return n * 2 + 1;
}
export function handle(input) {
  void checksum(lookup(input.x));
${handleBody}
}
`;
}

const ok = (id: string): string =>
  `  return { id: ${JSON.stringify(id)}, y: transform(input.x) };`;

for (let i = 0; i < 20; i++)
  writeFileSync(join(outDir, `p${i}.js`), source(`p${i}`, i + 1, ok(`p${i}`)));

const faults: Record<string, string> = {
  throw: `  throw new Error('plugin fault: synchronous throw');`,
  async: `  setTimeout(async () => {
    throw new Error('plugin fault: asynchronous throw after 100 ms');
  }, 100);
  return 'scheduled';`,
  loop: `  for (;;) {
    // never returns
  }`,
  mem: `  const block = Buffer.alloc(300 * 1024 * 1024, 1);
  (globalThis.__keep ??= []).push(block);
  return block.length;`,
};
let seed = 100;
for (const [kind, body] of Object.entries(faults))
  writeFileSync(
    join(outDir, `fault-${kind}.js`),
    source(`fault-${kind}`, seed++, body),
  );
