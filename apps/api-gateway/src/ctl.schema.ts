import { z } from 'zod';

// Wire format of the control socket: one JSON line each way, then the server closes the connection.
export const ctlRequestSchema = z.array(z.string());

export const ctlReplySchema = z.object({ ok: z.boolean(), text: z.string() });

export type CtlReply = z.infer<typeof ctlReplySchema>;

export const ctlError = (text: string): CtlReply => ({ ok: false, text });
export const ctlOk = (text: string): CtlReply => ({ ok: true, text });
