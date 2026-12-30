'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const FD = load(['util', 'png', 'icons', 'shapes', 'render', 'sanitize', 'model', 'layout', 'mermaid', 'templates']);

test('ships the four starter templates', () => {
  assert.deepEqual(Array.from(FD.templates, (t) => t.id), ['basic', 'api', 'swimlane', 'uml']);
});

for (const t of FD.templates) {
  test(`template "${t.id}" is a valid, connected diagram`, () => {
    const doc = t.build();
    const { doc: clean, warnings } = FD.sanitizeDoc(JSON.parse(JSON.stringify(doc)));
    assert.deepEqual(Array.from(warnings), []);
    assert.equal(clean.nodes.length, doc.nodes.length);
    assert.equal(clean.edges.length, doc.edges.length);
    assert.ok(clean.nodes.length >= 4 && clean.edges.length >= 3);
    const ids = new Set(clean.nodes.map((n) => n.id));
    for (const e of clean.edges) assert.ok(ids.has(e.source.node) && ids.has(e.target.node), `edge ${e.id} is attached`);
  });
}
