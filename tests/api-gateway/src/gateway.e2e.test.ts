import { expect, test } from 'bun:test';
import { rawRequest, withGateway } from './support.js';

test('GET /api/health answers 200 with JSON status ok', async () => {
  const res = await withGateway((base) => fetch(`${base}/api/health`));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('GET / serves the Angular index', async () => {
  const res = await withGateway((base) => fetch(`${base}/`));
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
  expect(html).toContain('<app-root>');
});

test('a hashed JS asset named by the index is served as JavaScript', async () => {
  const { src, res } = await withGateway(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const found = /src="(main-[A-Za-z0-9]+\.js)"/.exec(html)?.[1];
    return { src: found, res: await fetch(`${base}/${found}`) };
  });
  expect(src).toBeDefined();
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toContain('immutable');
});

test('a missing asset answers 404', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/missing.js`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).not.toContain('text/html');
});

test('an unknown route with Accept text/html falls back to the index', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/some/route`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('<app-root>');
});

test('GET /api/nope answers the Nest JSON 404', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/api/nope`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(await res.json()).toMatchObject({ statusCode: 404 });
});

test('ngsw.json is served with no-cache as valid JSON listing the index', async () => {
  const res = await withGateway((base) => fetch(`${base}/ngsw.json`));
  const body = (await res.json()) as { index: string; assetGroups: unknown[] };
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/json');
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(body.index).toBe('/index.html');
  expect(JSON.stringify(body)).toContain('/index.html');
});

test('the service worker script is served as JavaScript with no-cache', async () => {
  const res = await withGateway((base) => fetch(`${base}/ngsw-worker.js`));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/javascript');
  expect(res.headers.get('cache-control')).toBe('no-cache');
});

test('the manifest is served as a web manifest with no-cache and is linked by the index', async () => {
  const { html, res } = await withGateway(async (base) => ({
    html: await (await fetch(`${base}/`)).text(),
    res: await fetch(`${base}/manifest.webmanifest`),
  }));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain(
    'application/manifest+json',
  );
  expect(res.headers.get('cache-control')).toBe('no-cache');
  expect(html).toContain('rel="manifest"');
});

test('an unknown /api path is never answered with the index', async () => {
  const res = await withGateway((base) =>
    fetch(`${base}/api/ngsw.json`, { headers: { Accept: 'text/html' } }),
  );
  expect(res.status).toBe(404);
  expect(res.headers.get('content-type')).not.toContain('text/html');
  expect(res.headers.get('x-served-by')).toBeNull();
});

test.each([
  ['%2f', '/a%2fb'],
  ['%5c', '/a%5cb'],
  ['%00', '/a%00b'],
  ['a backslash', '/a\\b'],
  ['a .. segment', '/a/../b'],
])('a path with %s answers 400', async (_label, path) => {
  const res = await withGateway((base) => rawRequest(base, path));
  expect(res.status).toBe(400);
});

test('HEAD on the index answers the GET headers with no body', async () => {
  const outcome = await withGateway(async (base) => {
    const get = await fetch(`${base}/`);
    const getBody = await get.arrayBuffer();
    const head = await fetch(`${base}/`, { method: 'HEAD' });
    return {
      getLength: getBody.byteLength,
      getEtag: get.headers.get('etag'),
      status: head.status,
      type: head.headers.get('content-type'),
      length: head.headers.get('content-length'),
      etag: head.headers.get('etag'),
      body: await head.text(),
    };
  });
  expect(outcome.status).toBe(200);
  expect(outcome.type).toContain('text/html');
  expect(outcome.length).toBe(String(outcome.getLength));
  expect(outcome.etag).toBe(outcome.getEtag);
  expect(outcome.body).toBe('');
});

test.each([
  ['an equal entity tag', (etag: string) => etag, 304],
  ['a list that holds it', (etag: string) => `"0000", ${etag}`, 304],
  ['*', () => '*', 304],
  ['a weak tag of it', (etag: string) => `W/${etag}`, 304],
  ['another tag only', () => '"0000"', 200],
])(
  'If-None-Match with %s answers %d on the index',
  async (_label, header, status) => {
    const outcome = await withGateway(async (base) => {
      const first = await fetch(`${base}/`);
      await first.arrayBuffer();
      const etag = first.headers.get('etag') ?? '';
      const res = await fetch(`${base}/`, {
        headers: { 'If-None-Match': header(etag) },
      });
      return { status: res.status, body: await res.text() };
    });
    expect(outcome.status).toBe(status);
    expect(outcome.body === '').toBe(status === 304);
  },
);
