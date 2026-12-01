import type pg from 'pg';

export interface Executor {
  query(text: string, values?: unknown[]): Promise<pg.QueryResult>;
}
