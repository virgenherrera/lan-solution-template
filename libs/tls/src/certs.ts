import {
  X509Certificate,
  createHash,
  createPrivateKey,
  randomBytes,
} from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { hostname as machineHostname } from 'node:os';
import { join } from 'node:path';
import { wantedNames } from './names.js';
import { certificateNames, createCa, issueLeaf, needsReissue } from './x509.js';

const CA_YEARS = 10;
const LEAF_DAYS = 397;
const RENEW_BEFORE_DAYS = 30;
const DAY_MS = 86_400_000;
// The CA warning starts this many days before the CA expires.
const CA_WARNING_DAYS = 90;

// Any failure to create or load the certificate material. Its message is one line of plain text.
export class CertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CertError';
  }
}

export interface CertFiles {
  readonly dir: string;
  readonly caCert: string;
  readonly caKey: string;
  readonly leafCert: string;
  readonly leafKey: string;
}

export interface CertMaterial {
  readonly files: CertFiles;
  readonly leafCertPem: string;
  readonly leafKeyPem: string;
  // SAN entries of the leaf (DNS names and IP literals).
  readonly names: string[];
  // Lowercase hex SHA-256 of the DER of the CA certificate.
  readonly caSha256: string;
  // notAfter of the CA certificate, as Node prints it (the same text the CA errors use).
  readonly caValidTo: string;
  // Lines the boot must print on stderr (a recovered orphan CA key). Empty when nothing was recovered.
  readonly notices: string[];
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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function leafIsUsable(
  files: CertFiles,
  ca: X509Certificate,
  names: readonly string[],
  now: Date,
): boolean {
  if (!existsSync(files.leafCert) || !existsSync(files.leafKey)) return false;
  try {
    const leafPem = readFileSync(files.leafCert, 'utf8');
    const leaf = new X509Certificate(leafPem);
    const key = createPrivateKey(readFileSync(files.leafKey, 'utf8'));
    return (
      leaf.checkIssued(ca) &&
      leaf.verify(ca.publicKey) &&
      leaf.checkPrivateKey(key) &&
      !needsReissue(
        leafPem,
        names,
        now,
        RENEW_BEFORE_DAYS,
        new Date(ca.validTo),
      ).reissue
    );
  } catch {
    return false;
  }
}

// The public material and the leaf key. The CA key is never opened here.
function readMaterial(files: CertFiles, notices: string[] = []): CertMaterial {
  const leafCertPem = readFileSync(files.leafCert, 'utf8');
  const leafKeyPem = readFileSync(files.leafKey, 'utf8');
  const leaf = new X509Certificate(leafCertPem);
  if (!leaf.checkPrivateKey(createPrivateKey(leafKeyPem))) {
    throw new Error('the leaf key does not match the leaf certificate');
  }
  const ca = new X509Certificate(readFileSync(files.caCert, 'utf8'));
  return {
    files,
    leafCertPem,
    leafKeyPem,
    names: certificateNames(leaf),
    caSha256: createHash('sha256').update(ca.raw).digest('hex'),
    caValidTo: ca.validTo,
    notices,
  };
}

// Gateway child: reads ca.crt, leaf.crt and leaf.key only and never opens the CA key. The supervisor boot creates them first (ensureCerts).
export function loadCerts(base: string): CertMaterial {
  const files = certFiles(base);
  try {
    return readMaterial(files);
  } catch (error) {
    throw new CertError(
      `cannot load the certificates from ${files.dir}: ${messageOf(error)}`,
    );
  }
}

// The CA warning line when the CA expires within 90 days of `now`, else undefined. Same text on every call for the same CA and day count.
export function caExpiryWarning(
  material: CertMaterial,
  now = new Date(),
): string | undefined {
  const left = new Date(material.caValidTo).getTime() - now.getTime();
  if (left > CA_WARNING_DAYS * DAY_MS) return undefined;
  return `tls: CA expires on ${material.caValidTo} (${Math.floor(left / DAY_MS)} days left); plan the CA rotation`;
}

// Creates <base>/certs and what is missing in it. The CA is created only when both of its files are absent and is never replaced;
// the leaf is reissued when absent, broken, foreign, mismatched with its key, near expiry or with a SAN that differs from the wanted names.
// Used only by the supervisor boot and --generate-certs: the gateway child never calls it.
export function ensureCerts(
  base: string,
  extraNames: readonly string[],
  now = new Date(),
): CertMaterial {
  const files = certFiles(base);
  try {
    ensureDir(files.dir);

    const hasCert = existsSync(files.caCert);
    const hasKey = existsSync(files.caKey);
    // An orphan CA private key (a run stopped after writing it) was never trusted by anyone: a new pair replaces it.
    // A CA certificate without its private key cannot be recovered, so it is never replaced automatically.
    const notices: string[] = [];
    if (hasCert && !hasKey) {
      throw new CertError(
        `the CA private key ${files.caKey} is missing, so the CA certificate ${files.caCert} cannot be recovered; move the certificate out of ${files.dir} to create a new CA`,
      );
    }
    if (!hasCert) {
      if (hasKey)
        notices.push(
          'orphan CA private key without a CA certificate: created a new CA pair',
        );
      const created = createCa({
        commonName: 'LAN Solution Private CA',
        years: CA_YEARS,
        now,
      });
      writeAtomic(files.caKey, created.keyPem, 0o600);
      writeAtomic(files.caCert, created.certPem, 0o644);
    }

    let ca: X509Certificate;
    try {
      ca = new X509Certificate(readFileSync(files.caCert, 'utf8'));
      if (
        !ca.ca ||
        !ca.checkPrivateKey(createPrivateKey(readFileSync(files.caKey, 'utf8')))
      ) {
        throw new Error('not a CA or key mismatch');
      }
    } catch (error) {
      throw new CertError(
        `CA unreadable or inconsistent in ${files.dir}: ${messageOf(error)}`,
      );
    }
    if (now >= new Date(ca.validTo)) {
      throw new CertError(
        `CA expired on ${ca.validTo} (${files.caCert}); it is never replaced automatically: move ca.crt and ca.key out of ${files.dir} to create a new CA, then trust the new one`,
      );
    }

    const wanted = wantedNames(machineHostname(), extraNames);
    const all = [...wanted.dnsNames, ...wanted.ipAddresses];
    if (!leafIsUsable(files, ca, all, now)) {
      const leaf = issueLeaf({
        ca: {
          certPem: readFileSync(files.caCert, 'utf8'),
          keyPem: readFileSync(files.caKey, 'utf8'),
        },
        commonName: 'LAN Solution Gateway',
        dnsNames: wanted.dnsNames,
        ipAddresses: wanted.ipAddresses,
        days: LEAF_DAYS,
        now,
      });
      writeAtomic(files.leafKey, leaf.keyPem, 0o600);
      writeAtomic(files.leafCert, leaf.certPem, 0o644);
    }

    return readMaterial(files, notices);
  } catch (error) {
    if (error instanceof CertError) throw error;
    throw new CertError(messageOf(error));
  }
}
