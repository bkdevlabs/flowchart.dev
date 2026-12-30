'use strict';
/* Faithful Mermaid round trips: the code drawer edits the user's code instead of regenerating
 * it, and applying code never deletes what Mermaid can't express. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load.js');

const FD = load();
const mm = FD.mermaid;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** What the code drawer does when code is applied: prevText is the code shown before the edit. */
function apply(text, base = null, prevText = base && base.mermaid) {
  const prev = prevText ? mm.parse(prevText) : null;
  const res = mm.toDoc(mm.parse(text), { base, prev: prev || (base ? { nodes: [], edges: [], groups: [] } : null) });
  res.doc.mermaid = text;
  return res;
}
/** What the code drawer shows for the canvas. */
const code = (doc) => mm.sync(doc.mermaid || '', doc).code;
const byText = (doc, t) => doc.nodes.find((n) => n.text === t);

test('code edits keep pictures and connectors with a loose end', () => {
  const src = 'flowchart TD\n  A[Login] --> B[Home]\n';
  const { doc } = apply(src);
  doc.nodes.push({ id: 'pic', type: 'image', x: 400, y: 0, w: 40, h: 40, text: '', style: { src: PNG } });
  doc.edges.push({ id: 'loose', source: { node: byText(doc, 'Home').id, port: 's' }, target: { x: 500, y: 500 }, label: '', style: {} });
  doc.edges.push({ id: 'toPic', source: { node: byText(doc, 'Login').id }, target: { node: 'pic' }, label: '', style: {} });
  const base = FD.sanitizeDoc(doc).doc;
  const shown = code(base);
  assert.equal(shown, src, 'pictures and loose ends are not written as Mermaid');

  const r = apply(shown.replace('Home', 'Dashboard'), base, shown);
  const ids = plain(r.doc.nodes.map((n) => n.id));
  assert.ok(ids.includes('pic'), 'picture kept');
  assert.ok(r.doc.edges.some((e) => e.id === 'loose'), 'loose connector kept');
  assert.ok(r.doc.edges.some((e) => e.id === 'toPic'), 'connector to a picture kept');
  assert.deepEqual(plain(r.removed), { nodes: 0, edges: 0 });
  assert.equal(r.kept.pictures, 1);
});

test('only what was deleted from the code is removed, and it is reported', () => {
  const src = 'flowchart TD\n  A --> B\n  B --> C\n';
  const { doc } = apply(src);
  // a shape added on the canvas since the code was last shown is not "deleted from the code"
  doc.nodes.push(FD.store.makeNode('process', 600, 0, { text: 'New' }));
  const base = FD.sanitizeDoc(doc).doc;
  const r = apply('flowchart TD\n  A --> B\n', base, src);
  assert.deepEqual(plain(r.doc.nodes.map((n) => n.text).sort()), ['A', 'B', 'New']);
  assert.deepEqual(plain(r.removed), { nodes: 1, edges: 1 });
});

test('valid Mermaid that used to lose connections', () => {
  const cases = [
    ['flowchart LR\n  my-node --> other-node', [['my-node', 'other-node']]],
    ['flowchart LR\n  A -- yes -->B', [['A', 'B', 'yes']]],
    ['flowchart LR\n  A e1@--> B', [['A', 'B']]],
    ['flowchart LR\n  A["line one\nline two"] --> B', [['A', 'B']]],
    ['flowchart LR\n  A-->B-->C', [['A', 'B'], ['B', 'C']]],
    ['flowchart LR\n  a.b --> c_d', [['a.b', 'c_d']]],
    ['flowchart LR\n  A -.text.-> B', [['A', 'B', 'text']]],
    ['flowchart LR\n  A == big ==> B', [['A', 'B', 'big']]],
    ['flowchart LR\n  A <--> B', [['A', 'B']]],
    ['flowchart LR\n  A --o B --x C', [['A', 'B'], ['B', 'C']]],
    ['flowchart LR\n  A ---> B', [['A', 'B']]],
    ['flowchart LR\n  A -->|"quoted | pipe"| B', [['A', 'B', 'quoted | pipe']]],
  ];
  for (const [src, want] of cases) {
    const g = plain(mm.parse(src));
    assert.deepEqual(g.errors, [], src);
    assert.deepEqual(g.edges.map((e) => [e.from, e.to, ...(e.label ? [e.label] : [])]), want, src);
  }
  const g = plain(mm.parse('flowchart LR\n  A e1@--> B'));
  assert.equal(g.edges[0].mid, 'e1');
  assert.equal(plain(mm.parse('flowchart LR\n  A["line one\nline two"] --> B')).nodes[0].label, 'line one\nline two');
  const arrows = plain(mm.parse('flowchart LR\n A <--> B\n C --o D\n E --x F').edges);
  assert.deepEqual(arrows.map((e) => [e.startArrow, e.endArrow]), [['arrow', 'arrow'], ['none', 'circle'], ['none', 'cross']]);
});

