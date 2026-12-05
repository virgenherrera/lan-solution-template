import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  CENTROIDS,
  createSchema,
  populate,
  QUERY_COUNT,
  queryVector,
} from './dataset.js';
import { nearestFor, nearestVector, type Hit } from './nearest.js';
import { sha256Hex } from './seeded.js';

export type Native = { embedded: string; entry: string; librarySha256: string };

export type Expected = {
  fixture: { seed: number; n: number; d: number; k: number; queries: number };
  tsTopKSha256: string;
};

export type Options = {
  expected: Expected;
  extension?: { vector: Native; sqlite?: Native };
};

type Args = { n: number; d: number; k: number };

function parseArgs(argv: string[]): Args {
  const args: Args = { n: 1000, d: 384, k: 10 };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = Number(argv[i + 1]);
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`${key} needs a positive integer`);
    if (key === '--n') args.n = value;
    else if (key === '--d') args.d = value;
    else if (key === '--k') args.k = value;
    else throw new Error(`unknown option ${key}`);
  }
  return args;
}

export async function extract(native: Native, dir: string): Promise<string> {
  const bytes = new Uint8Array(await Bun.file(native.embedded).arrayBuffer());
  const actual = sha256Hex(bytes);
  if (actual !== native.librarySha256)
    throw new Error(
      `${native.entry} sha256 ${actual} differs from pin ${native.librarySha256}`,
    );
  const path = join(dir, basename(native.entry));
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' });
  return path;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function ids(hits: Hit[]): string[] {
  return hits.map((h) => h.id);
}

export async function runHarness(options: Options): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const { n, d, k } = args;
  const target = `${process.platform}-${process.arch}`;
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  if (!littleEndian)
    throw new Error('float32 BLOB layout assumes little-endian');

  const dir = mkdtempSync(join(tmpdir(), 'p7-vectors-run-'));
  const rows: [string, string][] = [];
  const failures: string[] = [];
  const report = (label: string, value: string) => rows.push([label, value]);

  try {
    report('target', target);
    report('bun', Bun.version);
    report(
      'fixture',
      `n=${n} d=${d} k=${k} queries=${QUERY_COUNT} seed=${options.expected.fixture.seed}`,
    );

    let vectorPath: string | undefined;
    if (options.extension) {
      if (options.extension.sqlite) {
        const sqlitePath = await extract(options.extension.sqlite, dir);
        Database.setCustomSQLite(sqlitePath);
        report('sqlite route', 'setCustomSQLite (embedded library)');
      } else {
        report('sqlite route', 'default bun:sqlite, no setCustomSQLite');
      }
      vectorPath = await extract(options.extension.vector, dir);
    } else {
      report('sqlite route', 'no extension embedded');
    }

    const file = join(dir, 'documents.db');
    const db = new Database(file, { create: true, strict: true });
    createSchema(db);
    populate(db, n, d);
    report(
      'sqlite runtime',
      (db.query('SELECT sqlite_version() AS v').get() as { v: string }).v,
    );

    let extensionError: string | undefined;
    if (vectorPath) {
      try {
        db.loadExtension(vectorPath);
        const version = (
          db.query('SELECT vector_version() AS v').get() as { v: string }
        ).v;
        report('sqlite-vector', version);
        db.query("SELECT vector_init('documents', 'embedding', ?)").get(
          `dimension=${d},type=FLOAT32,distance=COSINE`,
        );
        report('loadExtension', 'ok');
      } catch (e) {
        extensionError = errorText(e);
        report('loadExtension', `error: ${extensionError}`);
      }
    }

    const queries = Array.from({ length: QUERY_COUNT }, (_, j) =>
      queryVector(j, d),
    );
    const plain = new Database(file, { readonly: true });
    const tsTop = queries.map((q) => ids(nearestFor('ts', plain)(q, k)));
    const textOf = plain.query('SELECT text FROM documents WHERE id = ?');
    const inGroup = tsTop.filter((list, j) =>
      (textOf.get(list[0]!) as { text: string }).text.endsWith(
        `group ${j % CENTROIDS}`,
      ),
    ).length;
    plain.close();
    report(
      '(a) top-1 in the query group (evidence only)',
      `${inGroup}/${QUERY_COUNT}`,
    );
    const tsSha = sha256Hex(JSON.stringify(tsTop));
    report('(a) ts top-k sha256', tsSha);

    const fixtureMatch =
      n === options.expected.fixture.n &&
      d === options.expected.fixture.d &&
      k === options.expected.fixture.k;
    if (fixtureMatch) {
      const pinned = options.expected.tsTopKSha256;
      report(
        '(a) equals pinned fixture value',
        tsSha === pinned ? 'yes' : `no (pinned ${pinned})`,
      );
      if (tsSha !== pinned)
        failures.push('(a) ts top-k differs from pinned fixture value');
    } else {
      report(
        '(a) equals pinned fixture value',
        'not applicable (not the fixture)',
      );
    }

    if (vectorPath && !extensionError) {
      const extTop = queries.map((q) => ids(nearestVector(db, q, k)));
      const mismatches = extTop
        .map((list, j) => ({
          j,
          same: JSON.stringify(list) === JSON.stringify(tsTop[j]),
        }))
        .filter((m) => !m.same)
        .map((m) => m.j);
      report(
        '(b) ext top-k identical to (a)',
        `${QUERY_COUNT - mismatches.length}/${QUERY_COUNT}`,
      );
      if (mismatches.length > 0) {
        const j = mismatches[0]!;
        report(
          'first differing query',
          `index ${j}: ts=${JSON.stringify(tsTop[j])} ext=${JSON.stringify(extTop[j])}`,
        );
        failures.push('(b) extension top-k differs from (a)');
      } else {
        report('first differing query', 'none');
      }
      report(
        'verdict (b) extension',
        mismatches.length === 0 ? 'PASS' : 'FAIL',
      );
    } else if (vectorPath) {
      report('(b) ext top-k identical to (a)', 'not run');
      report('verdict (b) extension', 'FAIL');
      failures.push(`(b) extension did not load: ${extensionError}`);
    } else {
      report('verdict (b) extension', 'not built');
    }
    report(
      'verdict (a) ts',
      failures.some((f) => f.startsWith('(a)')) ? 'FAIL' : 'PASS',
    );

    db.close();
  } catch (e) {
    failures.push(errorText(e));
    report('error', errorText(e));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  console.log('| item | value |');
  console.log('|---|---|');
  for (const [label, value] of rows) console.log(`| ${label} | ${value} |`);
  const code = failures.length === 0 ? 0 : 1;
  console.log(`| exit | ${code} |`);
  return code;
}
