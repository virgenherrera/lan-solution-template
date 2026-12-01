import { X509Certificate, createPrivateKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { hostname as machineHostname } from 'node:os';
import { join } from 'node:path';
import { CertError } from './cert-error.js';
import type { CertFiles, CertMaterial } from './cert-files.types.js';
import {
  ensureDir,
  readMaterial,
  writeCertFile,
  writeKeyFile,
} from './cert-store.js';
import { leafIsUsable } from './leaf-policy.js';
import { wantedNames } from './names.js';
import { createCa } from './create-ca.js';
import { issueLeaf } from './issue-leaf.js';

const CA_YEARS = 10;
const LEAF_DAYS = 397;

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
      writeKeyFile(files.caKey, created.keyPem);
      writeCertFile(files.caCert, created.certPem);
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
      writeKeyFile(files.leafKey, leaf.keyPem);
      writeCertFile(files.leafCert, leaf.certPem);
    }

    return readMaterial(files, notices);
  } catch (error) {
    if (error instanceof CertError) throw error;
    throw new CertError(messageOf(error));
  }
}
