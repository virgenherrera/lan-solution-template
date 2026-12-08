import { z } from 'zod';

const plainFileName = z
  .string()
  .min(1)
  .refine(
    (name) => !/[/\\\0]/.test(name) && name !== '.' && name !== '..',
    'must be a plain file name without separators',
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
