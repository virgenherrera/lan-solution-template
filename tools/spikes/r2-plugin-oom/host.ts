// Service `extension-host` for E10b. Same as r2-plugin-hosting/extension-host.ts, except that mode d stays idle
// (answers ready/ping/shutdown) instead of exiting 0: a supervisor that restarts every exit would otherwise burn its
// restart budget on the idle host before the fault.
import {
  runChild,
  startControl,
  type Mode,
} from '../r2-plugin-hosting/plugin-host.js';

const mode = (process.env['MODE'] ?? 'a') as Mode;

if (process.env['PLUGIN_ROLE'] === 'child') {
  await runChild();
} else {
  if (mode !== 'd') startControl(mode);
  process.on('message', (message: { kind?: string }) => {
    if (message.kind === 'ping') process.send?.({ kind: 'pong' });
    if (message.kind === 'shutdown') process.exit(0);
  });
  process.on('disconnect', () => process.exit(0));
  process.send?.({ kind: 'ready' });
}
