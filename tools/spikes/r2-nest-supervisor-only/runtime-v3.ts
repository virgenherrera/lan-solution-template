// E3b variant v3: the runtime binary contains NO Nest. The supervisor role loads Nest from the JS bundle services/supervisor.js
// (like the gateway bundle); the child role imports its service bundle. Same role decision from argv as runtime.ts.
import { dirname, join } from 'node:path';

const ROLES = ['gateway', 'extension-host', 'migrate'];
const args = process.argv.slice(2);
const dir = join(dirname(process.execPath), 'services');

if (args.length === 0) {
  const { runSupervisor } = (await import(join(dir, 'supervisor.js'))) as {
    runSupervisor(): Promise<void>;
  };
  await runSupervisor();
} else if (
  args.length === 2 &&
  args[0] === '--service' &&
  ROLES.includes(args[1]!)
) {
  await import(join(dir, `${args[1]}.js`));
} else {
  process.stderr.write(`usage: runtime [--service ${ROLES.join('|')}]\n`);
  process.exit(2);
}
