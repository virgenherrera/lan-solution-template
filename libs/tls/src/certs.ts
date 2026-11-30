import { X509Certificate, createHash, createPrivateKey, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname as machineHostname } from 'node:os';
import { join } from 'node:path';
import { wantedNames } from './names.js';
import { certificateNames, createCa, issueLeaf, needsReissue } from './x509.js';

const CA_YEARS = 10;
const LEAF_DAYS = 397;
const RENEW_BEFORE_DAYS = 30;

export interface CertFiles {
  readonly dir: string;
  readonly caCert: string;
  readonly caKey: string;
  readonly leafCert: string;
  readonly leafKey: string;
}

export interface CertMaterial {
  readonly files: CertFiles;
  readonly caCertPem: string;
  readonly leafCertPem: string;
  readonly leafKeyPem: string;
  // SAN entries of the leaf (DNS names and IP literals).
  readonly names: string[];
  // Lowercase hex SHA-256 of the DER of the CA certificate.
  readonly caSha256: string;
}

export function certFiles(base: string): CertFiles {
  const dir = join(base, 'certs');
  return {
    dir,
    caCert: join(dir, 'ca.crt'),
    caKey: join(dir, 'ca.key'),
    leafCert: join(dir, 'leaf.crt'),
    leafKey: join(dir, 'leaf.key'),
  };
}

// Writes next to the target under an unpredictable name (exclusive create), then renames over it.
function writeAtomic(path: string, data: string, mode: number): void {
  const tmp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  writeFileSync(tmp, data, { mode, flag: 'wx' });
  if (process.platform !== 'win32') chmodSync(tmp, mode);
  renameSync(tmp, path);
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(dir, 0o700);
}

function leafIsUsable(files: CertFiles, ca: X509Certificate, names: readonly string[], now: Date): boolean {
  if (!existsSync(files.leafCert) || !existsSync(files.leafKey)) return false;
  try {
    const leafPem = readFileSync(files.leafCert, 'utf8');
    const leaf = new X509Certificate(leafPem);
    const key = createPrivateKey(readFileSync(files.leafKey, 'utf8'));
    return (
      leaf.checkIssued(ca) &&
      leaf.verify(ca.publicKey) &&
      leaf.checkPrivateKey(key) &&
      !needsReissue(leafPem, names, now, RENEW_BEFORE_DAYS).reissue
    );
  } catch {
    return false;
  }
}

// Creates <base>/certs and what is missing in it. The CA is created only when both of its files are absent and is never replaced;
// the leaf is reissued when absent, broken, foreign, mismatched with its key, near expiry or with a SAN that differs from the wanted names.
export function ensureCerts(base: string, extraNames: readonly string[], now = new Date()): CertMaterial {
  const files = certFiles(base);
  ensureDir(files.dir);

  const hasCert = existsSync(files.caCert);
  const hasKey = existsSync(files.caKey);
  if (hasCert !== hasKey) {
    throw new Error(`CA incomplete: only one of ${files.caCert} and ${files.caKey} exists; restore it or remove both to start a new CA`);
  }
  if (!hasCert) {
    const ca = createCa({ commonName: 'LAN Solution Private CA', years: CA_YEARS, now });
    writeAtomic(files.caKey, ca.keyPem, 0o600);
    writeAtomic(files.caCert, ca.certPem, 0o644);
  }

  const caCertPem = readFileSync(files.caCert, 'utf8');
  const caKeyPem = readFileSync(files.caKey, 'utf8');
  let ca: X509Certificate;
  try {
    ca = new X509Certificate(caCertPem);
    if (!ca.ca || !ca.checkPrivateKey(createPrivateKey(caKeyPem))) throw new Error('not a CA or key mismatch');
  } catch (error) {
    throw new Error(`CA unreadable or inconsistent in ${files.dir}: ${(error as Error).message}`);
  }

  const wanted = wantedNames(machineHostname(), extraNames);
  const all = [...wanted.dnsNames, ...wanted.ipAddresses];
  if (!leafIsUsable(files, ca, all, now)) {
    const leaf = issueLeaf({
      ca: { certPem: caCertPem, keyPem: caKeyPem },
      commonName: 'LAN Solution Gateway',
      dnsNames: wanted.dnsNames,
      ipAddresses: wanted.ipAddresses,
      days: LEAF_DAYS,
      now,
    });
    writeAtomic(files.leafKey, leaf.keyPem, 0o600);
    writeAtomic(files.leafCert, leaf.certPem, 0o644);
  }

  const leafCertPem = readFileSync(files.leafCert, 'utf8');
  return {
    files,
    caCertPem,
    leafCertPem,
    leafKeyPem: readFileSync(files.leafKey, 'utf8'),
    names: certificateNames(new X509Certificate(leafCertPem)),
    caSha256: createHash('sha256').update(ca.raw).digest('hex'),
  };
}
