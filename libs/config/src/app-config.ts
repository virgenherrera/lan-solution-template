import { isIP } from 'node:net';
import { z } from 'zod';
import { HOST_NAME_PATTERN } from '@lan-solution-template/tls';

const plainFileName = z
  .string()
  .min(1)
  .refine(
    (name) => !/[/\\\0]/.test(name) && name !== '.' && name !== '..',
    'must be a plain file name without separators',
  );

// An IPv6 zone id (fe80::1%eth0) cannot be encoded in a certificate SAN: rejected here, before any certificate work.
const sanName = z
  .string()
  .refine((name) => !name.includes('%'), 'must not contain an IPv6 zone id (%)')
  .refine(
    (name) => isIP(name) !== 0 || HOST_NAME_PATTERN.test(name),
    'must be a DNS name or an IP literal',
  );

const positiveMs = z.int().min(1).max(86_400_000);

export const configSchema = z.strictObject({
  net: z
    .strictObject({
      bind: z.union([z.ipv4(), z.ipv6()]),
      httpPort: z.int().min(1).max(65535),
      httpsPort: z.int().min(1).max(65535),
    })
    .refine((net) => net.httpPort !== net.httpsPort, {
      path: ['httpsPort'],
      message: 'must differ from httpPort',
    }),
  tls: z.strictObject({ extraNames: z.array(sanName) }),
  db: z.discriminatedUnion('engine', [
    z.strictObject({ engine: z.literal('sqlite'), file: plainFileName }),
    z.strictObject({
      engine: z.literal('pg'),
      host: sanName,
      port: z.int().min(1).max(65535),
      database: z.string().min(1),
      user: z.string().min(1),
      passwordFile: plainFileName,
      // Absent or false: plain connection. True: TLS, server certificate verified against the system CAs.
      ssl: z.boolean().optional(),
    }),
  ]),
  supervisor: z.strictObject({
    readyTimeoutMs: positiveMs,
    restartBackoffBaseMs: positiveMs,
    restartWindowMs: positiveMs,
    maxRestarts: z.int().min(0).max(1000),
    stableResetMs: positiveMs,
    stopGraceMs: positiveMs,
    certCheckIntervalMs: positiveMs,
  }),
});

export type ConfigData = z.infer<typeof configSchema>;
