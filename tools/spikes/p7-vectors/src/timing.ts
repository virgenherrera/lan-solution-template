import { Database } from 'bun:sqlite';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { bytesOf, documentRow, queryVector } from './dataset.js';
import { extract, type Native } from './harness.js';
import {
  nearestG5,
  nearestTs,
  nearestTsForOf,
  nearestVector,
} from './nearest.js';
import { quantize, scanMem, scanSqliteI8 } from './scan.js';
import { sha256Hex } from './seeded.js';

export type Extension = { vector: Native; sqlite?: Native };

export const IMPLS = [
  'ts-sqlite',
  'ts-mem',
  'ts-sqlite-int8',
  'ts-mem-int8',
  'sqlite-vector',
  'ts-sqlite-forof',
  'g5-dot',
] as const;
type Impl = (typeof IMPLS)[number];

const K = 10;
const WARMUP = 20;
const TIMED = 200;

function parseFlags(argv: string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]!;
    if (!key.startsWith('--')) throw new Error(`unexpected argument ${key}`);
    if (key === '--marker') {
      flags.set(key, 'true');
      continue;
    }
    const value = argv[++i];
    if (value === undefined) throw new Error(`${key} needs a value`);
    flags.set(key, value);
  }
  return flags;
}

function textFlag(flags: Map<string, string>, key: string): string {
  const value = flags.get(key);
  if (value === undefined) throw new Error(`${key} is required`);
  return value;
}

function intFlag(
  flags: Map<string, string>,
  key: string,
  fallback?: number,
): number {
  const raw = flags.get(key);
  if (raw === undefined) {
    if (fallback === undefined) throw new Error(`${key} is required`);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0)
    throw new Error(`${key} needs a non-negative integer`);
  return value;
}

function absoluteFlag(flags: Map<string, string>, key: string): string {
  const value = textFlag(flags, key);
  if (!isAbsolute(value)) throw new Error(`${key} needs an absolute path`);
  return value;
}

