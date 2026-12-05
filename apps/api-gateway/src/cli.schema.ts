import { z } from 'zod';
import { CHILD_NAMES } from './supervisor/child-registry.js';

export const cliSchema = z.union([
  z.tuple([]).transform(() => 'supervise' as const),
  z
    .tuple([z.literal('--service'), z.enum(CHILD_NAMES)])
    .transform(([, name]) => name),
]);

export type CliCommand = z.infer<typeof cliSchema>;

export function parseCli(args: readonly string[]): CliCommand | undefined {
  const parsed = cliSchema.safeParse(args);
  return parsed.success ? parsed.data : undefined;
}
