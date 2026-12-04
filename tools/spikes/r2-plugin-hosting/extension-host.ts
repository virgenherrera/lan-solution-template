// Service `extension-host` of the r1 runtime. MODE=a|b|c: plugin host with a control port.
// MODE=d: exits at once (the plugins live in the gateway). PLUGIN_ROLE=child: one plugin (mode c).
import { runChild, startControl, type Mode } from './plugin-host.js';

const mode = (process.env['MODE'] ?? 'a') as Mode;

if (process.env['PLUGIN_ROLE'] === 'child') {
  await runChild();
} else if (mode === 'd') {
  process.exit(0);
} else {
  startControl(mode);
  process.on('message', (message: { kind?: string }) => {
    if (message.kind === 'ping') process.send?.({ kind: 'pong' });
    if (message.kind === 'shutdown') process.exit(0);
  });
  process.on('disconnect', () => process.exit(0));
  process.send?.({ kind: 'ready' });
}
