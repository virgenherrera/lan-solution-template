import { NestFactory } from '@nestjs/core';
import { CommandModule } from '../../../apps/api-gateway/src/command/command.module.js';
import { CommandRouter } from '../../../apps/api-gateway/src/command/command-router.service.js';
import {
  bootFailureMessage,
  classifyBootFailure,
} from '../../../apps/api-gateway/src/process/boot-failure.policy.js';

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
    .run(['--service', 'gateway']);
  if (exitCode !== undefined) process.exit(exitCode);
} catch (error) {
  fail(error);
}
