import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runGateway, withGateway, withGatewayBase } from './support.js';

const post = (base: string, body: unknown) =>
  fetch(`${base}/api/vectors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

test('a vector inserted persists across a restart and is found nearest', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    const inserted = await runGateway(dir, port, async (base) => {
      const a = await post(base, { id: 1, embedding: [1, 0, 0] });
      const b = await post(base, { id: 2, embedding: [0, 1, 0] });
      return [a.status, b.status];
    });
    const res = await runGateway(dir, port, (base) =>
      fetch(`${base}/api/vectors/nearest?q=0.9,0.1,0&k=2`),
    );
    const body = (await res.json()) as {
      results: { id: number; score: number }[];
    };
    expect(inserted).toEqual([201, 201]);
    expect(res.status).toBe(200);
    expect(body.results.map((r) => r.id)).toEqual([1, 2]);
    expect(body.results[0]!.score).toBeCloseTo(0.99388, 4);
  });
});

test('nearest ranks by cosine without assuming unit length', async () => {
  const res = await withGateway(async (base) => {
    await post(base, { id: 1, embedding: [100, 0] });
    await post(base, { id: 2, embedding: [1, 1] });
    return fetch(`${base}/api/vectors/nearest?q=0.1,0.1&k=1`);
  });
  const body = (await res.json()) as {
    results: { id: number; score: number }[];
  };
  expect(body.results.map((r) => r.id)).toEqual([2]);
  expect(body.results[0]!.score).toBeCloseTo(1, 5);
});

test.each([
  ['a non-numeric id', 400, { id: 'x', embedding: [1, 2, 3] }],
  ['an empty embedding', 400, { id: 2, embedding: [] }],
  ['a zero vector', 400, { id: 2, embedding: [0, 0, 0] }],
  ['a non-numeric component', 400, { id: 2, embedding: [1, 'a', 3] }],
  ['a dimension mismatch', 400, { id: 2, embedding: [1, 2] }],
  ['a duplicate id', 409, { id: 1, embedding: [3, 2, 1] }],
])(
  'a rejected insert (%s) answers %d and leaves stored data unchanged',
  async (_label, status, body) => {
    await withGatewayBase(async ({ dir, port }) => {
      const actual = await runGateway(dir, port, async (base) => {
        await post(base, { id: 1, embedding: [1, 2, 3] });
        return (await post(base, body)).status;
      });
      const db = new Database(join(dir, 'data', 'app.sqlite'), {
        readonly: true,
      });
      const rows = db.query('SELECT id FROM vectors').all();
      db.close();
      expect(actual).toBe(status);
      expect(rows).toEqual([{ id: 1 }]);
    });
  },
);

test.each([
  ['no query', 'nearest'],
  ['a missing k', 'nearest?q=1,2,3'],
  ['k 0', 'nearest?q=1,2,3&k=0'],
  ['k 101', 'nearest?q=1,2,3&k=101'],
  ['a non-numeric k', 'nearest?q=1,2,3&k=abc'],
  ['a non-numeric q component', 'nearest?q=1,a,3&k=1'],
  ['a q of the wrong dimension', 'nearest?q=1,2&k=1'],
  ['a zero q vector', 'nearest?q=0,0,0&k=1'],
])('nearest answers 400 for %s', async (_label, query) => {
  const status = await withGateway(async (base) => {
    await post(base, { id: 1, embedding: [1, 2, 3] });
    return (await fetch(`${base}/api/vectors/${query}`)).status;
  });
  expect(status).toBe(400);
});
