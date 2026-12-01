import { X509Certificate } from 'node:crypto';
import { DAY_MS } from './oids.js';
import type { ReissueDecision } from './x509.types.js';
import { certificateNames, nameKey } from './x509-names.js';

export function needsReissue(
  certPem: string,
  wantedNames: readonly string[],
  now: Date,
  renewBeforeDays: number,
  caNotAfter?: Date,
): ReissueDecision {
  const parsed = { certPem, wantedNames, now, renewBeforeDays };
  const certificate = new X509Certificate(parsed.certPem);
  const reasons: string[] = [];

  const present = new Set(certificateNames(certificate).map(nameKey));
  const wanted = new Set(parsed.wantedNames.map(nameKey));
  for (const name of parsed.wantedNames) {
    if (!present.has(nameKey(name))) reasons.push(`missing name: ${name}`);
  }
  for (const name of certificateNames(certificate)) {
    if (!wanted.has(nameKey(name))) reasons.push(`unexpected name: ${name}`);
  }

  const notBefore = new Date(certificate.validFrom);
  const notAfter = new Date(certificate.validTo);
  if (parsed.now < notBefore) {
    reasons.push('not valid yet');
  } else if (parsed.now >= notAfter) {
    reasons.push('expired');
  } else if (
    notAfter.getTime() - parsed.now.getTime() <=
      parsed.renewBeforeDays * DAY_MS &&
    notAfter.getTime() !== caNotAfter?.getTime()
  ) {
    reasons.push(`expires within ${parsed.renewBeforeDays} days`);
  }

  return { reissue: reasons.length > 0, reasons };
}