test('a canvas edit keeps ids, comments, style lines and formatting', () => {
  const src = [
    '%% login flow',
    'flowchart LR',
    '    A[Login] -->|ok| B(Home)   %% happy path',
    '    B --> C{Admin?}',
    '    style A fill:#f9f,stroke:#333',
    '    classDef warn fill:#fee',
    '    class C warn',
    '    click B "https://example.com"',
    '    linkStyle 1 stroke:red',
    '',
  ].join('\n');
  const { doc } = apply(src);
  assert.equal(code(doc), src, 'nothing changed → byte-for-byte the same');

  byText(doc, 'Home').text = 'Dashboard';
  const out = code(doc);
  assert.equal(out, src.replace('B(Home)', 'B(Dashboard)'), 'only the label changed');
  assert.match(out, /A\[Login\]/);
  assert.match(out, /style A fill/);
  assert.match(out, /%% happy path/);
});

test('canvas edits patch shapes, links, deletions and additions in place', () => {
  const src = 'flowchart TD\n  A[Start] --> B[Work]\n  B --> C[End]\n  %% keep me\n  style C fill:#eee\n  linkStyle 1 stroke:red\n';
  const { doc } = apply(src);
  // delete A (and its link), change B into a decision, add a shape and a link
  const a = byText(doc, 'Start');
  doc.nodes = doc.nodes.filter((n) => n !== a);
  doc.edges = doc.edges.filter((e) => e.source.node !== a.id);
  byText(doc, 'Work').type = 'decision';
  const n = FD.store.makeNode('process', 0, 400, { text: 'Audit log' });
  doc.nodes.push(n);
  doc.edges.push(FD.store.makeEdge({ node: byText(doc, 'End').id }, { node: n.id }, { label: 'then' }));
  const out = code(doc);
  assert.equal(out, 'flowchart TD\n  B{Work}\n  B --> C[End]\n  auditLog[Audit log]\n  C -->|then| auditLog\n  %% keep me\n  style C fill:#eee\n  linkStyle 0 stroke:red\n');
  const g = plain(mm.parse(out));
  assert.deepEqual(g.errors, []);
});

test('labels keep their text: List<String>, quotes, entities', () => {
  const src = 'flowchart LR\n  A["List<String>"] --> B[Map&lt;K, V&gt;]\n  C["say #quot;hi#quot;"]\n';
  const g = plain(mm.parse(src));
  assert.deepEqual(g.nodes.map((v) => v.label), ['List<String>', 'Map<K, V>', 'say "hi"']);
  assert.equal(plain(mm.parse('flowchart LR\n  A[List<String>]')).nodes[0].label, 'List<String>', 'unquoted too');
  const { doc } = apply(src);
  // an unrelated code edit leaves the labels alone
  const r = apply(src + '  C --> D\n', doc, src);
  assert.deepEqual(plain(r.doc.nodes.map((x) => x.text).sort()), ['D', 'List<String>', 'Map<K, V>', 'say "hi"']);
  // and a fresh export writes them so Mermaid reads them back the same
  const fresh = mm.stringify(r.doc).code;
  assert.deepEqual(plain(mm.parse(fresh).nodes.map((v) => v.label ?? v.id).sort()), ['D', 'List<String>', 'Map<K, V>', 'say "hi"']);
  // formatting tags are still dropped
  assert.equal(mm.cleanLabel('<b>bold</b> and <img src=x onerror=alert(1)>'), 'bold and');
});

test('shapes without labels are written as valid Mermaid', () => {
  const doc = FD.store.blankDoc();
  doc.nodes.push(FD.store.makeNode('process', 0, 0, { text: '' }), FD.store.makeNode('decision', 0, 200, { text: '' }));
  const out = mm.stringify(doc).code;
  assert.doesNotMatch(out, /\[""\]|\{""\}/);
  assert.match(out, /\[" "\]/);
  assert.equal(plain(mm.parse(out)).nodes.length, 2);
});

