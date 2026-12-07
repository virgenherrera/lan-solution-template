import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { baseDir } from '@lan-solution-template/config';
import { Injectable } from '@nestjs/common';

// A unix socket path is limited: 103 bytes on macOS (104 with the terminator), 107 on Linux.
export const SOCKET_PATH_MAX = 103;

@Injectable()
export class CtlSocketPath {
  // `<base>/ctl.sock`. When that is too long for a unix socket, a deterministic short path derived from the base dir:
  // `/tmp/lan-ctl-<first 12 hex of sha256(base)>.sock` (same base = same path, for the supervisor and for `ctl`).
  path(): string {
    const base = baseDir();
    const preferred = join(base, 'ctl.sock');
    if (Buffer.byteLength(preferred) <= SOCKET_PATH_MAX) return preferred;
    const digest = createHash('sha256').update(base).digest('hex').slice(0, 12);
    return `/tmp/lan-ctl-${digest}.sock`;
  }
}
