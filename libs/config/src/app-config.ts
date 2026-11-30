import { isIP } from 'node:net';
import { z } from 'zod';
import { HOST_NAME_PATTERN } from '@lan-solution-template/tls';

const plainFileName = z
  .string()
  .min(1)
  .refine((name) => !/[/\\\0]/.test(name) && name !== '.' && name !== '..', 'must be a plain file name without separators');

const sanName = z
  .string()
  .refine((name) => isIP(name) !== 0 || HOST_NAME_PATTERN.test(name), 'must be a DNS name or an IP literal');

const positiveMs = z.int().min(1).max(86_400_000);

export const configSchema = z.strictObject({
  net: z
    .strictObject({
      bind: z.union([z.ipv4(), z.ipv6()]),
      httpPort: z.int().min(1).max(65535),
      httpsPort: z.int().min(1).max(65535),
    })
    .refine((net) => net.httpPort !== net.httpsPort, { path: ['httpsPort'], message: 'must differ from httpPort' }),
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

// Injection token and type of the validated, frozen configuration.
export abstract class AppConfig {
  abstract readonly net: Readonly<ConfigData['net']>;
  abstract readonly tls: Readonly<ConfigData['tls']>;
  abstract readonly db: Readonly<ConfigData['db']>;
  abstract readonly supervisor: Readonly<ConfigData['supervisor']>;
}
