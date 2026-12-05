import { runHarness, type Options } from './harness.js';
import { runTiming } from './timing.js';

const TIMING_COMMANDS = new Set(['gen', 'bench', 'recall']);

export async function runMain(options: Options): Promise<number> {
  const args = process.argv.slice(2);
  const [command] = args;
  if (command !== undefined && TIMING_COMMANDS.has(command))
    return runTiming(command, args.slice(1), options.extension);
  return runHarness(options);
}
