import { createHash } from 'node:crypto';

export const SEED = 42;

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function labelStream(label: string): () => number {
  const digest = createHash('sha256').update(`${SEED}|${label}`).digest();
  let state = digest.readUInt32LE(0) || 1;
  return () => {
    let x = state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state = x >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
}
