import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from 'node:crypto';
import { isIPv4 } from 'node:net';
import {
  derBitString,
  derBoolean,
  derChildren,
  derContextConstructed,
  derContextPrimitive,
  derOctetString,
  derOid,
  derPositiveInteger,
  derSequence,
  derSet,
  derSmallInteger,
  derTime,
  derUtf8String,
} from './der.js';
import {
  GENERAL_NAME_DNS,
  GENERAL_NAME_IP,
  OID_COMMON_NAME,
  OID_ECDSA_SHA256,
  OID_KEY_USAGE,
  OID_SUBJECT_ALT_NAME,
  SERIAL_RANDOM_BYTES,
  TAG_EXTENSIONS,
  TAG_VERSION,
  X509_VERSION_3,
} from './oids.js';

interface BuildCertificateInput {
  readonly subjectCommonName: string;
  readonly issuerName: Buffer;
  readonly subjectPublicKey: KeyObject;
  readonly signingKey: KeyObject;
  readonly notBefore: Date;
  readonly notAfter: Date;
  readonly extensions: Buffer[];
}

export function derToPem(label: string, der: Buffer): string {
  const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export function commonNameDer(commonName: string): Buffer {
  return derSequence(
    derSet(derSequence(derOid(OID_COMMON_NAME), derUtf8String(commonName))),
  );
}

export function extension(oid: string, critical: boolean, value: Buffer): Buffer {
  return derSequence(
    derOid(oid),
    ...(critical ? [derBoolean(true)] : []),
    derOctetString(value),
  );
}

export function keyUsageExtension(usage: {
  byte: number;
  unusedBits: number;
}): Buffer {
  return extension(
    OID_KEY_USAGE,
    true,
    derBitString(Buffer.from([usage.byte]), usage.unusedBits),
  );
}

export function keyIdentifier(publicKey: KeyObject): Buffer {
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const algorithmAndKey = derChildren(
    derChildren(spki)[0]?.value ?? Buffer.alloc(0),
  );
  const bitString = algorithmAndKey[1]?.value ?? Buffer.alloc(0);
  return createHash('sha1').update(bitString.subarray(1)).digest();
}

export function newSerial(): Buffer {
  return derPositiveInteger(
    Buffer.concat([Buffer.from([1]), randomBytes(SERIAL_RANDOM_BYTES)]),
  );
}

export function buildCertificate(input: BuildCertificateInput): Buffer {
  const signatureAlgorithm = derSequence(derOid(OID_ECDSA_SHA256));
  const subjectPublicKeyInfo = input.subjectPublicKey.export({
    type: 'spki',
    format: 'der',
  });
  const toBeSigned = derSequence(
    derContextConstructed(TAG_VERSION, derSmallInteger(X509_VERSION_3)),
    newSerial(),
    signatureAlgorithm,
    input.issuerName,
    derSequence(derTime(input.notBefore), derTime(input.notAfter)),
    commonNameDer(input.subjectCommonName),
    subjectPublicKeyInfo,
    derContextConstructed(TAG_EXTENSIONS, derSequence(...input.extensions)),
  );
  const signature = sign('sha256', toBeSigned, {
    key: input.signingKey,
    dsaEncoding: 'der',
  });
  return derSequence(toBeSigned, signatureAlgorithm, derBitString(signature));
}

export function generateKeyPair(): { publicKey: KeyObject; privateKey: KeyObject } {
  return generateKeyPairSync('ec', { namedCurve: 'P-256' });
}

export function exportPrivateKeyPem(key: KeyObject): string {
  return key.export({ type: 'pkcs8', format: 'pem' }).toString();
}

export function ipToBytes(address: string): Buffer {
  if (isIPv4(address)) return Buffer.from(address.split('.').map(Number));
  const [head = '', tail] = address.split('::');
  const toGroups = (part: string): number[] => {
    if (part === '') return [];
    return part.split(':').flatMap((group) => {
      if (!group.includes('.')) return [parseInt(group, 16)];
      const [a = 0, b = 0, c = 0, d = 0] = group.split('.').map(Number);
      return [a * 256 + b, c * 256 + d];
    });
  };
  const headGroups = toGroups(head);
  const tailGroups = tail === undefined ? [] : toGroups(tail);
  const zeroCount = 8 - headGroups.length - tailGroups.length;
  const groups = [
    ...headGroups,
    ...new Array<number>(zeroCount).fill(0),
    ...tailGroups,
  ];
  const bytes = Buffer.alloc(16);
  groups.forEach((group, index) => bytes.writeUInt16BE(group, index * 2));
  return bytes;
}

export function subjectAltNameExtension(
  dnsNames: readonly string[],
  ipAddresses: readonly string[],
): Buffer {
  const entries = [
    ...dnsNames.map((name) =>
      derContextPrimitive(GENERAL_NAME_DNS, Buffer.from(name, 'ascii')),
    ),
    ...ipAddresses.map((address) =>
      derContextPrimitive(GENERAL_NAME_IP, ipToBytes(address)),
    ),
  ];
  return extension(OID_SUBJECT_ALT_NAME, false, derSequence(...entries));
}