test('the shape of a node survives when Mermaid has no bracket for it', () => {
  const doc = FD.store.blankDoc();
  doc.nodes.push(FD.store.makeNode('document', 0, 0, { text: 'Spec' }));
  const out = mm.stringify(doc).code;
  assert.match(out, /@\{ shape: doc, label: "Spec" \}/);
  assert.equal(plain(mm.parse(out)).nodes[0].type, 'document');
});

test('subgraphs: new shapes go inside the right one, deleted ones disappear', () => {
  const src = 'flowchart TD\n  subgraph api [API]\n    A --> B\n  end\n  subgraph db [Data]\n    C\n  end\n  B --> C\n';
  const { doc } = apply(src);
  const api = doc.nodes.find((n) => n.mid === 'api');
  const n = FD.store.makeNode('process', api.x + api.w / 2 - 30, api.y + api.h / 2 - 10, { text: 'Cache', w: 20, h: 20 });
  doc.nodes.push(n);
  const dbc = doc.nodes.find((x) => x.mid === 'db');
  doc.nodes = doc.nodes.filter((x) => x !== dbc);
  const out = code(doc);
  assert.equal(out, 'flowchart TD\n  subgraph api [API]\n    A --> B\n    cache[Cache]\n  end\n    C\n  B --> C\n');
  const g = plain(mm.parse(out));
  assert.deepEqual(g.groups.map((x) => [x.id, x.members.sort()]), [['api', ['A', 'B', 'cache']]]);
});

test('deleting a node out of a chain keeps the rest of the chain', () => {
  const { doc } = apply('flowchart LR\n  A --> B --> C --> D\n');
  const b = byText(doc, 'B');
  doc.nodes = doc.nodes.filter((n) => n !== b);
  doc.edges = doc.edges.filter((e) => e.source.node !== b.id && e.target.node !== b.id);
  const out = code(doc);
  assert.equal(out, 'flowchart LR\n  A\n  C --> D\n');
});

test('reconnecting a link inside an & group splits only what changed', () => {
  const { doc } = apply('flowchart LR\n  A & B --> C\n');
  const e = doc.edges.find((x) => x.source.node === byText(doc, 'B').id);
  doc.edges = doc.edges.filter((x) => x !== e);
  const out = code(doc);
  const g = plain(mm.parse(out));
  assert.deepEqual(g.edges.map((x) => [x.from, x.to]), [['A', 'C']]);
  assert.deepEqual(g.nodes.map((v) => v.id).sort(), ['A', 'B', 'C']);
});

test('link style changes on the canvas rewrite only the link', () => {
  const { doc } = apply('flowchart LR\n  A -->|go| B\n');
  doc.edges[0].style.dash = 'dashed';
  assert.equal(code(doc), 'flowchart LR\n  A -.->|go| B\n');
  doc.edges[0].style.dash = 'solid';
  doc.edges[0].style.strokeWidth = 2.5;
  doc.edges[0].label = 'now';
  assert.equal(code(doc), 'flowchart LR\n  A ==>|now| B\n');
});

test('front matter, directives and fences are kept', () => {
  const src = '---\ntitle: Checkout\n---\n%%{init: {"theme": "dark"}}%%\nflowchart LR\n  A --> B\n';
  const g = mm.parse(src);
  assert.equal(g.title, 'Checkout');
  const { doc } = apply(src);
  byText(doc, 'B').text = 'Pay';
  assert.equal(code(doc), src.replace('A --> B', 'A --> B[Pay]'));
});

test('invalid ids from the canvas are never written', () => {
  const doc = FD.store.blankDoc();
  const a = FD.store.makeNode('process', 0, 0, { text: 'end' });
  const b = FD.store.makeNode('process', 0, 100, { text: 'x' });
  a.mid = 'end'; b.mid = 'has space';
  doc.nodes.push(a, b);
  doc.edges.push(FD.store.makeEdge({ node: a.id }, { node: b.id }));
  const out = mm.stringify(doc).code;
  const g = plain(mm.parse(out));
  assert.deepEqual(g.errors, []);
  assert.equal(g.edges.length, 1);
  assert.deepEqual(g.nodes.map((v) => v.label).sort(), ['end', 'x']);
});

test('every example from the Mermaid docs comes back byte-for-byte when nothing changed', () => {
  const fx = require('./fixtures/mermaid-docs.json');
  for (const [i, ex] of fx.examples.entries()) {
    const { doc } = apply(ex);
    assert.equal(code(doc), ex, `example ${i}`);
  }
});
