import type { CertMaterial } from './cert-files.types.js';
import { DAY_MS } from './oids.js';

const CA_WARNING_DAYS = 90;

export function caExpiryWarning(
  material: CertMaterial,
  now = new Date(),
): string | undefined {
  const left = new Date(material.caValidTo).getTime() - now.getTime();
  if (left > CA_WARNING_DAYS * DAY_MS) return undefined;
  return `tls: CA expires on ${material.caValidTo} (${Math.floor(left / DAY_MS)} days left); plan the CA rotation`;
}
