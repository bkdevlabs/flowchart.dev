/* flowchart.dev — minimal, defensive PNG chunk reader/writer.
 * Exported PNGs carry the editable diagram in a tEXt chunk (keyword
 * "flowchartdev", value = base64 of the UTF-8 JSON), so importing the PNG —
 * or its embed code — restores the diagram. Pixels are never interpreted.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const KEYWORD = 'flowchartdev';
  const MAX_CHUNKS = 100000;

  const png = (FD.png = { KEYWORD });

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (bytes, start, end) => {
    let c = 0xffffffff;
    for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  png.isPNG = (bytes) => bytes.length >= 8 && SIG.every((b, i) => bytes[i] === b);

  const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ascii = (b, s, e) => { let out = ''; for (let i = s; i < e; i++) out += String.fromCharCode(b[i]); return out; };

  /** Walk the chunks with strict bounds checks. Throws on malformed files. */
  png.chunks = (bytes) => {
    if (!png.isPNG(bytes)) throw new FD.ImportError('This is not a valid PNG file.');
    const out = [];
    let i = 8;
    while (i < bytes.length) {
      if (out.length > MAX_CHUNKS) throw new FD.ImportError('The PNG file is malformed.');
      if (i + 12 > bytes.length) throw new FD.ImportError('The PNG file is truncated or corrupted.');
      const len = u32(bytes, i);
      const type = ascii(bytes, i + 4, i + 8);
      if (!/^[A-Za-z]{4}$/.test(type) || len > bytes.length - i - 12) throw new FD.ImportError('The PNG file is truncated or corrupted.');
      const dataStart = i + 8, dataEnd = dataStart + len;
      out.push({ type, start: i, dataStart, dataEnd, crcOk: crc32(bytes, i + 4, dataEnd) === u32(bytes, dataEnd) });
      i = dataEnd + 4;
      if (type === 'IEND') break;
    }
    if (!out.length || out[0].type !== 'IHDR') throw new FD.ImportError('The PNG file is malformed.');
    return out;
  };

  /** Return the embedded diagram text, or null when the PNG has none. */
  png.readDiagram = (bytes) => {
    for (const c of png.chunks(bytes)) {
      if (c.type !== 'tEXt') continue;
      const zero = bytes.indexOf(0, c.dataStart);
      if (zero < 0 || zero >= c.dataEnd) continue;
      if (ascii(bytes, c.dataStart, zero) !== KEYWORD) continue;
      if (!c.crcOk) throw new FD.ImportError('The diagram data inside this PNG is corrupted.', 'The file may have been modified or partially downloaded.');
      const b64 = ascii(bytes, zero + 1, c.dataEnd);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw new FD.ImportError('The diagram data inside this PNG is corrupted.');
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(FD.base64ToBytes(b64));
      } catch (e) {
        throw new FD.ImportError('The diagram data inside this PNG is corrupted.');
      }
    }
    return null;
  };

  /** Insert a tEXt chunk carrying `text` right after IHDR. */
  png.embedDiagram = (bytes, text) => {
    const chunks = png.chunks(bytes);
    const ihdr = chunks[0];
    const payload = KEYWORD + '\0' + FD.bytesToBase64(new TextEncoder().encode(text));
    const len = payload.length;
    const chunk = new Uint8Array(12 + len);
    chunk[0] = len >>> 24; chunk[1] = (len >>> 16) & 255; chunk[2] = (len >>> 8) & 255; chunk[3] = len & 255;
    const head = 'tEXt' + payload;
    for (let i = 0; i < head.length; i++) chunk[4 + i] = head.charCodeAt(i);
    const crc = crc32(chunk, 4, 8 + len);
    chunk[8 + len] = crc >>> 24; chunk[9 + len] = (crc >>> 16) & 255; chunk[10 + len] = (crc >>> 8) & 255; chunk[11 + len] = crc & 255;
    const at = ihdr.dataEnd + 4;
    const out = new Uint8Array(bytes.length + chunk.length);
    out.set(bytes.subarray(0, at), 0);
    out.set(chunk, at);
    out.set(bytes.subarray(at), at + chunk.length);
    return out;
  };
})();
