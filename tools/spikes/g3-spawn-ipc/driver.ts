// G3 spike driver (throwaway). Black-box: launches the supervisor, talks only through stdin/stdout/stderr/signals.
// usage: bun run driver.ts <compiled|bunrun|node> <binary-or-app.ts> <empty-cwd>
import { spawn, spawnSync } from 'node:child_process';

const [mode, target, cwd] = process.argv.slice(2);
const base = mode === 'compiled' ? [target] : mode === 'bunrun' ? ['bun', 'run', target] : ['node', target];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seen = new Set<number>();
const badStdout: string[] = [];

const ps = (pids: number[]) =>
  pids.length
    ? spawnSync('ps', ['-o', 'pid=,ppid=,pgid=,stat=,command=', '-p', pids.join(',')])
        .stdout.toString()
        .replaceAll(target, '<target>')
        .trimEnd()
    : '';
const alive = (pid: number) => {
  const s = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)]).stdout.toString().trim();
  return s !== '' && !s.startsWith('Z');
};
async function until(fn: () => unknown, ms: number) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(15);
  }
  return fn();
}

function launch(extra: string[], stdin: 'pipe' | 'ignore' = 'pipe') {
  const p = spawn(base[0], [...base.slice(1), ...extra], { cwd, stdio: [stdin, 'pipe', 'pipe'] });
  seen.add(p.pid!);
  const s = {
    p,
    out: [] as string[],
    evs: [] as any[],
    log: [] as string[],
    exit: undefined as undefined | { code: number | null; signal: string | null },
    ev: (what: string, n = 0) => s.evs.filter((e) => e.what === what)[n],
    send: (l: string) => p.stdin!.write(l + '\n'),
    waitExit: (ms: number) => until(() => s.exit, ms),
  };
  const lines = (stream: any, cb: (l: string) => void) => {
    let b = '';
    stream.setEncoding('utf8');
    stream.on('data', (d: string) => {
      b += d;
      let i;
      while ((i = b.indexOf('\n')) >= 0) {
        cb(b.slice(0, i));
        b = b.slice(i + 1);
      }
    });
  };
  lines(p.stdout, (l) => {
    s.out.push(l);
    s.log.push('OUT ' + l);
    try {
      if (JSON.parse(l).kind !== 'status') throw 0;
    } catch {
      badStdout.push(l);
    }
  });
  lines(p.stderr, (l) => {
    s.log.push('ERR ' + l.replaceAll(target, '<target>'));
    try {
      const e = JSON.parse(l);
      if (e.ev) {
        s.evs.push(e);
        for (const k of ['pid', 'childPid', 'gcPid']) if (typeof e[k] === 'number') seen.add(e[k]);
      }
    } catch {}
  });
  p.on('exit', (code, signal) => {
    s.exit = { code, signal };
    s.log.push(`EXIT supervisor code=${code} signal=${signal}`);
  });
  return s;
}

const results: any[] = [];
const record = (id: string, cmd: string[], verdict: string, facts: any, s: ReturnType<typeof launch>, extraLog = '') => {
  results.push({ id, verdict, facts });
  console.log(`\n===== ${mode} ${id} :: ${verdict}`);
  console.log(`cmd: ${[...base, ...cmd].join(' ').replaceAll(target, '<target>')}`);
  console.log(`facts: ${JSON.stringify(facts)}`);
  console.log(s.log.join('\n'));
  if (extraLog) console.log(extraLog);
};
const stop = async (s: ReturnType<typeof launch>) => {
  if (!s.exit) {
    try {
      s.send('{"kind":"shutdown"}');
    } catch {}
    await s.waitExit(6000);
  }
  await sleep(100);
};

