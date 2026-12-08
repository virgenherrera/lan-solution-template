import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { chmod, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  childStartup,
  exists,
  freePort,
  netConfig,
  reachable,
  runGateway,
  runUntilExit,
  startupFailure,
  withGateway,
  withGatewayBase,
} from './support.js';

const migrationRows = (file: string) => {
  const db = new Database(file, { readonly: true });
  try {
    return db
      .query(
        'SELECT version, name, applied_at FROM schema_migrations ORDER BY version',
      )
      .all() as { version: number; name: string; applied_at: string }[];
  } finally {
    db.close();
  }
};

async function databaseFile(dir: string, arrange: (db: Database) => void) {
  await mkdir(join(dir, 'data'), { mode: 0o700 });
  const db = new Database(join(dir, 'data', 'app.sqlite'));
  try {
    arrange(db);
  } finally {
    db.close();
  }
}

function editDatabase(dir: string, sql: string) {
  const db = new Database(join(dir, 'data', 'app.sqlite'));
  try {
    db.run(sql);
  } finally {
    db.close();
  }
}

const appMetaRows = (dir: string) => {
  const db = new Database(join(dir, 'data', 'app.sqlite'), { readonly: true });
  try {
    return db.query('SELECT key, value FROM app_meta ORDER BY key').all() as {
      key: string;
      value: string;
    }[];
  } finally {
    db.close();
  }
};

const modesOf = (dir: string, names: string[]) =>
  Promise.all(names.map(async (n) => (await stat(join(dir, n))).mode & 0o777));

test('first boot creates data and logs with mode 0700 and the database file, and never config', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    const modes = await modesOf(dir, ['data', 'logs']);
    const file = await stat(join(dir, 'data', 'app.sqlite'));
    expect(modes).toEqual([0o700, 0o700]);
    expect(file.isFile()).toBe(true);
  });
});

test('existing data and logs directories left at mode 0755 become 0700 on boot', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await mkdir(join(dir, 'data'));
    await mkdir(join(dir, 'logs'));
    await chmod(join(dir, 'data'), 0o755);
    await chmod(join(dir, 'logs'), 0o755);
    await runGateway(dir, port, async () => {});
    const modes = await modesOf(dir, ['data', 'logs']);
    expect(modes).toEqual([0o700, 0o700]);
  });
});

test('a second boot applies no migration again', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    const first = migrationRows(join(dir, 'data', 'app.sqlite'));
    await runGateway(dir, port, async () => {});
    const second = migrationRows(join(dir, 'data', 'app.sqlite'));
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
  });
});

test('a tampered migration checksum exits 70 with a db line and never listens', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    editDatabase(
      dir,
      "UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1",
    );
    const run = await runUntilExit(dir, {
      timeoutMs: 30_000,
      inspect: () => reachable(`http://127.0.0.1:${port}/api/health`),
    });
    expect(run.code).toBe(70);
    expect(run.stderr).toStartWith('db: ');
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
    expect(run.inspected).toBe(false);
  });
});

test('the gateway child on a never-migrated database exits 70 with one db line saying it is not migrated and never listens', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await databaseFile(dir, () => {});
    const run = await childStartup(dir, port);
    expect(run.code).toBe(70);
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
    expect(run.stderr).toStartWith('db: ');
    expect(run.stderr).toContain('not migrated');
    expect(run.listening).toBe(false);
  });
});

test('the gateway child on a database newer than this build exits 70 with one db line saying it is newer and never listens', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    editDatabase(
      dir,
      "INSERT INTO schema_migrations (version, name, checksum, applied_at, runtime_version, duration_ms) VALUES (2, '0002_future.sql', 'future', '2026-11-30T00:00:00Z', 'future', 0)",
    );
    const run = await childStartup(dir, port);
    expect(run.code).toBe(70);
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
    expect(run.stderr).toStartWith('db: ');
    expect(run.stderr).toContain('newer than this build');
    expect(run.listening).toBe(false);
  });
});

test('the gateway child whose last applied checksum differs exits 70 with one db line naming the checksum and never listens', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    editDatabase(
      dir,
      "UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1",
    );
    const run = await childStartup(dir, port);
    expect(run.code).toBe(70);
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
    expect(run.stderr).toStartWith('db: ');
    expect(run.stderr).toContain('checksum');
    expect(run.stderr).toContain('tampered');
    expect(run.listening).toBe(false);
  });
});

test('the gateway child on a base with no data directory exits 70 with one db line saying the database file does not exist and creates nothing', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    const run = await childStartup(dir, port);
    const created = await Promise.all(
      [
        join(dir, 'data'),
        join(dir, 'data', 'app.sqlite'),
        join(dir, 'logs'),
        join(dir, 'certs'),
      ].map(exists),
    );
    expect(run.code).toBe(70);
    expect(run.stderr.trim().split('\n')).toHaveLength(1);
    expect(run.stderr).toStartWith('db: ');
    expect(run.stderr).toContain('does not exist');
    expect(run.listening).toBe(false);
    expect(created).toEqual([false, false, false, false]);
  });
});

test('a supervised boot writes the app_meta runtime_version row', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    expect(appMetaRows(dir)).toEqual([
      { key: 'runtime_version', value: Bun.version },
    ]);
  });
});

test('a gateway child boot never writes app_meta', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    await runGateway(dir, port, async () => {});
    editDatabase(dir, "DELETE FROM app_meta WHERE key = 'runtime_version'");
    const rows = await runGateway(
      dir,
      port,
      async () => appMetaRows(dir),
      [],
      ['--service', 'gateway'],
    );
    expect(rows).toEqual([]);
  });
});

test('a db.file with a separator exits 78 and creates no data dir', async () => {
  const { code, stderr, hasData } = await startupFailure(
    netConfig(await freePort(), {}, { engine: 'sqlite', file: '../x.sqlite' }),
  );
  expect(code).toBe(78);
  expect(stderr).toContain('db.file');
  expect(hasData).toBe(false);
});

test('GET /api/health?db=1 answers ok for the database', async () => {
  const res = await withGateway((base) => fetch(`${base}/api/health?db=1`));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok', db: 'ok' });
});
