import { X509Certificate, createPrivateKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { CertFiles } from './cert-files.types.js';
import { needsReissue } from './needs-reissue.js';

const RENEW_BEFORE_DAYS = 30;

export function leafIsUsable(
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