async function g31(ser: string) {
  const cmd = ['--ser', ser, '--no-restart'];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received'), 5000);
  await until(() => s.evs.filter((e) => e.what === 'echo-result').length >= 2, 5000);
  const echoes = s.evs.filter((e) => e.what === 'echo-result');
  const childPid = s.ev('spawned')?.childPid;
  const psOut = ps([s.p.pid!, childPid].filter(Boolean));
  await stop(s);
  const echoOk = echoes.length === 2 && echoes.every((e) => e.equal && e.childIsU8 && e.parentIsU8);
  record(`G3.1[${ser}]`, cmd, ready && echoOk ? 'pass' : ready ? 'partial' : 'fail',
    { ready: !!ready, readyMsg: ready?.msg, echoReplies: echoes.length, u8RoundTrip: echoOk, supExit: s.exit }, s, 'PS  pid ppid pgid stat command\n' + psOut);
}

async function g31literal() {
  const cmd = ['--literal', '--no-restart'];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received') || s.ev('child-exit') || s.ev('spawn-throw'), 5000);
  await sleep(200);
  const r = s.ev('ready-received');
  await stop(s);
  record('G3.1[literal-args]', cmd, r ? 'pass' : 'fail', { ready: !!r, childExit: s.ev('child-exit') ?? null, firstEvent: (ready as any)?.what }, s);
}

async function g32() {
  const cmd = ['--no-restart'];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received'), 5000);
  const childPid = s.ev('spawned')?.childPid;
  const before = ps([s.p.pid!, childPid]);
  const t0 = performance.now();
  process.kill(s.p.pid!, 'SIGKILL');
  const dead = await until(() => !alive(childPid), 5000);
  const ms = Math.round(performance.now() - t0);
  await sleep(150);
  const after = ps([s.p.pid!, childPid]);
  const disc = s.ev('child-disconnect');
  record('G3.2', cmd, ready && disc && dead ? 'pass' : 'fail',
    { ready: !!ready, childPid, childSawDisconnect: !!disc, childDead: !!dead, msUntilChildGone: ms, supExit: s.exit }, s,
    `PS before kill -9 supervisor\n${before}\nPS after\n${after || '(no rows)'}`);
}

async function g33() {
  const cmd = ['--with-grandchild', '--no-restart'];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received') && s.ev('grandchild-start'), 5000);
  const childPid = s.ev('spawned')?.childPid;
  const gcPid = s.ev('grandchild-start')?.pid;
  const before = ps([s.p.pid!, childPid, gcPid].filter(Boolean));
  s.send('{"kind":"spike-killgroup"}');
  const dead = await until(() => !alive(childPid) && !alive(gcPid), 5000);
  await until(() => s.ev('child-exit'), 2000);
  const after = ps([s.p.pid!, childPid, gcPid].filter(Boolean));
  const supAlive = alive(s.p.pid!);
  const kg = s.ev('killgroup');
  await stop(s);
  record('G3.3', cmd, ready && kg?.returned === true && dead && supAlive ? 'pass' : 'fail',
    { ready: !!ready, childPid, gcPid, killReturned: kg?.returned ?? null, killThrow: s.ev('killgroup-throw') ?? null, childAndGrandchildDead: !!dead, supervisorSurvived: supAlive, childExit: s.ev('child-exit') ?? null }, s,
    `PS before\n${before}\nPS after\n${after || '(no rows)'}`);
}

async function g34(how: 'command' | 'eof') {
  const cmd: string[] = [];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received'), 5000);
  const childPid = s.ev('spawned')?.childPid;
  s.send('this is not json');
  await until(() => s.ev('stdin-invalid'), 2000);
  const survivedGarbage = !s.exit;
  const t0 = performance.now();
  if (how === 'command') s.send('{"kind":"shutdown"}');
  else s.p.stdin!.end();
  await s.waitExit(6000);
  const ms = Math.round(performance.now() - t0);
  const childDead = await until(() => !alive(childPid), 3000);
  await sleep(100);
  const pure = s.out.length > 0 && s.out.every((l) => { try { return JSON.parse(l).kind === 'status'; } catch { return false; } });
  record(`G3.4[${how}]`, cmd, ready && pure && s.exit?.code === 0 && childDead && survivedGarbage ? 'pass' : 'fail',
    { ready: !!ready, stdoutLines: s.out.length, stdoutOnlyStatusJson: pure, states: s.out.map((l) => { try { return JSON.parse(l).state; } catch { return '?'; } }), invalidLineDropped: survivedGarbage, supExit: s.exit, msToExit: ms, childDead: !!childDead }, s);
}

