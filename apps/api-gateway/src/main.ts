import { NestFactory } from '@nestjs/core';
import { AppConfig } from './config/app-config.js';
import { baseDir } from './config/base-dir.js';
import { loadConfig } from './config/load-config.js';
import { openDatabase } from './db/open-database.js';
import { RootModule } from './root.module.js';
import { type CertMaterial, ensureCerts } from './tls/certs.js';
import { createRedirectServer } from './tls/http-redirect.js';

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

// Boot order: config, dirs, adapter, migrations, schema gate, app_meta upsert, certs, then listen (HTTPS gateway + HTTP redirect).
async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(baseDir(), config.db);
  const certs = certsOrExit(config.tls.extraNames);
  const app = await NestFactory.create(RootModule.register(config, db), {
    httpsOptions: { key: certs.leafKeyPem, cert: certs.leafCertPem },
  });
  const { net } = app.get(AppConfig);
  await app.listen(net.httpsPort, net.bind);
  createRedirectServer(certs.names, net.httpsPort).listen(net.httpPort, net.bind);
}

if (process.argv.slice(2).includes('--generate-certs')) generateCerts();
else await bootstrap();
