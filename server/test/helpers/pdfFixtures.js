// Small, real PDFs built in memory, so tests of PDF handling need no binary fixtures.
const crypto = require('crypto');
const zlib = require('zlib');

const TEXT = 'BT /F1 24 Tf 72 700 Td (Fractions are parts of a whole) Tj ET';
const SHAPE = '72 72 200 200 re f';
// A 1x1 grey inline image: what a scanned page is, as far as the parser is concerned.
const IMAGE = 'q 200 0 0 200 72 500 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q';

// The standard security handler's password padding (PDF 32000-1, 7.6.3.3).
const PADDING = Buffer.from(
  '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
  'hex'
);

function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(data.map((byte) => {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    return byte ^ s[(s[i] + s[j]) & 255];
  }));
}

const md5 = (...parts) => crypto.createHash('md5').update(Buffer.concat(parts)).digest();

// 40-bit /Encrypt entries. 'user' needs a password to open; 'owner' opens without one and only restricts use.
function encryption(kind) {
  const owner = Buffer.alloc(32, 0x41);
  const permissions = Buffer.alloc(4);
  permissions.writeInt32LE(-44);
  const id = Buffer.alloc(16, 0x42);
  const key = md5(PADDING, owner, permissions, id).subarray(0, 5);
  const user = kind === 'owner' ? rc4(key, PADDING) : Buffer.alloc(32, 0x43);
  return {
    dictionary: `<< /Filter /Standard /V 1 /R 2 /P -44 /O <${owner.toString('hex')}> /U <${user.toString('hex')}> >>`,
    id: `[<${id.toString('hex')}> <${id.toString('hex')}>]`,
    // Each stream of an encrypted file is encrypted with a key derived from its object number.
    encryptStream(objectNumber, content) {
      const number = Buffer.from([objectNumber & 255, objectNumber >> 8, 0, 0, 0]);
      return rc4(md5(key, number).subarray(0, 10), Buffer.from(content, 'latin1')).toString('latin1');
    },
  };
}

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

/**
 * One PDF page per entry in `pages`, each entry being that page's content stream ('' is a blank page). `compress`
 * deflates the streams, which lets a tiny file inflate to a huge one; an entry may then be a Buffer.
 */
function buildPdf(pages = [TEXT], { encrypt, compress, font = FONT } = {}) {
  const security = encrypt ? encryption(encrypt) : null;
  const pageIds = pages.map((_, i) => 4 + i * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    font,
  ];
  pages.forEach((plain, i) => {
    const data = compress ? zlib.deflateSync(plain).toString('latin1') : plain;
    const content = security ? security.encryptStream(pageIds[i] + 1, data) : data;
    const filter = compress ? ' /Filter /FlateDecode' : '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, 'latin1')}${filter} >>\nstream\n${content}\nendstream`
    );
  });
  if (security) objects.push(security.dictionary);

  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xrefAt = body.length;
  const size = objects.length + 1;
  body += `xref\n0 ${size}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const extra = security ? ` /Encrypt ${objects.length} 0 R /ID ${security.id}` : '';
  body += `trailer\n<< /Size ${size} /Root 1 0 R${extra} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

module.exports = { buildPdf, TEXT, SHAPE, IMAGE };
