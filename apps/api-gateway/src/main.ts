import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppConfig } from '@lan-solution-template/config';
import { baseDir } from '@lan-solution-template/config';
import { loadConfig } from '@lan-solution-template/config';
import { openDatabase } from './db/open-database.js';
import { RootModule } from './root.module.js';
import { type CertMaterial, ensureCerts } from '@lan-solution-template/tls';
import { createRedirectServer } from '@lan-solution-template/tls';
import { runSupervisor } from './supervisor/supervisor.js';

function certsOrExit(extraNames: readonly string[]): CertMaterial {
  try {
    return ensureCerts(baseDir(), extraNames);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`tls: ${reason.replaceAll('\n', ' ')}\n`);
    process.exit(70);
  }
}

// --generate-certs: creates what is missing under <base>/certs, prints one JSON line, exits 0. No listener, no database.
function generateCerts(): void {
  const config = loadConfig();
  const certs = certsOrExit(config.tls.extraNames);
  const trust = `security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "${certs.files.caCert}"`;
  process.stdout.write(`${JSON.stringify({ caSha256: certs.caSha256, caCertPath: certs.files.caCert, trustCommandMacos: trust })}\n`);
}

// Gateway service (`--service gateway`): the HTTPS gateway plus the HTTP redirect, as a supervised child.
// Boot order: config, dirs, adapter, migrations, schema gate, app_meta upsert, certs, listen, then `{kind:'ready'}` over IPC.
async function gateway(): Promise<void> {
  let app: INestApplication | undefined;
  const shutdown = async (): Promise<void> => {
    await Promise.race([app?.close(), Bun.sleep(2000)]).catch(() => undefined);
    process.exit(0);
  };
  process.on('message', (message: { kind?: string } | null) => {
    if (message?.kind === 'shutdown') void shutdown();
  });
  process.on('disconnect', () => void shutdown());
  const config = loadConfig();
  const db = await openDatabase(baseDir(), config.db);
  const certs = certsOrExit(config.tls.extraNames);
  app = await NestFactory.create(RootModule.register(config, db), {
    httpsOptions: { key: certs.leafKeyPem, cert: certs.leafCertPem },
  });
  const { net } = app.get(AppConfig);
  await app.listen(net.httpsPort, net.bind);
  createRedirectServer(certs.names, net.httpsPort).listen(net.httpPort, net.bind);
  process.send?.({ kind: 'ready' });
}

// Default mode: config, dirs, certs, database, migrations, schema gate, then supervise the gateway child. Listens on nothing.
async function supervise(): Promise<void> {
  const config = loadConfig();
  await (await openDatabase(baseDir(), config.db)).close();
  certsOrExit(config.tls.extraNames);
  process.exit(await runSupervisor(config.supervisor));
}

const args = process.argv.slice(2);
if (args.length === 0) await supervise();
else if (args.length === 1 && args[0] === '--generate-certs') generateCerts();
else if (args.length === 2 && args[0] === '--service' && args[1] === 'gateway') await gateway();
else {
  process.stderr.write('usage: api-gateway [--generate-certs | --service gateway]\n');
  process.exit(2);
}
