import { derBoolean, derOctetString, derSequence } from './der.js';
import {
  CLOCK_SKEW_MS,
  KEY_USAGE_CERT_SIGN_AND_CRL_SIGN,
  OID_BASIC_CONSTRAINTS,
  OID_SUBJECT_KEY_IDENTIFIER,
} from './oids.js';
import type { CreateCaInput, PemPair } from './x509.types.js';
import {
  buildCertificate,
  commonNameDer,
  derToPem,
  exportPrivateKeyPem,
  extension,
  generateKeyPair,
  keyIdentifier,
  keyUsageExtension,
} from './x509-builders.js';

export function createCa(input: CreateCaInput): PemPair {
  const { commonName, years, now } = input;
  const { publicKey, privateKey } = generateKeyPair();
  const notAfter = new Date(now);
  notAfter.setUTCFullYear(notAfter.getUTCFullYear() + years);
  const name = commonNameDer(commonName);
  const der = buildCertificate({
    subjectCommonName: commonName,
    issuerName: name,
    subjectPublicKey: publicKey,
    signingKey: privateKey,
    notBefore: new Date(now.getTime() - CLOCK_SKEW_MS),
    notAfter,
    extensions: [
      extension(OID_BASIC_CONSTRAINTS, true, derSequence(derBoolean(true))),
      keyUsageExtension(KEY_USAGE_CERT_SIGN_AND_CRL_SIGN),
      extension(
        OID_SUBJECT_KEY_IDENTIFIER,
        false,
        derOctetString(keyIdentifier(publicKey)),
      ),
    ],
  });
  return {
    certPem: derToPem('CERTIFICATE', der),
    keyPem: exportPrivateKeyPem(privateKey),
  };
}
