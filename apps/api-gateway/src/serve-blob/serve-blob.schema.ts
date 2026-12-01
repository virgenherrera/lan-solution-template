import { z } from 'zod';

const FORBIDDEN_ESCAPES = /%2f|%5c|%00/i;

// The raw path is checked as sent, then decoded; the decoded path must have no NUL and no dot segment.
export const requestPathSchema = z
  .string()
  .refine((path) => path.startsWith('/'), {
    message: 'path must start with /',
  })
  .refine((path) => !path.includes('\\'), {
    message: 'path must not contain a backslash',
  })
  .refine((path) => !FORBIDDEN_ESCAPES.test(path), {
    message: 'path must not contain %2f, %5c or %00',
  })
  .transform((path, ctx) => {
    try {
      return decodeURIComponent(path);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'path must be decodable' });
      return z.NEVER;
    }
  })
  .refine((path) => !path.includes('\0'), {
    message: 'path must not contain NUL',
  })
  .refine(
    (path) =>
      !path
        .split('/')
        .slice(1)
        .some((segment) => segment === '.' || segment === '..'),
    { message: 'path must not contain dot segments' },
  );
