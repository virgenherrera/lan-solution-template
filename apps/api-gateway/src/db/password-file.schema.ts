import { z } from 'zod';

// Metadata of <base>/data/<passwordFile>: regular file, and permission bits (`mode & 0o777`), undefined where POSIX modes do not apply (win32).
export const passwordFileMetaSchema = z
  .object({
    isFile: z.boolean(),
    mode: z.union([z.number(), z.undefined()]),
  })
  .superRefine((meta, ctx) => {
    if (!meta.isFile) {
      ctx.addIssue({
        code: 'custom',
        message: 'db.passwordFile is not a regular file',
      });
      return;
    }
    if (meta.mode !== undefined && meta.mode !== 0o600) {
      ctx.addIssue({
        code: 'custom',
        message: `db.passwordFile mode must be 0600 (found ${meta.mode.toString(8).padStart(4, '0')})`,
      });
    }
  });

// The password text: one trailing line break is not part of the secret; what remains must not be empty.
export const passwordTextSchema = z
  .string()
  .transform((text) => text.replace(/\r?\n$/, ''))
  .pipe(z.string().min(1, { message: 'db.passwordFile is empty' }));
