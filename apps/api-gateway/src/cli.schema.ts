import { z } from 'zod';

export const cliSchema = z.union([
  z.tuple([]).transform(() => 'supervise' as const),
  z
    .tuple([z.literal('--generate-certs')])
    .transform(() => 'generate-certs' as const),
  z
    .tuple([z.literal('--service'), z.literal('gateway')])
    .transform(() => 'gateway' as const),
]);

export type CliCommand = z.infer<typeof cliSchema>;

export function parseCli(args: readonly string[]): CliCommand | undefined {
  const parsed = cliSchema.safeParse(args);
  return parsed.success ? parsed.data : undefined;
}
