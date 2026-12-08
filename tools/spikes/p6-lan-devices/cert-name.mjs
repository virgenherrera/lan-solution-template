import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';

const pem = readFileSync(process.argv[2], 'utf8');
const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
const cert = new X509Certificate(pem);

const tlv = (buf, offset) => {
  let length = buf[offset + 1];
  let header = 2;
  if (length & 0x80) {
    const bytes = length & 0x7f;
    length = 0;
    for (let i = 0; i < bytes; i += 1) length = length * 256 + buf[offset + 2 + i];
    header = 2 + bytes;
  }
  return { tag: buf[offset], start: offset, contentStart: offset + header, end: offset + header + length };
};

const children = (buf, parent) => {
  const out = [];
  for (let cursor = parent.contentStart; cursor < parent.end; ) {
    const node = tlv(buf, cursor);
    out.push(node);
    cursor = node.end;
  }
  return out;
};

const tbs = children(der, tlv(der, 0))[0];
const fields = children(der, tbs);
const subject = fields[0].tag === 0xa0 ? fields[5] : fields[4];
const digest = createHash('md5').update(der.subarray(subject.start, subject.end)).digest();
const hash = digest.readUInt32LE(0).toString(16).padStart(8, '0');

process.stdout.write(`${hash}.0\n`);
process.stderr.write(`subject=${cert.subject.replace(/\n/g, ', ')}\n`);
