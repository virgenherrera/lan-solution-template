import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { ipToBytes } from './x509-builders.js';

export function nameKey(name: string): string {
  if (name.includes('%'))
    throw new Error(`an IPv6 zone id cannot be a certificate name: ${name}`);
  return isIP(name) !== 0
    ? `ip:${ipToBytes(name).toString('hex')}`
    : `dns:${name.toLowerCase()}`;
}

export function certificateNames(certificate: X509Certificate): string[] {
  return (certificate.subjectAltName ?? '')
    .split(', ')
    .map((entry) => entry.replace(/^(DNS|IP Address):/, ''))
    .filter((entry) => entry !== '');
}
