import { parentPort } from 'node:worker_threads';

interface Message {
  init?: string;
  id?: number;
  input?: unknown;
}
let plugin: { handle(input: unknown): unknown } | undefined;

parentPort?.on('message', async (message: Message) => {
  if (message.init !== undefined) {
    plugin = (await import(message.init)) as typeof plugin;
    parentPort?.postMessage({ ready: true });
    return;
  }
  try {
    parentPort?.postMessage({
      id: message.id,
      ok: await plugin?.handle(message.input),
    });
  } catch (error) {
    parentPort?.postMessage({ id: message.id, err: String(error) });
  }
});
