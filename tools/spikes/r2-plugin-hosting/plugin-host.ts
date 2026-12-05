import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';

export type Mode = 'a' | 'b' | 'c' | 'd';

interface Plugin {
  call(input: unknown): Promise<unknown>;
}
interface PluginModule {
  handle(input: unknown): unknown;
}
interface Reply {
  ready?: boolean;
  kind?: string;
  id?: number;
  ok?: unknown;
  err?: string;
}
interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

const execDir = dirname(process.execPath);
const pluginDir = process.env['PLUGIN_DIR'] ?? join(execDir, 'plugins');
const port = Number(process.env['CONTROL_PORT'] ?? 4000);

function say(mode: Mode, text: string): void {
  process.stderr.write(`[host ${mode} pid=${process.pid}] ${text}\n`);
}

async function loadInProcess(path: string): Promise<Plugin> {
  const mod = (await import(path)) as PluginModule;
  return { call: async (input) => mod.handle(input) };
}

function requests(send: (id: number, input: unknown) => void): {
  pending: Map<number, Pending>;
  call(input: unknown): Promise<unknown>;
  failAll(reason: string): void;
} {
  const pending = new Map<number, Pending>();
  let seq = 0;
  return {
    pending,
    call: (input) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        send(id, input);
      }),
    failAll(reason) {
      for (const p of pending.values()) p.reject(new Error(reason));
      pending.clear();
    },
  };
}

function settle(pending: Map<number, Pending>, reply: Reply): void {
  if (reply.id === undefined) return;
  const p = pending.get(reply.id);
  pending.delete(reply.id);
  if (p === undefined) return;
  if (reply.err !== undefined) p.reject(new Error(reply.err));
  else p.resolve(reply.ok);
}

function loadWorker(mode: Mode, name: string, path: string): Promise<Plugin> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(execDir, 'services', 'worker-entry.js'));
    const req = requests((id, input) => worker.postMessage({ id, input }));
    worker.on('message', (reply: Reply) => {
      if (reply.ready === true) resolve({ call: req.call });
      else settle(req.pending, reply);
    });
    worker.on('error', (error) => {
      say(mode, `worker ${name} error event: ${String(error)}`);
      req.failAll(`worker ${name} error`);
      reject(error);
    });
    worker.on('exit', (code) => {
      say(mode, `worker ${name} exit event code=${code}`);
      req.failAll(`worker ${name} exited`);
      reject(new Error(`worker ${name} exited before ready`));
    });
    worker.postMessage({ init: path });
  });
}

function loadChild(mode: Mode, name: string, path: string): Promise<Plugin> {
  return new Promise((resolve, reject) => {
    let sendToChild: (message: unknown) => void = () => undefined;
    const req = requests((id, input) => sendToChild({ id, input }));
    const proc = Bun.spawn([process.execPath, '--service', 'extension-host'], {
      env: { ...process.env, PLUGIN_ROLE: 'child', PLUGIN_PATH: path },
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
      ipc(reply: Reply) {
        if (reply.kind === 'ready') resolve({ call: req.call });
        else settle(req.pending, reply);
      },
    });
    sendToChild = (message) => proc.send(message);
    void proc.exited.then((code) => {
      say(
        mode,
        `child ${name} pid=${proc.pid} exited code=${code} signal=${proc.signalCode}`,
      );
      req.failAll(`child ${name} exited`);
      reject(new Error(`child ${name} exited before ready`));
    });
  });
}

export function startControl(mode: Mode): void {
  const plugins = new Map<string, Plugin>();
  let healthy = 0;

  async function add(name: string): Promise<void> {
    const path = join(pluginDir, `${name}.js`);
    const plugin =
      mode === 'b'
        ? await loadWorker(mode, name, path)
        : mode === 'c'
          ? await loadChild(mode, name, path)
          : await loadInProcess(path);
    plugins.set(name, plugin);
  }

  async function run(line: string): Promise<string> {
    const [cmd = '', arg = ''] = line.trim().split(' ');
    try {
      if (cmd === 'ping') return 'pong';
      if (cmd === 'load') {
        for (; healthy < Number(arg); healthy++) await add(`p${healthy}`);
        return `ok loaded ${healthy}`;
      }
      if (cmd === 'loadfault') {
        await add(`fault-${arg}`);
        return 'ok loaded fault';
      }
      const name = cmd === 'call' ? `p${arg}` : `fault-${arg}`;
      const plugin = plugins.get(name);
      if (plugin === undefined) return `err no plugin ${name}`;
      const value = await plugin.call({ x: cmd === 'call' ? Number(arg) : 1 });
      return `ok ${JSON.stringify(value)}`;
    } catch (error) {
      return `err ${String(error)}`;
    }
  }

  createServer((socket) => {
    let buffer = '';
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        void run(line).then((reply) => socket.end(`${reply}\n`));
        newline = buffer.indexOf('\n');
      }
    });
  }).listen(port, '127.0.0.1', () => say(mode, `control on ${port}`));
}

export async function runChild(): Promise<void> {
  const mod = (await import(process.env['PLUGIN_PATH'] ?? '')) as PluginModule;
  process.on('message', async (message: Reply & { input?: unknown }) => {
    if (message.kind === 'shutdown') process.exit(0);
    try {
      process.send?.({ id: message.id, ok: await mod.handle(message.input) });
    } catch (error) {
      process.send?.({ id: message.id, err: String(error) });
    }
  });
  process.on('disconnect', () => process.exit(0));
  process.send?.({ kind: 'ready' });
}
