'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load.js');

const FD = load();
const mm = FD.mermaid;

test('detects Mermaid flowcharts, with or without fences', () => {
  assert.ok(mm.looksLike('flowchart TD\n A --> B'));
  assert.ok(mm.looksLike('graph LR; A-->B'));
  assert.equal(plain(mm.parse('graph LR; A-->B; B-->C')).edges.length, 2);
  assert.ok(!mm.looksLike('graphic design is my passion'));
  assert.ok(mm.looksLike('```mermaid\nflowchart TD\nA-->B\n```'));
  assert.ok(!mm.looksLike('{"nodes":[]}'));
  assert.ok(mm.isOtherDiagram('sequenceDiagram\n A->>B: hi'));
});

test('parses shapes, labels, link styles and subgraphs', () => {
  const g = plain(mm.parse([
    'flowchart LR',
    '  %% a comment',
    '  A([Start]) -->|go| B{Valid?}',
    '  B -- yes --> C[(DB)]',
    '  B -. retry .-> A',
    '  C ==> D((Done))',
    '  subgraph S[Backend]',
    '    C',
    '  end',
  ].join('\n')));
  assert.equal(g.direction, 'LR');
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  assert.equal(byId.A.type, 'terminator');
  assert.equal(byId.B.type, 'decision');
  assert.equal(byId.C.type, 'database');
  assert.equal(byId.D.type, 'circle');
  assert.equal(byId.B.label, 'Valid?');
  assert.deepEqual(g.edges.map((e) => [e.from, e.to, e.label, e.dash]), [
    ['A', 'B', 'go', 'solid'], ['B', 'C', 'yes', 'solid'], ['B', 'A', 'retry', 'dashed'], ['C', 'D', '', 'solid'],
  ]);
  assert.ok(g.edges[3].width > g.edges[0].width, 'thick link');
  assert.deepEqual(g.groups.map((s) => [s.id, s.title, s.members]), [['S', 'Backend', ['C']]]);
});

test('ignores click callbacks and strips HTML from labels', () => {
  const g = plain(mm.parse('flowchart TD\n A["<b>Hi</b> &amp; <img src=x onerror=alert(1)>"] --> B\n click A call evil()\n click B href "javascript:alert(1)"'));
  assert.equal(g.ignored.click, 2);
  assert.ok(!/[<>]/.test(g.nodes[0].label));
  assert.ok(g.nodes[0].label.startsWith('Hi &'));
});

test('a & b chains expand to every pair', () => {
  const g = plain(mm.parse('flowchart TD\n A & B --> C & D'));
  assert.equal(g.edges.length, 4);
});

test('toDoc lays the graph out and produces a valid document', () => {
  const { doc, warnings } = mm.toDoc(mm.parse('flowchart TD\n A[Start] --> B{Ok?}\n B -->|yes| C[Done]\n B -->|no| A'), {});
  assert.equal(doc.nodes.length, 3);
  assert.equal(doc.edges.length, 3);
  assert.ok(warnings.some((w) => /laid out automatically/.test(w)));
  // Top-down: each rank sits below the previous one.
  const [a, b, c] = ['Start', 'Ok?', 'Done'].map((t) => doc.nodes.find((n) => n.text === t));
  assert.ok(a.y < b.y && b.y < c.y);
  // Survives the sanitiser unchanged in size.
  const clean = FD.sanitizeDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(clean.doc.nodes.length, 3);
  assert.equal(clean.doc.edges.length, 3);
});

test('toDoc keeps positions of shapes that already exist', () => {
  const first = mm.toDoc(mm.parse('flowchart TD\n A[One] --> B[Two]'), {});
  const moved = first.doc.nodes.find((n) => n.text === 'One');
  moved.x += 500; moved.y += 300;
  const code = mm.stringify(first.doc);
  const two = [...code.idMap].find(([, id]) => id === first.doc.nodes.find((n) => n.text === 'Two').id)[0];
  const again = mm.toDoc(mm.parse(code.code + `  ${two} --> three[Three]\n`), { base: first.doc, idMap: code.idMap });
  const kept = again.doc.nodes.find((n) => n.text === 'One');
  assert.equal(kept.id, moved.id);
  assert.deepEqual([kept.x, kept.y], [moved.x, moved.y]);
  assert.equal(again.doc.nodes.length, 3);
});

test('stringify → parse round-trips shapes, labels and links', () => {
  const src = 'flowchart LR\n  a([Start]) --> b{Ok?}\n  b -->|yes| c[(Store)]\n  b -.->|no| d[/Input/]\n';
  const { doc } = mm.toDoc(mm.parse(src), {});
  const out = mm.stringify(doc).code;
  assert.ok(out.startsWith('flowchart LR'));
  const g = plain(mm.parse(out));
  assert.deepEqual(g.nodes.map((n) => [n.label, n.type]).sort(), [['Input', 'data'], ['Ok?', 'decision'], ['Start', 'terminator'], ['Store', 'database']]);
  assert.deepEqual(g.edges.map((e) => [e.label, e.dash]).sort(), [['', 'solid'], ['no', 'dashed'], ['yes', 'solid']]);
});

test('labels with quotes are escaped in generated code', () => {
  const { doc } = mm.toDoc(mm.parse('flowchart TD\n A["say #quot;hi#quot;"]'), {});
  const out = mm.stringify(doc).code;
  const back = plain(mm.parse(out));
  assert.equal(back.nodes[0].label, doc.nodes[0].text);
});
