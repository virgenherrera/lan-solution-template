import { createHash } from 'node:crypto';
import { SEED } from './seeded.js';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const EPOCH_MS = 1_767_225_600_000;

export function encodeUlid(time: number, random: Uint8Array): string {
  if (random.length !== 10)
    throw new Error('ulid random part must be 10 bytes');
  let value = BigInt(time) << 80n;
  for (const byte of random) value = (value << 8n) | BigInt(byte);
  let out = '';
  for (let i = 0; i < 26; i++) {
    out = CROCKFORD[Number(value & 31n)] + out;
    value >>= 5n;
  }
  return out;
}

export function ulidAt(index: number): string {
  const random = createHash('sha256')
    .update(`${SEED}|ulid|${index}`)
    .digest()
    .subarray(0, 10);
  return encodeUlid(EPOCH_MS + index, random);
}
