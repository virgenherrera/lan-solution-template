import { z } from 'zod';

export const ipcMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shutdown') }),
  z.object({ kind: z.literal('ready') }),
  z.object({ kind: z.literal('ping') }),
  z.object({ kind: z.literal('pong') }),
]);

export type IpcMessage = z.infer<typeof ipcMessageSchema>;

export function parseIpcMessage(value: unknown): IpcMessage | undefined {
  const parsed = ipcMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const stdinCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shutdown') }),
]);
