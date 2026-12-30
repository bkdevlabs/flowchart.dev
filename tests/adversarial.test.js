'use strict';
/**
 * Hostile input: every text parser must finish quickly (no catastrophic regex backtracking)
 * and must never let prototype keys like "constructor" through.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const FD = load(['util', 'png', 'icons', 'shapes', 'render', 'sanitize', 'model', 'layout', 'mermaid', 'drawio', 'share', 'import']);
const LIMIT_MS = 400;

async function timed(label, fn) {
  const t0 = process.hrtime.bigint();
  try { await fn(); } catch (e) { /* rejecting is fine; hanging is not */ }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < LIMIT_MS, `${label} took ${ms.toFixed(0)} ms`);
}

// Fragments taken from the patterns the parsers look for, repeated to build worst cases.
const FRAGMENTS = [
  '<!--', '-->', '<!---->', '<!-- -->', '<?xml', '<!DOCTYPE', '<svg', ' ', '\t', '\n', '%%', '%%{', '}%%', '---',
  '--', '-', '-->', '==', '-.', '.-', '~~~', '|', '"', '`', '[', ']', '(', ')', '{', '}', '>', '<', 'A', 'A-', 'A--',
  '-- x', '@{', ':::', '&', ';', 'data:image/png;a=b', ';x=y', 'flowchart TD\n', 'graph LR;', 'subgraph ', 'end\n',
  '<mxfile', '<mxGraphModel', '#quot;', '&amp;', '<br>', '**', '*',
];
const SIZES = [2000, 20000];

test('text import never takes long, whatever the input', async () => {
  for (const f of FRAGMENTS) {
    for (const n of SIZES) {
      const reps = Math.max(1, Math.floor(n / f.length));
      for (const text of [f.repeat(reps), f.repeat(reps) + '!', 'flowchart TD\nA ' + f.repeat(reps), 'A --' + f.repeat(reps) + 'B']) {
        await timed(`parseText(${JSON.stringify(f)} x${reps})`, () => FD.importer.parseText(text, ''));
      }
    }
  }
});

test('Mermaid parsing never takes long, whatever the input', async () => {
  for (const f of FRAGMENTS) {
    const body = f.repeat(Math.floor(20000 / f.length));
    for (const text of [`flowchart TD\n${body}`, `flowchart TD\nA --${body}`, `flowchart TD\nA["${body}`, `flowchart TD\nA -->|${body}`, `flowchart TD\n${body} --> B`]) {
      await timed(`mermaid ${JSON.stringify(f)}`, () => FD.mermaid.parse(text));
    }
  }
  // the reported cases, and the same shapes with something after the run (which is what
  // made the old regular expressions backtrack)
  for (const n of [4000, 20000]) {
    for (const link of ['--', '==', '-.', '<--', 'e1@--']) {
      for (const tail of ['', 'x', ' x', '-', '->', '.', '|', 'B', '\nB']) {
        await timed(`${n} spaces after "A ${link}" + ${JSON.stringify(tail)}`, () => FD.mermaid.parse('flowchart TD\nA ' + link + ' '.repeat(n) + tail));
      }
    }
  }
});

test('writing Mermaid back never takes long either', async () => {
  for (const f of FRAGMENTS) {
    const body = f.repeat(Math.floor(20000 / f.length));
    for (const text of [`flowchart TD\nA --> B\n${body}`, `flowchart TD\nA -->|x| B\nA ${body}`, `flowchart TD\n${body} --> B`]) {
      let g;
      try { g = FD.mermaid.parse(text); } catch (e) { continue; }
      const { doc } = FD.mermaid.toDoc(g, {});
      if (doc.nodes.length) doc.nodes[0].text += '!';
      await timed(`sync ${JSON.stringify(f)}`, () => FD.mermaid.sync(text, doc));
    }
  }
});

test('the reported SVG-prolog freeze is gone', async () => {
  await timed('comments', () => FD.importer.parseText('<!---->-->'.repeat(23) + 'x', ''));
  await timed('comments 2', () => FD.importer.parseText('<!--' + '--><!--'.repeat(40) + '-', ''));
});

const PROTO_KEYS = ['constructor', '__proto__', 'prototype', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf'];

test('prototype keys are never accepted as ports, shape types or arrows', () => {
  for (const k of PROTO_KEYS) {
    const { doc } = FD.sanitizeDoc({
      version: 3,
      nodes: [{ id: 'a', type: k, x: 0, y: 0, w: 50, h: 50 }, { id: 'b', type: 'process', x: 0, y: 100, w: 50, h: 50 }],
      edges: [{ id: 'e', source: { node: 'a', port: k }, target: { node: 'b', port: k }, style: { endArrow: k, route: k, dash: k } }],
    }, { strict: false });
    assert.equal(doc.nodes[0].type, 'rect', k);
    assert.equal(doc.edges[0].source.port, null, k);
    assert.equal(doc.edges[0].target.port, null, k);
    assert.notEqual(doc.edges[0].style.endArrow, k);
    assert.doesNotThrow(() => FD.checkRenderable(doc), k);
  }
});

test('prototype keys in Mermaid, draw.io style and graph JSON are harmless', async () => {
  for (const k of PROTO_KEYS) {
    const g = FD.mermaid.parse(`flowchart TD\n ${k}@{ shape: ${k} } --> B\n B --> toString`);
    const { doc } = FD.mermaid.toDoc(g, {});
    assert.doesNotThrow(() => FD.checkRenderable(doc));
    const res = await FD.importer.parseText(JSON.stringify({ nodes: [{ id: k, type: k, label: k }, { id: 'x', type: 'process' }], edges: [{ from: k, to: 'x' }] }), '');
    assert.equal(res.doc.nodes.length, 2);
    assert.doesNotThrow(() => FD.checkRenderable(res.doc));
  }
});
