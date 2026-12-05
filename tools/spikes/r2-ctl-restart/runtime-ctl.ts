// E5 runtime: same role decision as r2-nest-supervisor-only/runtime-v3.ts (no Nest in the binary) plus a `ctl` role:
// `runtime ctl restart <service>` / `runtime ctl status` talk to the unix socket owned by the supervisor (CTL_SOCK, default /tmp/lan-ctl.sock).
import { dirname, join } from 'node:path';

const ROLES = ['gateway', 'extension-host', 'migrate'];
const args = process.argv.slice(2);
const dir = join(dirname(process.execPath), 'services');
const sock = process.env['CTL_SOCK'] ?? '/tmp/lan-ctl.sock';

async function ctl(words: string[]): Promise<number> {
  let reply = '';
  let done!: () => void;
  const closed = new Promise<void>((r) => (done = r));
  try {
    const s = await Bun.connect({
      unix: sock,
      socket: {
        data(_s, d) {
          reply += d.toString();
        },
        close: () => done(),
        error: () => done(),
      },
    });
    s.write(words.join(' ') + '\n');
    await Promise.race([closed, Bun.sleep(10000)]);
  } catch (error) {
    process.stdout.write(
      `error: cannot reach ${sock}: ${(error as Error).message}\n`,
    );
    return 1;
  }
  process.stdout.write(reply === '' ? 'error: no reply\n' : reply);
  return reply.startsWith('ok') ? 0 : 1;
}

if (args.length === 0) {
  const { runSupervisor } = (await import(join(dir, 'supervisor.js'))) as {
    runSupervisor(): Promise<void>;
  };
  await runSupervisor();
} else if (args[0] === 'ctl') {
  process.exit(await ctl(args.slice(1)));
} else if (
  args.length === 2 &&
  args[0] === '--service' &&
  ROLES.includes(args[1]!)
) {
  await import(join(dir, `${args[1]}.js`));
} else {
  process.stderr.write(
    `usage: runtime [--service ${ROLES.join('|')}] | ctl restart <service> | ctl status\n`,
  );
  process.exit(2);
}
