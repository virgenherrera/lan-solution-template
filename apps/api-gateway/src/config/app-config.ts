import { z } from 'zod';

const plainFileName = z
  .string()
  .min(1)
  .refine((name) => !/[/\\\0]/.test(name) && name !== '.' && name !== '..', 'must be a plain file name without separators');

export const configSchema = z.strictObject({
  net: z.strictObject({
    bind: z.union([z.ipv4(), z.ipv6()]),
    httpPort: z.int().min(1).max(65535),
  }),
  db: z.discriminatedUnion('engine', [z.strictObject({ engine: z.literal('sqlite'), file: plainFileName })]),
});

export type ConfigData = z.infer<typeof configSchema>;

// Injection token and type of the validated, frozen configuration.
export abstract class AppConfig {
  abstract readonly net: Readonly<ConfigData['net']>;
  abstract readonly db: Readonly<ConfigData['db']>;
}
