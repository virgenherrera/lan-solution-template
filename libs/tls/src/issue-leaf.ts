import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { derChildren, derContextPrimitive, derOid, derSequence } from './der.js';
import {
  CLOCK_SKEW_MS,
  DAY_MS,
  KEY_USAGE_DIGITAL_SIGNATURE,
  OID_AUTHORITY_KEY_IDENTIFIER,
  OID_BASIC_CONSTRAINTS,
  OID_EXT_KEY_USAGE,
  OID_SERVER_AUTH,
  TAG_AUTHORITY_KEY_ID,
} from './oids.js';
import type { IssueLeafInput, PemPair } from './x509.types.js';
import {
  buildCertificate,
  derToPem,
  exportPrivateKeyPem,
  extension,
  generateKeyPair,
  keyIdentifier,
  keyUsageExtension,
  subjectAltNameExtension,
} from './x509-builders.js';

export function issueLeaf(input: IssueLeafInput): PemPair {
  const parsed = input;
  if (parsed.dnsNames.length + parsed.ipAddresses.length === 0) {
    throw new Error(
      'A leaf certificate needs at least one DNS name or IP address',
    );
  }
  const caCertificate = new X509Certificate(parsed.ca.certPem);
  const caPrivateKey = createPrivateKey(parsed.ca.keyPem);
  const caPublicKey = createPublicKey(caPrivateKey);
  const certificateFields = derChildren(
    derChildren(caCertificate.raw)[0]?.value ?? Buffer.alloc(0),
  );
  const tbsChildren = derChildren(
    certificateFields[0]?.value ?? Buffer.alloc(0),
  );
  const subjectIndex = tbsChildren[0]?.tag === 0xa0 ? 5 : 4;
  const issuerName = tbsChildren[subjectIndex]?.raw;
  if (issuerName === undefined)
    throw new Error('The CA certificate has no subject');

  const caNotAfter = new Date(caCertificate.validTo);
  const wantedNotAfter = new Date(parsed.now.getTime() + parsed.days * DAY_MS);
  const notAfter =
    wantedNotAfter.getTime() < caNotAfter.getTime()
      ? wantedNotAfter
      : caNotAfter;
  const { publicKey, privateKey } = generateKeyPair();
  const der = buildCertificate({
    subjectCommonName: parsed.commonName,
    issuerName,
    subjectPublicKey: publicKey,
    signingKey: caPrivateKey,
    notBefore: new Date(parsed.now.getTime() - CLOCK_SKEW_MS),
    notAfter,
    extensions: [
      extension(OID_BASIC_CONSTRAINTS, true, derSequence()),
      keyUsageExtension(KEY_USAGE_DIGITAL_SIGNATURE),
      extension(OID_EXT_KEY_USAGE, false, derSequence(derOid(OID_SERVER_AUTH))),
      subjectAltNameExtension(
        [...new Set(parsed.dnsNames)],
        [...new Set(parsed.ipAddresses)],
      ),
      extension(
        OID_AUTHORITY_KEY_IDENTIFIER,
        false,
        derSequence(
          derContextPrimitive(TAG_AUTHORITY_KEY_ID, keyIdentifier(caPublicKey)),
        ),
      ),
    ],
  });
  return {
    certPem: derToPem('CERTIFICATE', der),
    keyPem: exportPrivateKeyPem(privateKey),
  };
}
