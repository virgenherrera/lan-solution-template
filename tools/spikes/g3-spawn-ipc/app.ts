// G3 spike (throwaway): one executable, role by argv.
//   no role flag            -> supervisor
//   --service x             -> child (IPC on fd 3)
//   --service grandchild    -> grandchild (no IPC, sleeps forever)
// Spike-only flags (supervisor): --ser advanced|json, --literal, --with-grandchild, --no-restart
// stdout (supervisor) = JSON status lines only. Everything else goes to stderr as JSON "ev" lines.
import { spawn } from 'node:child_process';

const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(f);
const val = (f: string) => {
  const i = argv.indexOf(f);
  return i >= 0 ? argv[i + 1] : undefined;
};
const B = (globalThis as any).Bun;
const runtime = B ? `bun ${B.version}` : `node ${process.version}`;
// Compiled Bun binary: entry lives in the virtual FS ("/$bunfs/root/<name>").
const isCompiled = !!B && String(B.main).startsWith('/$bunfs/');
const ev = (o: Record<string, unknown>) =>
  process.stderr.write(JSON.stringify({ ev: 1, pid: process.pid, ...o }) + '\n');

// Literal contract: spawn(process.execPath, ['--service', id]).
// Under an interpreter (bun run / node) execPath is the interpreter, so the script path must be prepended.
const selfArgs = (rest: string[]) =>
  has('--literal') || isCompiled ? rest : [process.argv[1], ...rest];

const service = val('--service');
if (service === 'grandchild') grandchild();
else if (service === 'x') child();
else if (service !== undefined) {
  ev({ what: 'bad-service', service });
  process.exit(2);
} else supervisor();

function grandchild() {
  ev({ what: 'grandchild-start', ppid: process.ppid });
  setInterval(() => {}, 1000);
}

function child() {
  ev({ what: 'child-start', ppid: process.ppid, hasSend: typeof process.send, connected: process.connected });
  process.on('message', (m: any) => {
    if (m?.kind === 'echo') {
      const p = m.payload;
      process.send!({
        kind: 'echo-reply',
        tag: m.tag,
        payload: p,
        childIsU8: p instanceof Uint8Array,
        childCtor: p?.constructor?.name,
        childLen: p?.length,
      });
    } else if (m?.kind === 'shutdown') {
      ev({ what: 'child-shutdown-msg' });
      process.exit(0);
    }
  });
  process.on('disconnect', () => {
    ev({ what: 'child-disconnect', ppidNow: process.ppid });
    process.exit(0);
  });
  if (has('--with-grandchild')) {
    const gc = spawn(process.execPath, selfArgs(['--service', 'grandchild']), {
      shell: false,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    ev({ what: 'grandchild-spawned', gcPid: gc.pid });
  }
  process.send!({ kind: 'ready' });
  setInterval(() => {}, 1000);
}

function supervisor() {
  const ser = (val('--ser') ?? 'advanced') as 'advanced' | 'json';
  const restartEnabled = !has('--no-restart');
  let cur: ReturnType<typeof spawn> | undefined;
  let stopping = false;
  let restarts = 0;
  let last = '';
  const status = (state: string, svc: Record<string, unknown>) => {
    const line = JSON.stringify({ kind: 'status', state, services: [{ id: 'x', ...svc }] });
    if (line === last) return;
    last = line;
    process.stdout.write(line + '\n');
  };

  const payloads: Record<string, Uint8Array> = {
    small: Uint8Array.from({ length: 256 }, (_, i) => i),
    big: Uint8Array.from({ length: 1024 * 1024 }, (_, i) => (i * 31 + 7) & 255),
  };

  const start = () => {
    const args = selfArgs(['--service', 'x', ...(has('--with-grandchild') ? ['--with-grandchild'] : [])]);
    let c: ReturnType<typeof spawn>;
    try {
      c = spawn(process.execPath, args, {
        shell: false,
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
        serialization: ser,
        detached: true,
      });
    } catch (e: any) {
      ev({ what: 'spawn-throw', message: String(e?.message ?? e) });
      status('error', { status: 'failed', restarts });
      return;
    }
    cur = c;
    ev({ what: 'spawned', runtime, isCompiled, execPath: process.execPath, args, serialization: ser, childPid: c.pid });
    status('starting', { status: 'starting', pid: c.pid, restarts });
    c.on('error', (e) => ev({ what: 'child-error', message: String(e?.message ?? e) }));
    c.on('message', (m: any) => {
      if (m?.kind === 'ready') {
        ev({ what: 'ready-received', childPid: c.pid, msg: m });
        if (!stopping) status('ready', { status: 'ready', pid: c.pid, restarts });
        for (const tag of Object.keys(payloads)) c.send({ kind: 'echo', tag, payload: payloads[tag] });
      } else if (m?.kind === 'echo-reply') {
        const sent = payloads[m.tag];
        const got = m.payload;
        const parentIsU8 = got instanceof Uint8Array;
        const equal = parentIsU8 && got.length === sent.length && got.every((b: number, i: number) => b === sent[i]);
        ev({
          what: 'echo-result',
          serialization: ser,
          tag: m.tag,
          sentLen: sent.length,
          childIsU8: m.childIsU8,
          childCtor: m.childCtor,
          childLen: m.childLen,
          parentIsU8,
          parentCtor: got?.constructor?.name,
          equal,
        });
      }
    });
    c.on('disconnect', () => ev({ what: 'parent-saw-disconnect', childPid: c.pid }));
    c.on('exit', (code, signal) => {
      ev({ what: 'child-exit', childPid: c.pid, code, signal, exitCode: c.exitCode, signalCode: c.signalCode });
      if (stopping) return finish();
      if (!restartEnabled || restarts >= 3) return status('error', { status: 'failed', restarts });
      restarts += 1;
      status('degraded', { status: 'restarting', restarts });
      setTimeout(start, 200);
    });
  };

  const finish = () => {
    ev({ what: 'supervisor-exit-0' });
    process.exit(0);
  };
  const alive = () => !!cur && cur.exitCode === null && cur.signalCode === null;
  const shutdown = (why: string) => {
    if (stopping) return;
    stopping = true;
    ev({ what: 'shutdown', why });
    status('stopping', { status: 'stopping', restarts });
    if (!alive()) return finish();
    cur!.send({ kind: 'shutdown' });
    setTimeout(() => {
      try {
        process.kill(-cur!.pid!, 'SIGKILL');
      } catch {}
    }, 3000);
  };

  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let cmd: any;
      try {
        cmd = JSON.parse(line);
      } catch {
        ev({ what: 'stdin-invalid', line });
        continue;
      }
      if (cmd?.kind === 'shutdown') shutdown('stdin-command');
      else if (cmd?.kind === 'spike-killgroup') {
        // Spike-only test hook: the exact call the product uses to stop a service tree.
        try {
          const r = process.kill(-cur!.pid!, 'SIGKILL');
          ev({ what: 'killgroup', target: -cur!.pid!, returned: r });
        } catch (e: any) {
          ev({ what: 'killgroup-throw', message: String(e?.message ?? e), code: e?.code });
        }
      } else ev({ what: 'stdin-unknown', line });
    }
  });
  process.stdin.on('end', () => shutdown('stdin-eof'));

  start();
}
