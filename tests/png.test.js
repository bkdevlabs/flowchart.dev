'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const FD = load();
// A valid 1×1 PNG.
const PIXEL = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

test('a plain PNG carries no diagram', () => {
  assert.equal(FD.png.isPNG(PIXEL), true);
  assert.equal(FD.png.readDiagram(PIXEL), null);
});

test('diagram text survives a PNG embed/read round trip (including Unicode)', () => {
  const text = JSON.stringify({ version: FD.SCHEMA_VERSION, title: 'Ünïcødé → ✓ 流程图', nodes: [], edges: [] });
  const out = FD.png.embedDiagram(PIXEL, text);
  assert.equal(out.length > PIXEL.length, true);
  assert.equal(FD.png.readDiagram(out), text);
  // Still a structurally valid PNG: IHDR first, IEND last, every CRC intact.
  const chunks = FD.png.chunks(out);
  assert.equal(chunks[0].type, 'IHDR');
  assert.equal(chunks[chunks.length - 1].type, 'IEND');
  assert.ok(chunks.every((c) => c.crcOk));
});

test('a tampered diagram chunk is reported as corrupted', () => {
  const out = FD.png.embedDiagram(PIXEL, '{"version":3,"nodes":[],"edges":[]}');
  const c = FD.png.chunks(out).find((x) => x.type === 'tEXt');
  out[c.dataEnd - 2] ^= 1; // flip a bit in the payload, CRC no longer matches
  assert.throws(() => FD.png.readDiagram(out), (e) => e.name === 'ImportError' && /corrupted/.test(e.message));
});

test('malformed PNGs are rejected without reading past the buffer', () => {
  assert.throws(() => FD.png.chunks(new Uint8Array([1, 2, 3])), (e) => e.name === 'ImportError');
  assert.throws(() => FD.png.chunks(PIXEL.slice(0, 20)), (e) => e.name === 'ImportError');
  const huge = PIXEL.slice();
  huge[8] = 0x7f; // IHDR length → ~2 GB
  assert.throws(() => FD.png.chunks(huge), (e) => e.name === 'ImportError');
});
