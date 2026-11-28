// G2.3 probe: prints what Bun.embeddedFiles exposes. No Nest, no fs.
const rows = Bun.embeddedFiles.map((blob) => ({
  name: (blob as Blob & { name?: string }).name ?? null,
  size: blob.size,
  type: blob.type,
}));
console.log(JSON.stringify({ count: rows.length, rows }, null, 1));
