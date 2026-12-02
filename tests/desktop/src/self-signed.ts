import { generateKeyPairSync, sign } from 'node:crypto';

// Test-only (same helper as tests/api-gateway/src/self-signed.ts, with isCa to build a non-CA certificate): a self-signed ECDSA P-256 certificate for 127.0.0.1 and localhost, built from node:crypto primitives.
// The gateway never creates certificates; the tests that need files to configure make them here.

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const length =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};

const oid = (...bytes: number[]) => der(0x06, Buffer.from(bytes));
const ecdsaSha256 = der(
  0x30,
  oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02),
);
const name = der(
  0x30,
  der(
    0x31,
    der(0x30, oid(0x55, 0x04, 0x03), der(0x0c, Buffer.from('gateway-e2e'))),
  ),
);
const utcTime = (date: Date) =>
  der(
    0x17,
    Buffer.from(`${date.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`),
  );
const extension = (id: Buffer, value: Buffer) =>
  der(0x30, id, der(0x04, value));

export function selfSigned(isCa = true): { keyPem: string; certPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const now = Date.now();
  const tbs = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1])),
    ecdsaSha256,
    name,
    der(
      0x30,
      utcTime(new Date(now - 60_000)),
      utcTime(new Date(now + 86_400_000)),
    ),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(
      0xa3,
      der(
        0x30,
        extension(
          oid(0x55, 0x1d, 0x13),
          der(0x30, ...(isCa ? [der(0x01, Buffer.from([0xff]))] : [])),
        ),
        extension(
          oid(0x55, 0x1d, 0x11),
          der(
            0x30,
            der(0x87, Buffer.from([127, 0, 0, 1])),
            der(0x82, Buffer.from('localhost')),
          ),
        ),
      ),
    ),
  );
  const signature = sign('sha256', tbs, privateKey);
  const cert = der(
    0x30,
    tbs,
    ecdsaSha256,
    der(0x03, Buffer.concat([Buffer.from([0]), signature])),
  );
  const pem = (label: string, data: Buffer) =>
    `-----BEGIN ${label}-----\n${data.toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END ${label}-----\n`;
  return {
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certPem: pem('CERTIFICATE', cert),
  };
}
