import { spawn } from 'node:child_process';
import { constants as osConstants } from 'node:os';

const runtime = process.env.EXT_RUNTIME;
const script = process.env.EXT_SCRIPT;

if (!runtime || !script) {
  process.stderr.write('parent: EXT_RUNTIME and EXT_SCRIPT are required\n');
  process.exitCode = 64;
} else {
  runChild(
    runtime,
    script,
    parseChildEnv(process.env.EXT_CHILD_ENV ?? ''),
    process.argv.slice(2),
  );
}

function parseChildEnv(spec: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const pair of spec.split(',').filter((p) => p.length > 0)) {
    const eq = pair.indexOf('=');
    env[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return env;
}

function runChild(
  runtime: string,
  script: string,
  env: Record<string, string>,
  args: string[],
): void {
  const child = spawn(runtime, [script, ...args], {
    env,
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  child.stdout.pipe(process.stdout);

  let settled = false;
  child.on('error', (error) => {
    settled = true;
    const code = (error as NodeJS.ErrnoException).code;
    process.stderr.write(
      `parent: spawn failed runtime=${runtime} code=${code} message=${error.message}\n`,
    );
    process.exitCode = 127;
  });
  child.on('close', (code, signal) => {
    if (settled) return;
    settled = true;
    const signalNumber = signal ? osConstants.signals[signal] : 0;
    process.exitCode = code ?? 128 + signalNumber;
    process.stdout.write(`PARENT_RESULT code=${code} signal=${signal}\n`);
  });
}
