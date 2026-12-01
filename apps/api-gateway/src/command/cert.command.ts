import { baseDir, loadConfig } from '@lan-solution-template/config';
import {
  type CertMaterial,
  caExpiryWarning,
  ensureCerts,
} from '@lan-solution-template/tls';

export class CertCommand {
  generateCerts(): void {
    const config = loadConfig();
    const certs = ensureCerts(baseDir(), config.tls.extraNames);
    process.stdout.write(
      `${JSON.stringify({ caSha256: certs.caSha256, caCertPath: certs.files.caCert, trustCommandMacos: this.trustCommand(certs.files.caCert) })}\n`,
    );
  }

  reportCerts(certs: CertMaterial): void {
    for (const notice of certs.notices) process.stderr.write(`tls: ${notice}\n`);
    const warning = caExpiryWarning(certs);
    if (warning !== undefined) process.stderr.write(`${warning}\n`);
  }

  private trustCommand(caCertPath: string): string {
    const quoted = `'${caCertPath.replaceAll("'", `'\\''`)}'`;
    return `security add-trusted-cert -r trustRoot -p ssl -k "$HOME/Library/Keychains/login.keychain-db" ${quoted}`;
  }
}
