import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ConfigError,
  baseDir,
  loadConfig,
} from '@lan-solution-template/config';
import {
  CertError,
  type CertMaterial,
  caExpiryWarning,
  createRedirectServer,
  ensureCerts,
  loadCerts,
} from '@lan-solution-template/tls';
import { parseCli } from './cli.schema.js';
import type { DbAdapter } from './db/db-adapter.js';
import {
  DatabaseError,
  migrateDatabase,
  openDatabase,
} from './db/open-database.js';
import { parseIpcMessage } from './ipc.schema.js';
import { RootModule } from './root.module.js';
import { runSupervisor } from './supervisor/supervisor.js';

const oneLine = (text: string): string => text.replaceAll('\n', ' ');

// The only exit path of a failed boot: one stderr line, then the code the E2E suite pins (78 config, 70 db, tls or any other boot failure).
function fail(error: unknown): never {
  if (error instanceof ConfigError) {
    process.stderr.write(`config: ${error.path}: ${oneLine(error.reason)}\n`);
    process.exit(78);
  }
  if (error instanceof DatabaseError) {
    process.stderr.write(`db: ${oneLine(error.message)}\n`);
    process.exit(70);
  }
  const reason = error instanceof Error ? error.message : String(error);
  const prefix = error instanceof CertError ? 'tls' : 'gateway';
  process.stderr.write(`${prefix}: ${oneLine(reason)}\n`);
  process.exit(70);
}

// The trust command is for the user's shell: the path is single-quoted (spaces, quotes and `$` stay literal);
// `-p ssl` limits the trust to TLS server certificates.
function trustCommand(caCertPath: string): string {
  const quoted = `'${caCertPath.replaceAll("'", `'\\''`)}'`;
  return `security add-trusted-cert -r trustRoot -p ssl -k "$HOME/Library/Keychains/login.keychain-db" ${quoted}`;
}

// --generate-certs: creates what is missing under <base>/certs, prints one JSON line, exits 0. No listener, no database.
function generateCerts(): void {
  const config = loadConfig();
  const certs = ensureCerts(baseDir(), config.tls.extraNames);
  process.stdout.write(
    `${JSON.stringify({ caSha256: certs.caSha256, caCertPath: certs.files.caCert, trustCommandMacos: trustCommand(certs.files.caCert) })}\n`,
  );
}

// Resolves on `listening`, rejects on the first error (a busy port): the child then exits before `ready`.
function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      done();
    });
  });
}

// Gateway service (`--service gateway`): the HTTPS gateway plus the HTTP redirect, as a supervised child.
// Boot order: config, dirs, adapter, handshake (last applied migration and read-only schema gate; never migrates or writes app_meta), read certs, listen HTTPS, listen HTTP, then `{kind:'ready'}` over IPC.
// The supervisor migrated the database before it spawned this child (migrateDatabase). The child never reads the CA key: it loads the public material and the leaf key (loadCerts).
async function gateway(): Promise<void> {
  let app: INestApplication | undefined;
  let redirect: Server | undefined;
  let db: DbAdapter | undefined;
  const closeRedirect = (): Promise<void> =>
    new Promise((done) => {
      if (redirect === undefined || !redirect.listening) return done();
      redirect.close(() => done());
      redirect.closeAllConnections();
    });
  const shutdown = async (): Promise<void> => {
    await Promise.race([
      (async () => {
        await app?.close().catch(() => undefined);
        await closeRedirect();
        await db?.close().catch(() => undefined);
      })(),
      Bun.sleep(2000),
    ]);
    process.exit(0);
  };
  process.on('message', (message: unknown) => {
    if (parseIpcMessage(message)?.kind === 'shutdown') void shutdown();
  });
  process.on('disconnect', () => void shutdown());
  const config = loadConfig();
  db = await openDatabase(baseDir(), config.db);
  const certs = loadCerts(baseDir());
  app = await NestFactory.create(RootModule.register(db), {
    httpsOptions: { key: certs.leafKeyPem, cert: certs.leafCertPem },
  });
  await app.listen(config.net.httpsPort, config.net.bind);
  redirect = createRedirectServer(certs.names, config.net.httpsPort);
  await listen(redirect, config.net.httpPort, config.net.bind);
  process.send?.({ kind: 'ready' });
}

// Certificate lines on stderr: the recovery notices (boot only) and the CA warning (boot and every check).
function reportCerts(certs: CertMaterial): void {
  for (const notice of certs.notices) process.stderr.write(`tls: ${notice}\n`);
  const warning = caExpiryWarning(certs);
  if (warning !== undefined) process.stderr.write(`${warning}\n`);
}

// Default mode: config, dirs, database migrations, schema gate and app_meta (migrateDatabase), certs, then supervise the gateway child. Listens on nothing.
// Every supervisor.certCheckIntervalMs the certificate check runs again; a reissued leaf becomes a planned restart of the child.
async function supervise(): Promise<void> {
  const config = loadConfig();
  await migrateDatabase(baseDir(), config.db);
  const boot = ensureCerts(baseDir(), config.tls.extraNames);
  reportCerts(boot);
  let knownLeaf = boot.leafCertPem;
  const checkCerts = (): string | undefined => {
    const certs = ensureCerts(baseDir(), config.tls.extraNames);
    reportCerts(certs);
    if (certs.leafCertPem === knownLeaf) return undefined;
    knownLeaf = certs.leafCertPem;
    return 'leaf renewed';
  };
  process.exit(await runSupervisor(config.supervisor, checkCerts));
}

try {
  const command = parseCli(process.argv.slice(2));
  if (command === 'supervise') await supervise();
  else if (command === 'generate-certs') generateCerts();
  else if (command === 'gateway') await gateway();
  else {
    process.stderr.write(
      'usage: api-gateway [--generate-certs | --service gateway]\n',
    );
    process.exit(2);
  }
} catch (error) {
  fail(error);
}
