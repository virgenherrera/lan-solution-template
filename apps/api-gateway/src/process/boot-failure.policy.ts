import { ConfigError } from '@lan-solution-template/config';
import { CertError } from '@lan-solution-template/tls';
import { DatabaseError } from '../db/db.errors.js';
import { EXIT_BOOT_FAILURE, EXIT_CONFIG } from './exit-codes.js';

export interface BootFailure {
  readonly exitCode: number;
  readonly prefix: 'config' | 'db' | 'tls' | 'gateway';
}

export function classifyBootFailure(error: unknown): BootFailure {
  if (error instanceof ConfigError)
    return { exitCode: EXIT_CONFIG, prefix: 'config' };
  if (error instanceof DatabaseError)
    return { exitCode: EXIT_BOOT_FAILURE, prefix: 'db' };
  return {
    exitCode: EXIT_BOOT_FAILURE,
    prefix: error instanceof CertError ? 'tls' : 'gateway',
  };
}

export function bootFailureMessage(error: unknown): string {
  const oneLine = (text: string): string => text.replaceAll('\n', ' ');
  if (error instanceof ConfigError)
    return `${error.path}: ${oneLine(error.reason)}`;
  const reason = error instanceof Error ? error.message : String(error);
  return oneLine(reason);
}
