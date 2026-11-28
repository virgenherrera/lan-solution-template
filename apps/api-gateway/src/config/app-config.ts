import { z } from 'zod';

export const configSchema = z.strictObject({
  net: z.strictObject({
    bind: z.union([z.ipv4(), z.ipv6()]),
    httpPort: z.int().min(1).max(65535),
  }),
});

export type ConfigData = z.infer<typeof configSchema>;

// Injection token and type of the validated, frozen configuration.
export abstract class AppConfig {
  abstract readonly net: Readonly<ConfigData['net']>;
}
