import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { type AssetDescriptor } from './asset-index.js';
import { ASSET_SOURCE, type AssetSource } from './asset-source.tokens.js';
import { requestPathSchema } from './serve-blob.schema.js';

export type Resolution =
  | {
      readonly kind: 'hit';
      readonly url: string;
      readonly asset: AssetDescriptor;
    }
  | { readonly kind: 'miss' }
  | { readonly kind: 'pass' }
  | { readonly kind: 'bad' };

const HASHED_NAME = /-([A-Za-z0-9]{8})\.[a-z0-9]+$/;
const INDEX_URL = '/index.html';
const ALWAYS_REVALIDATE = new Set([
  INDEX_URL,
  '/ngsw-worker.js',
  '/ngsw.json',
  '/manifest.webmanifest',
]);

function isHashed(url: string): boolean {
  const hash = HASHED_NAME.exec(url)?.[1];
  return hash !== undefined && /[0-9A-Z]/.test(hash);
}

@Injectable()
export class ServeBlobProvider {
  private readonly assets: ReadonlyMap<string, AssetDescriptor>;
  private readonly etags = new Map<string, string>();

  constructor(@Inject(ASSET_SOURCE) source: AssetSource) {
    this.assets = source.index();
  }

  resolve(rawUrl: string, accept: string | undefined): Resolution {
    const queryAt = rawUrl.indexOf('?');
    const rawPath = queryAt === -1 ? rawUrl : rawUrl.slice(0, queryAt);
    const parsed = requestPathSchema.safeParse(rawPath);
    if (!parsed.success) {
      return { kind: 'bad' };
    }
    const path = parsed.data;
    const segments = path.split('/').slice(1);
    if (path === '/api' || path.startsWith('/api/')) {
      return { kind: 'pass' };
    }
    const url = path === '/' ? INDEX_URL : path;
    const exact = this.assets.get(url);
    if (exact !== undefined) {
      return { kind: 'hit', url, asset: exact };
    }
    const last = segments.at(-1) ?? '';
    const isNavigation =
      !last.includes('.') && (accept ?? '').includes('text/html');
    const index = this.assets.get(INDEX_URL);
    if (isNavigation && index !== undefined) {
      return { kind: 'hit', url: INDEX_URL, asset: index };
    }
    return { kind: 'miss' };
  }

  cacheControl(url: string): string {
    return !ALWAYS_REVALIDATE.has(url) && isHashed(url)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
  }

  async bytes(asset: AssetDescriptor): Promise<Uint8Array> {
    return new Uint8Array(await asset.blob.arrayBuffer());
  }

  async etag(url: string, asset: AssetDescriptor): Promise<string> {
    const cached = this.etags.get(url);
    if (cached !== undefined) {
      return cached;
    }
    const digest = createHash('sha256')
      .update(await this.bytes(asset))
      .digest('hex')
      .slice(0, 32);
    const etag = `"${digest}"`;
    this.etags.set(url, etag);
    return etag;
  }
}
