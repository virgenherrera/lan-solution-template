import { dirname, join } from 'node:path';

const services = ['gateway', 'extension-host'] as const;
const oneShots = ['migrate'] as const;
const roles: readonly string[] = [...services, ...oneShots];
const dir = dirname(process.execPath);
const args = process.argv.slice(2);
const usage = `usage: runtime [--service ${roles.join('|')}]\n`;

async function runService(id: string): Promise<void> {
  await import(join(dir, 'services', `${id}.js`));
}

async function migrate(): Promise<number> {
  const child = Bun.spawn([process.execPath, '--service', 'migrate'], {
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  return child.exited;
}

async function supervise(): Promise<number> {
  const migrated = await migrate();
  console.log(`supervisor: migrate exit=${migrated}`);
  if (migrated !== 0) return migrated;
  const children = services.map((id) => {
    const child = Bun.spawn([process.execPath, '--service', id], {
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
      ipc(message: { kind?: string }) {
        if (message.kind === 'ready') {
          console.log(`supervisor: ${id} ready pid=${child.pid}`);
          if (id === 'extension-host') child.send({ kind: 'ping' });
        }
        if (message.kind === 'pong')
          console.log(`supervisor: ${id} pong pid=${child.pid}`);
      },
    });
    void child.exited.then((code) =>
      console.log(`supervisor: ${id} exited code=${code}`),
    );
    return child;
  });
  console.log(`supervisor: started pid=${process.pid}`);
  await new Promise<void>((done) => {
    for (const signal of ['SIGTERM', 'SIGINT'] as const)
      process.on(signal, () => done());
  });
  for (const child of children)
    if (child.exitCode === null) child.send({ kind: 'shutdown' });
  await Promise.race([
    Promise.all(children.map((child) => child.exited)),
    Bun.sleep(5000),
  ]);
  for (const child of children) child.kill();
  return 0;
}

if (args.length === 0) {
  process.exit(await supervise());
} else if (
  args.length === 2 &&
  args[0] === '--service' &&
  roles.includes(args[1]!)
) {
  await runService(args[1]!);
} else {
  process.stderr.write(usage);
  process.exit(2);
}