async function loadVector(
  extension: Extension | undefined,
  dir: string,
): Promise<string> {
  if (!extension) throw new Error('this command needs the embedded extension');
  if (extension.sqlite)
    Database.setCustomSQLite(await extract(extension.sqlite, dir));
  return extract(extension.vector, dir);
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function vmHwmKb(): number | null {
  try {
    const match = /VmHWM:\s+(\d+) kB/.exec(
      readFileSync('/proc/self/status', 'utf8'),
    );
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

async function generate(
  flags: Map<string, string>,
  extension: Extension | undefined,
): Promise<string> {
  const n = intFlag(flags, '--n');
  const d = intFlag(flags, '--d');
  const file = absoluteFlag(flags, '--out');
  const dir = mkdtempSync(join(tmpdir(), 'p7-gen-'));
  try {
    const vectorPath = await loadVector(extension, dir);
    const db = new Database(file, { create: true, strict: true });
    try {
      db.run(
        'CREATE TABLE documents (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, text TEXT NOT NULL, embedding BLOB NOT NULL, embedding_i8 BLOB NOT NULL)',
      );
      const insert = db.query(
        'INSERT INTO documents (id, tenant_id, text, embedding, embedding_i8) VALUES (?, ?, ?, ?, ?)',
      );
      db.transaction(() => {
        for (let i = 0; i < n; i++) {
          const row = documentRow(i, d);
          insert.run(
            row.id,
            row.tenantId,
            row.text,
            bytesOf(row.embedding),
            bytesOf(quantize(row.embedding)),
          );
        }
      })();
      db.loadExtension(vectorPath);
      db.query("SELECT vector_init('documents', 'embedding', ?)").get(
        `dimension=${d},type=FLOAT32,distance=COSINE`,
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return JSON.stringify({
    command: 'gen',
    n,
    d,
    db_bytes: statSync(file).size,
  });
}

function countRows(db: Database): number {
  return (
    db.query('SELECT COUNT(*) AS c FROM documents').get() as { c: number }
  ).c;
}

function loadF32(
  db: Database,
  d: number,
): { ids: string[]; mat: Float32Array } {
  const mat = new Float32Array(countRows(db) * d);
  const ids: string[] = [];
  const rows = db
    .query('SELECT id, embedding FROM documents ORDER BY id')
    .iterate() as Iterable<{ id: string; embedding: Uint8Array }>;
  for (const row of rows) {
    const v = new Float32Array(row.embedding.slice().buffer);
    if (v.length !== d)
      throw new Error(`document ${row.id} has ${v.length} dimensions`);
    mat.set(v, ids.length * d);
    ids.push(row.id);
  }
  return { ids, mat };
}

function loadI8(db: Database, d: number): Int8Array {
  const mat = new Int8Array(countRows(db) * d);
  let r = 0;
  const rows = db
    .query('SELECT embedding_i8 FROM documents ORDER BY id')
    .iterate() as Iterable<{ embedding_i8: Uint8Array }>;
  for (const row of rows) {
    const v = new Int8Array(row.embedding_i8.slice().buffer);
    if (v.length !== d) throw new Error(`row ${r} has ${v.length} dimensions`);
    mat.set(v, r * d);
    r++;
  }
  return mat;
}

async function prepare(
  impl: Impl,
  db: Database,
  d: number,
  vectorPath: string | undefined,
): Promise<(q: Float32Array) => string[]> {
  if (impl === 'ts-sqlite') return (q) => nearestTs(db, q, K).map((h) => h.id);
  if (impl === 'ts-sqlite-forof')
    return (q) => nearestTsForOf(db, q, K).map((h) => h.id);
  if (impl === 'g5-dot') return (q) => nearestG5(db, q, K).map((h) => h.id);
  if (impl === 'ts-sqlite-int8') return (q) => scanSqliteI8(db, q, K);
  if (impl === 'ts-mem') {
    const { ids, mat } = loadF32(db, d);
    return (q) => scanMem(mat, ids, q, K);
  }
  if (impl === 'ts-mem-int8') {
    const mat = loadI8(db, d);
    const ids = (
      db.query('SELECT id FROM documents ORDER BY id').all() as { id: string }[]
    ).map((r) => r.id);
    return (q) => scanMem(mat, ids, q, K);
  }
  if (!vectorPath) throw new Error('sqlite-vector needs an extension path');
  db.loadExtension(vectorPath);
  db.query("SELECT vector_init('documents', 'embedding', ?)").get(
    `dimension=${d},type=FLOAT32,distance=COSINE`,
  );
  return (q) => nearestVector(db, q, K).map((h) => h.id);
}

async function bench(
  flags: Map<string, string>,
  extension: Extension | undefined,
): Promise<string> {
  const impl = textFlag(flags, '--impl') as Impl;
  if (!IMPLS.includes(impl)) throw new Error(`unknown impl ${impl}`);
  const file = absoluteFlag(flags, '--db');
  const n = intFlag(flags, '--n');
  const d = intFlag(flags, '--d');
  const warmup = intFlag(flags, '--warmup', WARMUP);
  const timed = intFlag(flags, '--timed', TIMED);
  const marker = flags.has('--marker');
  const dir = mkdtempSync(join(tmpdir(), 'p7-bench-'));
  try {
    const started = performance.now();
    const vectorPath =
      impl === 'sqlite-vector' ? await loadVector(extension, dir) : undefined;
    const db = new Database(file, { readonly: impl !== 'sqlite-vector' });
    const search = await prepare(impl, db, d, vectorPath);
    const loadMs = performance.now() - started;
    const rows = countRows(db);
    if (rows !== n) throw new Error(`database has ${rows} rows, expected ${n}`);
    const sqlite = (
      db.query('SELECT sqlite_version() AS v').get() as { v: string }
    ).v;
    const total = warmup + timed;
    const queries = Array.from({ length: total }, (_, j) => queryVector(j, d));
    const answers: string[][] = [];
    const samples: number[] = [];
    for (let j = 0; j < total; j++) {
      const t = performance.now();
      const hits = search(queries[j]!);
      const elapsed = performance.now() - t;
      answers.push(hits);
      if (j >= warmup) samples.push(elapsed);
      if (marker && j === 0) process.stdout.write('first-answer\n');
    }
    db.close();
    const sorted = [...samples].sort((a, b) => a - b);
    return JSON.stringify({
      command: 'bench',
      impl,
      target: `${process.platform}-${process.arch}`,
      bun: Bun.version,
      sqlite,
      n,
      d,
      k: K,
      warmup,
      timed,
      load_ms: round(loadMs),
      p50_ms: round(percentile(sorted, 0.5)),
      p95_ms: round(percentile(sorted, 0.95)),
      p99_ms: round(percentile(sorted, 0.99)),
      min_ms: round(sorted[0] ?? NaN),
      max_ms: round(sorted[sorted.length - 1] ?? NaN),
      topk_sha256: sha256Hex(JSON.stringify(answers)),
      vmhwm_kb: vmHwmKb(),
      db_bytes: statSync(file).size,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function recall(flags: Map<string, string>): string {
  const file = absoluteFlag(flags, '--db');
  const n = intFlag(flags, '--n');
  const d = intFlag(flags, '--d');
  const k = intFlag(flags, '--k', K);
  const db = new Database(file, { readonly: true });
  const { ids, mat } = loadF32(db, d);
  const mat8 = loadI8(db, d);
  db.close();
  if (ids.length !== n)
    throw new Error(`database has ${ids.length} rows, expected ${n}`);
  const values: number[] = [];
  let identical = 0;
  for (let j = WARMUP; j < WARMUP + TIMED; j++) {
    const q = queryVector(j, d);
    const truth = scanMem(mat, ids, q, k);
    const approx = scanMem(mat8, ids, q, k);
    values.push(approx.filter((id) => truth.includes(id)).length / k);
    if (truth.join() === approx.join()) identical++;
  }
  const mean = values.reduce((s, x) => s + x, 0) / values.length;
  return JSON.stringify({
    command: 'recall',
    n,
    d,
    k,
    queries: values.length,
    recall_mean: round(mean),
    recall_min: round(Math.min(...values)),
    identical_lists: identical,
  });
}

export async function runTiming(
  command: string,
  argv: string[],
  extension: Extension | undefined,
): Promise<number> {
  const flags = parseFlags(argv);
  const out =
    command === 'gen'
      ? await generate(flags, extension)
      : command === 'bench'
        ? await bench(flags, extension)
        : recall(flags);
  console.log(out);
  return 0;
}
