// Build-time only: writes the synthetic static fixture (KT phase A) into argv[2] and the expected
// url -> {sha256,size} table into argv[3] (kept outside the fixture so the E2E can run after the fixture is deleted).
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const [target, expectedPath] = process.argv.slice(2);
if (target === undefined || expectedPath === undefined) {
  console.error('usage: bun src/fixture.ts <target-dir> <expected.json>');
  process.exit(2);
}

const files: Readonly<Record<string, string>> = {
  'index.html':
    '<!doctype html><html><head><meta charset="utf-8"><title>g2 fixture</title><link rel="stylesheet" href="/styles.css"></head><body><h1 id="marker">G2-INDEX-HTML</h1><script src="/main.js"></script></body></html>\n',
  'main.js': 'console.log("G2-MAIN-JS");\n',
  'styles.css': 'body{color:#123456}/* G2-STYLES-CSS */\n',
  'chunk-ABCD1234.js': 'console.log("G2-HASHED-CHUNK");\n',
  'assets/logo.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><title>G2-ASSETS-LOGO</title><rect width="8" height="8" fill="red"/></svg>\n',
  'icons/logo.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><title>G2-ICONS-LOGO</title><circle cx="4" cy="4" r="4" fill="blue"/></svg>\n',
  'assets/deep/nested/data.json': '{"marker":"G2-DEEP-NESTED-JSON"}\n',
};

const expected: Record<string, { sha256: string; size: number }> = {};
for (const [rel, body] of Object.entries(files)) {
  const path = join(target, rel);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
  expected[`/${rel}`] = { sha256: createHash('sha256').update(body).digest('hex'), size: Buffer.byteLength(body) };
}
await writeFile(expectedPath, JSON.stringify(expected, null, 1));
console.log(`fixture: wrote ${Object.keys(files).length} files to ${target}`);
