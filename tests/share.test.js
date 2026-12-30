'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const FD = load();

test('share links round-trip a diagram through deflate + base64url', async () => {
  const { doc } = FD.mermaid.toDoc(FD.mermaid.parse('flowchart TD\n A[Start] --> B{Ok?} -->|yes| C[Done]'), { title: 'Shared' });
  const code = await FD.share.encode(doc);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = await FD.share.decode(code);
  assert.equal(back.kind, 'diagram');
  assert.equal(back.doc.nodes.length, 3);
  assert.equal(back.doc.edges.length, 2);
  assert.deepEqual(back.doc.nodes.map((n) => n.text), doc.nodes.map((n) => n.text));
});

test('garbage share links are rejected with a friendly error', async () => {
  await assert.rejects(FD.share.decode('not-a-real-diagram'), (e) => e.name === 'ImportError');
  await assert.rejects(FD.share.decode('!!!'), (e) => e.name === 'ImportError');
});
