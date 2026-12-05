import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rawRequest, runGateway, withGatewayBase } from './support.js';

const manifest = JSON.stringify({
  name: 'acme_remote',
  exposes: { './widget': './widget.js' },
  shared: {},
});
const moduleSource = "export const marker = 'extension-remote-ok';\n";

const snapshot = async (res: Response) => ({
  status: res.status,
  type: res.headers.get('content-type'),
  cache: res.headers.get('cache-control'),
  etag: res.headers.get('etag'),
  body: await res.text(),
});

test('a file under base/plugins is served over http with the embedded-asset rules, and a directory is not listed', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    const outcome = await runGateway(dir, port, async (base) => {
      const remoteUrl = `${base}/plugins/acme-remote/0123abcd/remoteEntry.json`;
      const moduleUrl = `${base}/plugins/acme-remote/0123abcd/widget.js`;
      const before = await snapshot(await fetch(remoteUrl));
      const versionDir = join(dir, 'plugins', 'acme-remote', '0123abcd');
      await mkdir(versionDir, { recursive: true });
      await writeFile(join(versionDir, 'remoteEntry.json'), manifest);
      await writeFile(join(versionDir, 'widget.js'), moduleSource);
      const entry = await snapshot(await fetch(remoteUrl));
      const revalidated = await snapshot(
        await fetch(remoteUrl, {
          headers: { 'If-None-Match': entry.etag ?? '' },
        }),
      );
      const mod = await snapshot(await fetch(moduleUrl));
      const listing = await snapshot(
        await fetch(`${base}/plugins/acme-remote/`),
      );
      return { before, entry, revalidated, mod, listing };
    });
    expect(outcome.before.status).toBe(404);
    expect(outcome.entry.status).toBe(200);
    expect(outcome.entry.type).toContain('application/json');
    expect(outcome.entry.cache).toBe('no-cache');
    expect(outcome.entry.etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(outcome.entry.body).toBe(manifest);
    expect(outcome.revalidated.status).toBe(304);
    expect(outcome.mod.status).toBe(200);
    expect(outcome.mod.type).toContain('text/javascript');
    expect(outcome.mod.body).toBe(moduleSource);
    expect(outcome.listing.status).toBe(404);
  });
});

test('a traversal path and a missing plugins dir are rejected without leaking a path', async () => {
  await withGatewayBase(async ({ dir, port }) => {
    const responses = await runGateway(dir, port, async (base) => [
      await rawRequest(base, '/plugins/../api-gateway'),
      await rawRequest(base, '/plugins/%2e%2e/%2e%2e/api-gateway'),
      await rawRequest(base, '/plugins/acme-remote/0123abcd/remoteEntry.json'),
    ]);
    expect(responses.map((res) => res.status)).toEqual([400, 400, 404]);
    for (const res of responses) {
      expect(res.body).not.toContain(dir);
      expect(res.body).not.toContain('plugins');
      expect(res.body).not.toContain('api-gateway');
    }
  });
});
