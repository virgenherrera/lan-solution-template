import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { baseDir, loadConfig } from '@lan-solution-template/config';
import {
  type CertMaterial,
  caExpiryWarning,
  createRedirectServer,
  ensureCerts,
  loadCerts,
} from '@lan-solution-template/tls';
import { parseCli } from './cli.schema.js';
import { closeQuietly } from './db/close-quietly.js';
import { DbAdapter } from './db/db-adapter.js';
import { DbChildService } from './db/db-child.service.js';
import { DbMigrationService } from './db/db-migration.service.js';
import { parseIpcMessage } from './ipc.schema.js';
import { BootModule } from './process/boot.module.js';
import {
  bootFailureMessage,
  classifyBootFailure,
} from './process/boot-failure.policy.js';
import { EXIT_OK, EXIT_USAGE } from './process/exit-codes.js';
import { RootModule } from './root.module.js';
import { runSupervisor } from './supervisor/supervisor.js';

function fail(error: unknown): never {
  const { exitCode, prefix } = classifyBootFailure(error);
  process.stderr.write(`${prefix}: ${bootFailureMessage(error)}\n`);
  process.exit(exitCode);
}

function trustCommand(caCertPath: string): string {
  const quoted = `'${caCertPath.replaceAll("'", `'\\''`)}'`;
  return `security add-trusted-cert -r trustRoot -p ssl -k "$HOME/Library/Keychains/login.keychain-db" ${quoted}`;
}

function generateCerts(): void {
  const config = loadConfig();
  const certs = ensureCerts(baseDir(), config.tls.extraNames);
  process.stdout.write(
    `${JSON.stringify({ caSha256: certs.caSha256, caCertPath: certs.files.caCert, trustCommandMacos: trustCommand(certs.files.caCert) })}\n`,
  );
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      done();
    });
  });
}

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
    process.exit(EXIT_OK);
  };
  process.on('message', (message: unknown) => {
    if (parseIpcMessage(message)?.kind === 'shutdown') void shutdown();
  });
  process.on('disconnect', () => void shutdown());
  const config = loadConfig();
  const probe = await NestFactory.createApplicationContext(
    BootModule.forConfig(config),
    { logger: false },
  );
  const verified = await probe.get(DbChildService).openVerified();
  await closeQuietly(verified);
  await probe.close();
  const certs = loadCerts(baseDir());
  app = await NestFactory.create(RootModule.register(config), {
    httpsOptions: { key: certs.leafKeyPem, cert: certs.leafCertPem },
  });
  db = app.get(DbAdapter);
  await app.listen(config.net.httpsPort, config.net.bind);
  redirect = createRedirectServer(certs.names, config.net.httpsPort);
  await listen(redirect, config.net.httpPort, config.net.bind);
  process.send?.({ kind: 'ready' });
}

function reportCerts(certs: CertMaterial): void {
  for (const notice of certs.notices) process.stderr.write(`tls: ${notice}\n`);
  const warning = caExpiryWarning(certs);
  if (warning !== undefined) process.stderr.write(`${warning}\n`);
}

async function supervise(): Promise<void> {
  const config = loadConfig();
  const migrator = await NestFactory.createApplicationContext(
    BootModule.forConfig(config),
    { logger: false },
  );
  await migrator.get(DbMigrationService).migrate();
  await migrator.close();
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
    process.exit(EXIT_USAGE);
  }
} catch (error) {
  fail(error);
}