async function g34devnull() {
  const cmd: string[] = [];
  const s = launch(cmd, 'ignore');
  await s.waitExit(6000);
  const childPid = s.ev('spawned')?.childPid;
  const childDead = childPid ? await until(() => !alive(childPid), 3000) : true;
  await sleep(100);
  record('G3.4[stdin=/dev/null, informational]', cmd, s.exit?.code === 0 && childDead ? 'pass' : 'fail',
    { supExit: s.exit ?? 'still running after 6 s', childDead: !!childDead, why: s.ev('shutdown')?.why }, s);
  if (!s.exit) s.p.kill('SIGKILL');
}

async function g35() {
  const cmd: string[] = [];
  const s = launch(cmd);
  const ready = await until(() => s.ev('ready-received'), 5000);
  const pid1 = s.ev('spawned')?.childPid;
  process.kill(pid1, 'SIGKILL');
  const ex = (await until(() => s.ev('child-exit'), 5000)) as any;
  const ready2 = (await until(() => s.ev('ready-received', 1), 5000)) as any;
  const pid2 = ready2?.childPid;
  // both payloads must round-trip on the RESTARTED child (events after the second ready)
  const echo2 = await until(() => s.evs.slice(s.evs.indexOf(ready2)).filter((e) => e.what === 'echo-result' && e.equal).length >= 2, 5000);
  await stop(s);
  const pid2Dead = pid2 ? await until(() => !alive(pid2), 3000) : false;
  const ok = ready && ex && ex.signal === 'SIGKILL' && ex.signalCode === 'SIGKILL' && ex.code === null && ex.exitCode === null && pid2 && pid2 !== pid1 && echo2 && s.exit?.code === 0 && pid2Dead;
  record('G3.5', cmd, ok ? 'pass' : ex ? 'partial' : 'fail',
    { ready: !!ready, pid1, exitEvent: ex ?? null, restartedPid: pid2 ?? null, ipcWorksAfterRestart: !!echo2, states: s.out.map((l) => { try { return JSON.parse(l).state; } catch { return '?'; } }), supExit: s.exit, pid2Dead: !!pid2Dead }, s);
}

const steps: [string, () => Promise<void>][] = [
  ['G3.1 advanced', () => g31('advanced')],
  ['G3.1 json', () => g31('json')],
  ['G3.1 literal', g31literal],
  ['G3.2', g32],
  ['G3.3', g33],
  ['G3.4 command', () => g34('command')],
  ['G3.4 eof', () => g34('eof')],
  ['G3.4 devnull', g34devnull],
  ['G3.5', g35],
];
for (const [name, fn] of steps) {
  try {
    await fn();
  } catch (e: any) {
    results.push({ id: name, verdict: 'fail', facts: { driverError: String(e?.stack ?? e) } });
    console.log(`\n===== ${mode} ${name} :: DRIVER ERROR ${e?.stack ?? e}`);
  }
}

await sleep(300);
const leftovers = [...seen].filter(alive);
const leftPs = ps(leftovers);
for (const pid of leftovers) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {}
}
console.log(`\n===== ${mode} SUMMARY`);
console.log(`non-status stdout lines across all runs: ${badStdout.length}${badStdout.length ? ' ' + JSON.stringify(badStdout.slice(0, 5)) : ''}`);
console.log(`leftover processes killed by driver: ${leftovers.length}${leftPs ? '\n' + leftPs : ''}`);
for (const r of results) console.log(`${r.verdict.padEnd(7)} ${r.id}`);
process.exit(0);
