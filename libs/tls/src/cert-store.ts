import { X509Certificate, createHash, createPrivateKey, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { CertFiles, CertMaterial } from './cert-files.types.js';
import { certificateNames } from './x509-names.js';

const CERT_FILE_MODE = 0o644;
const KEY_FILE_MODE = 0o600;

export function writeAtomic(path: string, data: string, mode: number): void {
  const tmp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  writeFileSync(tmp, data, { mode, flag: 'wx' });
  if (process.platform !== 'win32') chmodSync(tmp, mode);
  renameSync(tmp, path);
}

export function writeKeyFile(path: string, pem: string): void {
  writeAtomic(path, pem, KEY_FILE_MODE);
}

export function writeCertFile(path: string, pem: string): void {
  writeAtomic(path, pem, CERT_FILE_MODE);
}

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(dir, 0o700);
}

export function readMaterial(files: CertFiles, notices: string[] = []): CertMaterial {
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
