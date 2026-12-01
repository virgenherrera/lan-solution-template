import { defineConfig } from 'drizzle-kit';

// Read by drizzle-kit (run from tools/migrations). generate.ts sets DRIZZLE_OUT to a scratch copy of the committed journal.
export default defineConfig({
  dialect: 'postgresql',
  schema: './pg/schema.ts',
  out: process.env.DRIZZLE_OUT ?? './pg/drizzle',
});
