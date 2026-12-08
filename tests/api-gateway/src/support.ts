import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { type AddressInfo, type Server, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const binary = resolve(import.meta.dir, '../../../dist/api-gateway');
export const faultyHost = resolve(import.meta.dir, 'faulty-extension-host.ts');

export type Status = {
  kind: string;
  state: string;
  childPid?: number;
  restarts?: number;
  reason?: string;
  child?: string;
  children?: Record<string, number>;
};

export type Db = Record<string, unknown>;

const READY_BUDGET_MS = 15000;

function deferred<T>() {
  let resolveValue!: (value: T) => void;
  let rejectValue!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolveValue = done;
    rejectValue = fail;
  });
  return { promise, resolve: resolveValue, reject: rejectValue };
}

export async function raceTimeout<T>(
  work: Promise<T>,
  ms: number,
): Promise<T | 'timeout'> {
  const expired = deferred<'timeout'>();
  const handle = setTimeout(() => expired.resolve('timeout'), ms);
  try {
    return await Promise.race([work, expired.promise]);
  } finally {
    clearTimeout(handle);
  }
}

export class Watch {
  readonly #listeners = new Set<() => void>();

  notify(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  waitFor = (check: () => boolean, ms = 15000): Promise<boolean> => {
    if (check()) return Promise.resolve(true);
    const outcome = deferred<boolean>();
    const settle = (value: boolean) => {
      clearTimeout(timer);
      this.#listeners.delete(onChange);
      outcome.resolve(value);
    };
    const onChange = () => {
      if (check()) settle(true);
    };
    const timer = setTimeout(() => settle(check()), ms);
    this.#listeners.add(onChange);
    return outcome.promise;
  };
}

export async function freePorts(count: number): Promise<number[]> {
  const probes = await Promise.all(
    Array.from({ length: count }, async () => {
      const probe = createServer();
      const listening = deferred<Server>();
      probe.once('error', listening.reject);
      probe.listen(0, '127.0.0.1', () => listening.resolve(probe));
      return listening.promise;
    }),
  );
  const ports = probes.map((p) => (p.address() as AddressInfo).port);
  await Promise.all(
    probes.map((p) => {
      const closed = deferred<void>();
      p.close(() => closed.resolve());
      return closed.promise;
    }),
  );
  return ports;
}

export async function freePort(): Promise<number> {
  return (await freePorts(1))[0]!;
}

export async function portOpen(port: number): Promise<boolean> {
  return Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: { data() {} },
  }).then(
    (socket) => {
      socket.end();
      return true;
    },
    () => false,
  );
}

export const reachable = (url: string) =>
  fetch(url).then(
    () => true,
    () => false,
  );

export const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

export async function makeBase(config: string | null): Promise<string> {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'gateway-e2e-'));
  await copyFile(binary, join(base, 'api-gateway'));
  await chmod(join(base, 'api-gateway'), 0o755);
  if (config !== null) {
    await mkdir(join(base, 'config'));
    await writeFile(join(base, 'config', 'config.json'), config);
  }
  return base;
}

export const supervisorDefaults = {
  readyTimeoutMs: 30000,
  restartBackoffBaseMs: 50,
  restartWindowMs: 300000,
  maxRestarts: 5,
  stableResetMs: 60000,
  stopGraceMs: 5000,
};

export const netConfig = (
  port: number,
  extra: Record<string, unknown> = {},
  db: Db = { engine: 'sqlite', file: 'app.sqlite' },
  tls: Record<string, unknown> | undefined = undefined,
  supervisor: Record<string, unknown> = {},
) =>
  JSON.stringify({
    net: { bind: '127.0.0.1', port, ...extra },
    ...(tls === undefined ? {} : { tls }),
    db,
    supervisor: { ...supervisorDefaults, ...supervisor },
  });

export async function makeGatewayBase(
  db?: Db,
  tls?: Record<string, unknown>,
  supervisor?: Record<string, unknown>,
) {
  const dir = await makeBase(null);
  const port = await freePort();
  await mkdir(join(dir, 'config'));
  await writeFile(
    join(dir, 'config', 'config.json'),
    netConfig(port, {}, db, tls, supervisor),
  );
  return { dir, port };
}

