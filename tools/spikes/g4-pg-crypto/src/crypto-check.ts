// G4.1: node:crypto under Bun. Usage: crypto-check <outDir>
// Private keys stay in memory; only the public certificates are written (for `openssl verify`).
import { X509Certificate, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { wantedNames } from './tls/san.js';
import { createCa, issueLeaf, needsReissue } from './tls/x509.js';

const outDir = process.argv[2];
if (!outDir) throw new Error('usage: crypto-check <outDir>');
mkdirSync(outDir, { recursive: true });

const checks: Record<string, unknown> = {};
let failed = 0;
function check(name: string, fn: () => unknown): void {
  try {
    const value = fn();
    if (value === false) failed += 1;
    checks[name] = value;
  } catch (error) {
    failed += 1;
    checks[name] = `THROW ${(error as Error).name}: ${(error as Error).message}`;
  }
}

checks['runtime'] = {
  bun: process.versions['bun'] ?? null,
  node: process.versions.node,
  openssl: process.versions['openssl'] ?? null,
  boringssl: process.versions['boringssl'] ?? null,
  execPath: process.execPath,
};

// P-256 keygen + sign with DER encoding, independent of the certificate code.
const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
check('keygen.type', () => `${pair.privateKey.asymmetricKeyType}/${JSON.stringify(pair.privateKey.asymmetricKeyDetails)}`);
check('keygen.isP256', () => pair.privateKey.asymmetricKeyDetails?.namedCurve === 'prime256v1');
check('keygen.pkcs8PemExport', () => pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().startsWith('-----BEGIN PRIVATE KEY-----'));
const data = Buffer.from('g4.1 payload');
const derSig = sign('sha256', data, { key: pair.privateKey, dsaEncoding: 'der' });
const p1363Sig = sign('sha256', data, { key: pair.privateKey, dsaEncoding: 'ieee-p1363' });
check('sign.der.firstByteIsSequence0x30', () => derSig[0] === 0x30);
check('sign.der.length', () => derSig.length);
check('sign.der.lengthFieldConsistent', () => derSig[1] === derSig.length - 2);
check('sign.p1363.lengthIs64', () => p1363Sig.length === 64);
check('verify.der', () => verify('sha256', data, { key: pair.publicKey, dsaEncoding: 'der' }, derSig));
check('verify.der.tamperedRejected', () => verify('sha256', Buffer.from('other'), { key: pair.publicKey, dsaEncoding: 'der' }, derSig) === false);

// CA + leaf with the archived hand-written DER code.
const now = new Date();
const names = wantedNames({ hostname: hostname(), interfaces: networkInterfaces(), extraNames: ['g4.lan.test', 'fd00::42'] });
checks['san.wanted'] = names;
const ca = createCa({ commonName: 'G4 Spike CA', years: 10, now });
const leaf = issueLeaf({ ca, commonName: 'g4-leaf', dnsNames: names.dnsNames, ipAddresses: names.ipAddresses, days: 397, now });
const other = createCa({ commonName: 'Foreign CA', years: 1, now });
writeFileSync(join(outDir, 'ca.crt'), ca.certPem);
writeFileSync(join(outDir, 'leaf.crt'), leaf.certPem);
writeFileSync(join(outDir, 'foreign-ca.crt'), other.certPem);

const caCert = new X509Certificate(ca.certPem);
const leafCert = new X509Certificate(leaf.certPem);
const otherCert = new X509Certificate(other.certPem);
check('x509.ca.subject', () => caCert.subject);
check('x509.ca.ca==true', () => caCert.ca === true);
check('x509.leaf.ca==false', () => leafCert.ca === false);
check('x509.leaf.issuer', () => leafCert.issuer);
check('x509.leaf.serialNumber', () => leafCert.serialNumber);
check('x509.leaf.checkPrivateKey(leafKey)', () => leafCert.checkPrivateKey(createPrivateKey(leaf.keyPem)) === true);
check('x509.leaf.checkPrivateKey(caKey)==false', () => leafCert.checkPrivateKey(createPrivateKey(ca.keyPem)) === false);
check('x509.leaf.verify(caPublicKey)', () => leafCert.verify(caCert.publicKey) === true);
check('x509.leaf.verify(foreignKey)==false', () => leafCert.verify(otherCert.publicKey) === false);
check('x509.ca.verify(self)', () => caCert.verify(createPublicKey(createPrivateKey(ca.keyPem))) === true);
check('x509.leaf.checkIssued(ca)', () => leafCert.checkIssued(caCert) === true);
check('x509.leaf.fingerprint256', () => leafCert.fingerprint256);
check('x509.leaf.fingerprint256.format', () => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(leafCert.fingerprint256));
check('x509.ca.fingerprint256', () => caCert.fingerprint256);
check('x509.leaf.subjectAltName', () => leafCert.subjectAltName);
check('x509.leaf.subjectAltName.hasAllWanted', () => {
  const san = leafCert.subjectAltName ?? '';
  return names.dnsNames.every((n) => san.includes(`DNS:${n}`)) && san.includes('IP Address:127.0.0.1');
});
check('x509.leaf.validFrom', () => leafCert.validFrom);
check('x509.leaf.validTo', () => leafCert.validTo);
check('x509.leaf.validTo.parsesTo397d', () => Math.round((new Date(leafCert.validTo).getTime() - now.getTime()) / 86_400_000) === 397);
check('x509.leaf.validToDate', () => (leafCert as unknown as { validToDate?: Date }).validToDate?.toISOString() ?? 'undefined');
check('x509.leaf.checkHost(localhost)', () => leafCert.checkHost('localhost') ?? 'undefined');
check('x509.leaf.checkIP(127.0.0.1)', () => leafCert.checkIP('127.0.0.1') ?? 'undefined');
check('x509.leaf.keyUsage', () => (leafCert as unknown as { keyUsage?: string[] }).keyUsage ?? 'undefined');
// The archived reissue logic depends on the exact subjectAltName text format ("DNS:a, IP Address:1.2.3.4").
const allNames = [...names.dnsNames, ...names.ipAddresses];
check('needsReissue.sameNames', () => JSON.stringify(needsReissue(leaf.certPem, allNames, now, 30)));
check('needsReissue.sameNames.noReissue', () => needsReissue(leaf.certPem, allNames, now, 30).reissue === false);
check('needsReissue.extraWanted.reissue', () => needsReissue(leaf.certPem, [...allNames, 'new.lan.test'], now, 30).reissue === true);

console.log(JSON.stringify(checks, null, 1));
console.log(`G4.1 RESULT failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
