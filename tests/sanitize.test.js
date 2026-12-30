'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load.js');

const FD = load();

test('parseJSON drops prototype-polluting keys at every depth', () => {
  const v = FD.parseJSON('{"a":1,"__proto__":{"polluted":true},"b":{"constructor":{"prototype":{"x":1}},"c":2}}');
  assert.deepEqual(plain(v), { a: 1, b: { c: 2 } });
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(v, '__proto__'), false);
});

test('parseJSON rejects documents nested deeper than the limit', () => {
  const deep = '['.repeat(200) + ']'.repeat(200);
  assert.throws(() => FD.parseJSON(deep), (e) => e.name === 'ImportError' && /nested too deeply/.test(e.message));
  // Brackets inside strings don't count.
  assert.deepEqual(plain(FD.parseJSON(JSON.stringify({ s: '['.repeat(500) }))), { s: '['.repeat(500) });
  assert.doesNotThrow(() => FD.parseJSON('['.repeat(60) + ']'.repeat(60)));
});

test('parseJSON reports malformed JSON as an ImportError', () => {
  assert.throws(() => FD.parseJSON('{"a":'), (e) => e.name === 'ImportError');
});

test('safeCopy strips dangerous keys from objects built in code', () => {
  const o = JSON.parse('{"ok":1,"__proto__":{"bad":1}}');
  assert.deepEqual(plain(FD.safeCopy(o)), { ok: 1 });
});

test('sanitizeDoc rejects things that are not diagrams', () => {
  for (const bad of [null, 42, 'x', [], { nodes: 'x' }, { nodes: [], edges: {} }]) {
    assert.throws(() => FD.sanitizeDoc(bad), (e) => e.name === 'ImportError', JSON.stringify(bad));
  }
});

test('sanitizeDoc resets unsafe styles, unknown types and dangling connectors', () => {
  const { doc, warnings } = FD.sanitizeDoc({
    version: 3,
    nodes: [
      { id: 'a', type: 'nope', x: 0, y: 0, w: 10, h: 10, text: 'A', style: { fill: 'url(javascript:alert(1))', stroke: '#123456' } },
      { id: 'b', type: 'process', x: 5, y: 5, w: -5, h: 1e9, text: 'B' },
      { id: 'c', type: 'process', x: 'NaN', y: 1e12, text: 'C' },
    ],
    edges: [
      { id: 'e1', source: { node: 'a' }, target: { node: 'b' } },
      { id: 'e2', source: { node: 'ghost' }, target: { node: 'a' } },
    ],
  }, { strict: false });
  assert.equal(doc.version, FD.SCHEMA_VERSION);
  assert.equal(doc.nodes[0].type, 'rect');
  assert.equal(doc.nodes[0].style.fill, '#ffffff');
  assert.equal(doc.nodes[0].style.stroke, '#123456');
  assert.equal(doc.nodes.length, 2, 'shape with impossible coordinates is skipped');
  assert.ok(doc.nodes[1].w > 0 && doc.nodes[1].h < 1e6, 'sizes are clamped');
  assert.deepEqual(plain(doc.edges.map((e) => e.id)), ['e1']);
  assert.ok(warnings.some((w) => /unknown type/.test(w)));
  assert.ok(warnings.some((w) => /missing or invalid ends/.test(w)));
});

test('sanitizeDoc only accepts data: images', () => {
  const { doc } = FD.sanitizeDoc({
    version: 3,
    nodes: [
      { id: 'i1', type: 'image', x: 0, y: 0, w: 10, h: 10, style: { src: 'https://evil.example/x.png' } },
      { id: 'i2', type: 'image', x: 0, y: 0, w: 10, h: 10, style: { src: 'data:image/svg+xml;base64,PHN2Zz4=' } },
      { id: 'i3', type: 'image', x: 0, y: 0, w: 10, h: 10, style: { src: 'data:image/png;base64,iVBORw0KGgo=' } },
    ],
    edges: [],
  }, { strict: false });
  assert.deepEqual(plain(doc.nodes.map((n) => n.id)), ['i3'], 'remote and SVG images are dropped');
  assert.ok(doc.nodes[0].style.src.startsWith('data:image/png'));
});

test('labels are escaped when rendered', () => {
  const n = FD.store.makeNode('process', 0, 0, { text: '<script>alert(1)</script>' });
  const svg = FD.renderNode(n);
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;'));
});

test('migrations bring old documents up to the current schema', () => {
  const { raw, newer } = FD.migrateDoc({ version: 1, nodes: [], edges: [] });
  assert.equal(raw.version, FD.SCHEMA_VERSION);
  assert.equal(newer, false);
  assert.equal(typeof raw.settings, 'object');
  // Every version below the current one has a migration step.
  for (let v = 1; v < FD.SCHEMA_VERSION; v++) assert.equal(typeof FD.MIGRATIONS[v], 'function', `migration ${v}`);
});

test('documents from a newer version load with a warning', () => {
  const { doc, warnings } = FD.sanitizeDoc({ version: FD.SCHEMA_VERSION + 1, nodes: [], edges: [] }, { strict: false });
  assert.equal(doc.version, FD.SCHEMA_VERSION);
  assert.ok(warnings.some((w) => /newer/i.test(w)));
});