export async function withGatewayBase<T>(
  act: (gateway: { dir: string; port: number }) => Promise<T>,
  options: {
    db?: Db;
    tls?: Record<string, unknown>;
    supervisor?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const gateway = await makeGatewayBase(
    options.db,
    options.tls,
    options.supervisor,
  );
  try {
    return await act(gateway);
  } finally {
    await rm(gateway.dir, { recursive: true, force: true });
  }
}

export async function readText(
  stream: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream)
    onText(decoder.decode(chunk, { stream: true }));
}

export async function readLines(
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void,
): Promise<void> {
  let pending = '';
  await readText(stream, (text) => {
    const parts = (pending + text).split('\n');
    pending = parts.pop() ?? '';
    for (const line of parts) onLine(line);
  });
}

const envObject = (env: string[]) =>
  Object.fromEntries(
    env.map((pair) => {
      const at = pair.indexOf('=');
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );

export async function runGateway<T>(
  dir: string,
  port: number,
  act: (base: string) => Promise<T>,
  env: string[] = [],
  argv: string[] = [],
): Promise<T> {
  const config = JSON.parse(
    await Bun.file(join(dir, 'config', 'config.json')).text(),
  ) as { tls?: unknown };
  const base = `${config.tls === undefined ? 'http' : 'https'}://127.0.0.1:${port}`;
  const cwd = await mkdtemp(join(tmpdir(), 'gateway-e2e-cwd-'));
  const ready = deferred<void>();
  const readiness = raceTimeout(ready.promise, READY_BUDGET_MS);
  const gatewayBinary = join(dir, 'api-gateway');
  const child =
    argv.length === 0
      ? Bun.spawn(['/usr/bin/env', '-i', ...env, gatewayBinary], {
          cwd,
          stdin: 'pipe',
          stdout: 'pipe',
          stderr: 'ignore',
        })
      : Bun.spawn([gatewayBinary, ...argv], {
          cwd,
          env: envObject(env),
          stdin: 'pipe',
          stdout: 'ignore',
          stderr: 'ignore',
          ipc(message) {
            if ((message as { kind?: string }).kind === 'ready')
              ready.resolve();
          },
        });
  if (argv.length === 0)
    void readLines(child.stdout as ReadableStream<Uint8Array>, (line) => {
      if ((JSON.parse(line) as Status).state === 'running') ready.resolve();
    });
  void child.exited.then((code) =>
    ready.reject(new Error(`gateway exited early with code ${code}`)),
  );
  try {
    if ((await readiness) === 'timeout')
      throw new Error(`gateway never became ready on port ${port}`);
    return await act(base);
  } finally {
    child.kill();
    await child.exited;
    await rm(cwd, { recursive: true, force: true });
  }
}

export const withGateway = <T>(
  act: (base: string) => Promise<T>,
  env: string[] = [],
): Promise<T> =>
  withGatewayBase(({ dir, port }) => runGateway(dir, port, act, env));

export async function runUntilExit<T = void>(
  dir: string,
  options: {
    timeoutMs: number;
    args?: string[];
    env?: string[];
    inspect?: () => Promise<T>;
  },
) {
  const child = Bun.spawn(
    [
      '/usr/bin/env',
      '-i',
      ...(options.env ?? []),
      join(dir, 'api-gateway'),
      ...(options.args ?? []),
    ],
    { cwd: dir, stdout: 'pipe', stderr: 'pipe' },
  );
  try {
    const code = await raceTimeout(child.exited, options.timeoutMs);
    const stderr =
      code === 'timeout' ? '' : await new Response(child.stderr).text();
    const stdout =
      code === 'timeout' ? '' : await new Response(child.stdout).text();
    const inspected = await (options.inspect ?? (async () => undefined as T))();
    return { code, stderr, stdout, inspected };
  } finally {
    child.kill();
    await child.exited;
  }
}

export async function startupFailure(
  config: string | null,
  env: string[] = [],
  prepare: (dir: string) => Promise<void> = async () => {},
) {
  const dir = await makeBase(config);
  try {
    await prepare(dir);
    const { code, stderr, inspected } = await runUntilExit(dir, {
      env,
      timeoutMs: 10000,
      inspect: async () => ({
        hasData: await exists(join(dir, 'data')),
        hasConfig: await exists(join(dir, 'config')),
      }),
    });
    return { dir, code, stderr, ...inspected };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function childStartup(dir: string, port: number) {
  const { code, stderr, inspected } = await runUntilExit(dir, {
    args: ['--service', 'gateway'],
    timeoutMs: 8000,
    inspect: () => portOpen(port),
  });
  return { code, stderr, listening: inspected };
}

export function rawRequest(
  base: string,
  path: string,
): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(base);
  const outcome = deferred<{ status: number; body: string }>();
  const req = httpRequest(
    { host: hostname, port: Number(port), path, method: 'GET' },
    (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () =>
        outcome.resolve({ status: res.statusCode ?? 0, body }),
      );
    },
  );
  req.on('error', outcome.reject);
  req.end();
  return outcome.promise;
}

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
};

export async function gone(pids: number[], ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (pids.some(alive) && Date.now() < deadline) await Bun.sleep(25);
  return !pids.some(alive);
}

function killGroup(pid: number) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

export type SupervisorHandle = {
  dir: string;
  port: number;
  proc: ReturnType<typeof Bun.spawn>;
  lines: string[];
  statuses: () => Status[];
  stderr: () => string;
  childPids: () => number[];
  until: Watch['waitFor'];
};

export async function withSupervisor<T>(
  supervisor: Record<string, unknown>,
  act: (sup: SupervisorHandle) => Promise<T>,
  prepare: (ctx: {
    dir: string;
    port: number;
  }) => Promise<void | (() => void)> = async () => {},
  tls?: Record<string, unknown>,
  fault?: 'never-ready' | 'no-pong',
): Promise<T> {
  const { dir, port } = await makeGatewayBase(undefined, tls, supervisor);
  const cleanup = await prepare({ dir, port });
  if (fault !== undefined) {
    await writeFile(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
        },
      }),
    );
  }
  const cwd =
    fault === undefined
      ? await mkdtemp(join(tmpdir(), 'gateway-e2e-cwd-'))
      : dir;
  const command =
    fault === undefined
      ? ['/usr/bin/env', '-i', join(dir, 'api-gateway')]
      : [
          '/usr/bin/env',
          '-i',
          `EXTENSION_HOST_FAULT=${fault}`,
          process.execPath,
          faultyHost,
        ];
  const proc = Bun.spawn(command, {
    cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const watch = new Watch();
  const lines: string[] = [];
  let err = '';
  void readLines(proc.stdout as ReadableStream<Uint8Array>, (line) => {
    lines.push(line);
    watch.notify();
  });
  void readText(proc.stderr as ReadableStream<Uint8Array>, (text) => {
    err += text;
    watch.notify();
  });
  void proc.exited.then(() => watch.notify());
  const statuses = () => lines.map((l) => JSON.parse(l) as Status);
  const childPids = () => [
    ...new Set(
      statuses().flatMap((s) => (s.childPid === undefined ? [] : [s.childPid])),
    ),
  ];
  try {
    return await act({
      dir,
      port,
      proc,
      lines,
      statuses,
      stderr: () => err,
      childPids,
      until: watch.waitFor,
    });
  } finally {
    proc.kill();
    if ((await raceTimeout(proc.exited, 8000)) === 'timeout')
      proc.kill('SIGKILL');
    await proc.exited;
    for (const pid of childPids()) killGroup(pid);
    if (typeof cleanup === 'function') cleanup();
    await rm(cwd, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
}

export const runningCount = (statuses: () => Status[]) =>
  statuses().filter((s) => s.state === 'running').length;

export const lastRunningPid = (statuses: () => Status[]) =>
  statuses()
    .filter((s) => s.state === 'running')
    .at(-1)!.childPid!;

export const children = (statuses: () => Status[]) =>
  statuses()
    .filter((s) => s.state === 'running')
    .at(-1)!.children!;

export const runCtl = (dir: string, words: string[]) =>
  runUntilExit(dir, { args: ['ctl', ...words], timeoutMs: 20000 });

export const ctlPids = (stdout: string) =>
  Object.fromEntries(
    [...stdout.matchAll(/^(\S+) pid=(\d+)$/gm)].map((m) => [
      m[1],
      Number(m[2]),
    ]),
  ) as Record<string, number>;
