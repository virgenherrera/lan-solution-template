import { z } from 'zod';

// Messages between the supervisor and the gateway child over IPC. Anything else is ignored by the receiver.
export const ipcMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shutdown') }),
  z.object({ kind: z.literal('ready') }),
]);

export type IpcMessage = z.infer<typeof ipcMessageSchema>;

export function parseIpcMessage(value: unknown): IpcMessage | undefined {
  const parsed = ipcMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

// Control lines on the supervisor's stdin (after JSON.parse). Only `shutdown` is a command.
export const stdinCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shutdown') }),
]);
