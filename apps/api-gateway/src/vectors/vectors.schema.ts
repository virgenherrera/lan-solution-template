import { z } from 'zod';

export const MAX_DIMENSIONS = 4096;
export const MAX_K = 100;

const NUMBER_TEXT = /^\s*-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?\s*$/;
const NEAREST_REQUIRED = 'q (comma list) and k (integer) are required';
const LIST_OF_NUMBERS = 'q must be a comma list of numbers';

const finiteNumber = (what: string) =>
  z
    .number({ error: `${what} must contain finite numbers` })
    .refine(Number.isFinite, {
      message: `${what} must contain finite numbers`,
    });

// Checked on the float32 values the index stores: a finite double can overflow float32 or underflow to zero.
function isStorableVector(values: number[]): boolean {
  const stored = Float32Array.from(values);
  return stored.every(Number.isFinite) && stored.some((x) => x !== 0);
}

function vector<E extends z.ZodType<number>>(what: string, element: E) {
  return z
    .array(element, { error: `${what} must be an array` })
    .min(1, { message: `${what} must have 1 to ${MAX_DIMENSIONS} numbers` })
    .max(MAX_DIMENSIONS, {
      message: `${what} must have 1 to ${MAX_DIMENSIONS} numbers`,
    })
    .refine(isStorableVector, {
      message: `${what} must be a finite, non-zero vector`,
    })
    .transform((values) => Float32Array.from(values));
}

export const insertBodySchema = z.object(
  {
    id: z
      .number({ error: 'id must be an integer' })
      .refine(Number.isSafeInteger, { message: 'id must be an integer' }),
    embedding: vector('embedding', finiteNumber('embedding')),
  },
  { error: 'body must be an object' },
);

// `q` is a comma list of decimal numbers; `k` is digits only, then 1 to MAX_K.
export const nearestQuerySchema = z.object({
  q: z
    .string({ error: NEAREST_REQUIRED })
    .min(1, { message: NEAREST_REQUIRED })
    .transform((list) => list.split(','))
    .pipe(
      vector(
        'q',
        z
          .string({ error: LIST_OF_NUMBERS })
          .regex(NUMBER_TEXT, { message: LIST_OF_NUMBERS })
          .transform(Number)
          .pipe(finiteNumber('q')),
      ),
    ),
  k: z
    .string({ error: NEAREST_REQUIRED })
    .regex(/^[0-9]+$/, { message: NEAREST_REQUIRED })
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, { message: `k must be 1 to ${MAX_K}` })
        .max(MAX_K, { message: `k must be 1 to ${MAX_K}` }),
    ),
});
