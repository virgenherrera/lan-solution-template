import { ConfigError } from '@lan-solution-template/config';
import { DatabaseError } from './db.errors.js';

export function describe(error: unknown): string {
  if (error instanceof AggregateError && error.message === '') {
    return error.errors.map((e) => describe(e)).join('; ');
  }
  if (error instanceof Error)
    return error.message || (error as NodeJS.ErrnoException).code || error.name;
  return String(error);
}

export function asBootError(error: unknown): Error {
  if (error instanceof ConfigError) return error;
  return new DatabaseError(describe(error));
}
