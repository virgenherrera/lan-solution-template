export interface AssetDescriptor {
  readonly mediaType: string;
  readonly byteLength: number;
  readonly blob: Blob;
}

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  map: 'application/json; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  wasm: 'application/wasm',
  txt: 'text/plain; charset=utf-8',
};

function mediaTypeOf(url: string): string {
  const ext = url.slice(url.lastIndexOf('.') + 1).toLowerCase();
  return MEDIA_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * Builds the public-URL index from the embedded blobs. `bun build --compile --asset=<dir>` names every
 * blob `<basename(dir)>/<relative path>`; the first segment is dropped to obtain the public URL.
 * No filesystem access: only `blob.name` and `blob.size` are read.
 */
export function buildAssetIndex(
  blobs: readonly Blob[],
): ReadonlyMap<string, AssetDescriptor> {
  const index = new Map<string, AssetDescriptor>();
  for (const blob of blobs) {
    const name = (blob as Blob & { readonly name?: string }).name;
    if (name === undefined || !name.includes('/')) {
      throw new Error(`embedded asset without a nested name: ${String(name)}`);
    }
    const url = name.slice(name.indexOf('/'));
    if (index.has(url)) {
      throw new Error(`duplicate embedded asset url: ${url}`);
    }
    index.set(url, {
      mediaType: mediaTypeOf(url),
      byteLength: blob.size,
      blob,
    });
  }
  return index;
}
