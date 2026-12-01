import { isIP } from 'node:net';

export const HOST_NAME_PATTERN = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;

export interface WantedNames {
  readonly dnsNames: string[];
  readonly ipAddresses: string[];
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function wantedNames(hostname: string, extraNames: readonly string[]): WantedNames {
  const dns = new Set<string>(['localhost']);
  const ips = new Set<string>(['127.0.0.1', '::1']);
  if (HOST_NAME_PATTERN.test(hostname)) dns.add(hostname.toLowerCase());
  for (const name of extraNames) {
    if (isIP(name) !== 0) ips.add(name.toLowerCase());
    else dns.add(name.toLowerCase());
  }
  return { dnsNames: sortedUnique(dns), ipAddresses: sortedUnique(ips) };
}
