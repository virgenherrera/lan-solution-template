// E3b entry: the role is decided from argv BEFORE any Nest module is evaluated.
// No argument = supervisor (lazy import of supervisor.ts, the only file that imports Nest).
// `--service <id>` = plain import() of the bundle, no Nest context, no reflect-metadata.
import { dirname, join } from 'node:path';

const ROLES = ['gateway', 'extension-host', 'migrate'];
const args = process.argv.slice(2);

if (args.length === 0) {
  const { runSupervisor } = await import('./supervisor.js');
  await runSupervisor();
} else if (
  args.length === 2 &&
  args[0] === '--service' &&
  ROLES.includes(args[1]!)
) {
  await import(join(dirname(process.execPath), 'services', `${args[1]}.js`));
} else {
  process.stderr.write(`usage: runtime [--service ${ROLES.join('|')}]\n`);
  process.exit(2);
}
