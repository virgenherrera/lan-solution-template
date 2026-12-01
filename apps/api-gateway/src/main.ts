import { NestFactory } from '@nestjs/core';
import { CommandModule } from './command/command.module.js';
import { CommandRouter } from './command/command-router.service.js';
import {
  bootFailureMessage,
  classifyBootFailure,
} from './process/boot-failure.policy.js';

function fail(error: unknown): never {
  const { exitCode, prefix } = classifyBootFailure(error);
  process.stderr.write(`${prefix}: ${bootFailureMessage(error)}\n`);
  process.exit(exitCode);
}

try {
  const context = await NestFactory.createApplicationContext(CommandModule, {
    logger: false,
  });
  const exitCode = await context
    .get(CommandRouter)
    .run(process.argv.slice(2));
  if (exitCode !== undefined) process.exit(exitCode);
} catch (error) {
  fail(error);
}
