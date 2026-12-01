import type { DbAdapter } from './db-adapter.js';

export async function closeQuietly(db: DbAdapter): Promise<void> {
  try {
    await db.close();
  } catch {
    return undefined;
  }
}
