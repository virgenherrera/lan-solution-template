// Cold start = spawn() until GET /api/health answers 200. usage: bun src/coldstart.ts <binary> <cwd> <port> <runs>
import { spawn } from 'node:child_process';

const [binary, cwd, portArg, runsArg] = process.argv.slice(2);
if (binary === undefined || cwd === undefined || portArg === undefined || runsArg === undefined) {
  console.error('usage: bun src/coldstart.ts <binary> <cwd> <port> <runs>');
  process.exit(2);
}
const samples: number[] = [];
for (let run = 0; run < Number(runsArg); run += 1) {
  const port = Number(portArg) + run;
  const started = performance.now();
  const child = spawn(binary, [], { cwd, env: { PORT: String(port) }, stdio: 'ignore' });
  let elapsed = -1;
  while (performance.now() - started < 15000) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.status === 200) {
        elapsed = performance.now() - started;
        break;
      }
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
  if (elapsed < 0) {
    console.log(`run ${run}: no 200 within 15000 ms`);
    process.exit(1);
  }
  samples.push(elapsed);
}
const sorted = [...samples].sort((a, b) => a - b);
const at = (q: number): number => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? Number.NaN;
const median = sorted.length % 2 === 0 ? ((sorted[sorted.length / 2 - 1] ?? 0) + (sorted[sorted.length / 2] ?? 0)) / 2 : at(0.5);
console.log(`runs_ms=[${samples.map((s) => s.toFixed(1)).join(', ')}]`);
console.log(`n=${samples.length} median_ms=${median.toFixed(1)} p95_ms(nearest-rank)=${at(0.95).toFixed(1)} min_ms=${at(0).toFixed(1)} max_ms=${at(1).toFixed(1)}`);
