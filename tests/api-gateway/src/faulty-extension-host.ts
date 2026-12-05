import { resolve } from 'node:path';

const fault = process.env.EXTENSION_HOST_FAULT;
const isHost = process.argv.slice(2).join(' ') === '--service extension-host';

if (isHost) {
  process.on('message', (message: { kind?: string }) => {
    if (message.kind === 'shutdown') process.exit(0);
    if (message.kind === 'ping' && fault !== 'no-pong') {
      process.send?.({ kind: 'pong' });
    }
  });
  process.on('disconnect', () => process.exit(0));
  if (fault !== 'never-ready') process.send?.({ kind: 'ready' });
} else {
  await import(
    resolve(import.meta.dir, '../../../apps/api-gateway/src/main.ts')
  );
}
