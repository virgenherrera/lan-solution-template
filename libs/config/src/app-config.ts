import { isIP } from 'node:net';
import { z } from 'zod';

const HOST_NAME_PATTERN =
  /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;

const plainFileName = z
  .string()
  .min(1)
  .refine(
    (name) => !/[/\\\0]/.test(name) && name !== '.' && name !== '..',
    'must be a plain file name without separators',
  );

const sanName = z
  .string()
  .refine((name) => !name.includes('%'), 'must not contain an IPv6 zone id (%)')
  .refine(
    (name) => isIP(name) !== 0 || HOST_NAME_PATTERN.test(name),
    'must be a DNS name or an IP literal',
  );

const positiveMs = z.int().min(1).max(86_400_000);

export const configSchema = z.strictObject({
  net: z.strictObject({
    bind: z.union([z.ipv4(), z.ipv6()]),
    port: z.int().min(1).max(65535),
  }),
  tls: z
    .strictObject({ keyFile: plainFileName, certFile: plainFileName })
    .optional(),
  db: z.discriminatedUnion('engine', [
    z.strictObject({ engine: z.literal('sqlite'), file: plainFileName }),
    z.strictObject({
      engine: z.literal('pg'),
      host: sanName,
      port: z.int().min(1).max(65535),
      database: z.string().min(1),
      user: z.string().min(1),
      passwordFile: plainFileName,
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
  }),
});

export type ConfigData = z.infer<typeof configSchema>;
