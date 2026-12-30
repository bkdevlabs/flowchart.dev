'use strict';
/**
 * Mermaid compatibility: every flowchart example from Mermaid's own documentation
 * (tests/fixtures/mermaid-docs.json) goes through flowchart.dev's parser *and* the real
 * Mermaid (dev dependency), and both must see the same nodes, labels, links and subgraphs.
 * Code flowchart.dev writes must be accepted by real Mermaid and mean the same diagram.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, launch } = require('./helpers.js');
const { page: harness, hasMermaid } = require('./mermaid-harness.js');
const fx = require('../fixtures/mermaid-docs.json');

const REPORTED = [
  'flowchart LR\n  my-node --> other-node',
  'flowchart LR\n  A -- yes -->B',
  'flowchart LR\n  A e1@--> B',
  'flowchart LR\n  A["line one\nline two"] --> B',
  'flowchart TD\n  A[Login] --> B\n  %% note\n  style A fill:#f9f',
  'flowchart LR\n  A["List<String>"] --> B',
  'flowchart LR\n  A & B --> C & D\n  C -.-> E\n  D ==>|big| E',
  'flowchart LR\n  A <--> B\n  B --o C\n  C --x D\n  D ~~~ E\n  E ---- F',
  'flowchart TB\n  subgraph one\n    a1 --> a2\n  end\n  subgraph "two words"\n    b1 --> b2\n  end\n  one --> b1',
  'graph LR; A-->B; B-->C',
];

test.describe('Mermaid compatibility (against the real Mermaid)', { skip: skip || (!hasMermaid && 'mermaid is not installed (npm install)') }, () => {
  let browser, page;
  test.before(async () => { browser = await launch(); page = await harness(browser); });
  test.after(async () => { await browser.close(); });

  const compare = async (text) => {
    const [real, ours] = await Promise.all([page.evaluate((t) => realGraph(t), text), page.evaluate((t) => ourGraph(t), text)]);
    return { real, ours };
  };
  const same = (real, ours, what) => {
    assert.ok(!real.error, `${what}: real Mermaid rejects it: ${real.error}`);
    assert.ok(!ours.error, `${what}: flowchart.dev rejects it: ${ours.error}`);
    assert.deepEqual(ours.errors, [], `${what}: lines skipped`);
    assert.deepEqual(ours.nodes, real.nodes, `${what}: nodes`);
    assert.deepEqual(ours.edges, real.edges, `${what}: links`);
    assert.deepEqual(ours.groups, real.groups, `${what}: subgraphs`);
  };

  test(`all ${fx.examples.length} flowchart examples from Mermaid ${fx.mermaidVersion} docs parse the same`, async () => {
    for (const [i, ex] of fx.examples.entries()) {
      const { real, ours } = await compare(ex);
      if (real.error) { assert.ok(ours.error || ours.errors.length, `example ${i}: Mermaid rejects it, so should we`); continue; }
      same(real, ours, `example ${i}:\n${ex}`);
    }
  });

  test('the cases reported as broken parse the same', async () => {
    for (const ex of REPORTED) { const { real, ours } = await compare(ex); same(real, ours, ex); }
  });

  test('code written by flowchart.dev is valid Mermaid that means the same diagram', async () => {
    const results = await page.evaluate(async (examples) => {
      const out = [];
      for (const [i, ex] of examples.entries()) {
        let g;
        try { g = FD.mermaid.parse(ex); } catch (e) { continue; }
        const { doc } = FD.mermaid.toDoc(g, {});
        // 1. fresh code for the diagram, 2. the original code after a canvas edit
        const fresh = FD.mermaid.stringify(doc).code;
        doc.mermaid = ex;
        const edited = JSON.parse(JSON.stringify(doc));
        for (const n of edited.nodes) if (!FD.shapeDef(n.type).container) n.text = (n.text || '') + ' 2';
        const patched = FD.mermaid.sync(ex, edited).code;
        for (const [kind, code, want] of [['fresh', fresh, doc], ['patched', patched, edited]]) {
          const real = await realGraph(code);
          out.push({ i, kind, code, error: real.error || null,
            got: real.error ? null : { nodes: real.nodes.length, edges: real.edges.filter((e) => e.stroke !== 'invisible').length, labels: real.nodes.map((n) => n.label).sort() },
            want: { nodes: want.nodes.filter((n) => !FD.shapeDef(n.type).container).length, edges: want.edges.length,
              labels: want.nodes.filter((n) => !FD.shapeDef(n.type).container).map((n) => n.text.replace(/\s+/g, ' ').trim()).sort() } });
        }
      }
      return out;
    }, fx.examples);
    assert.ok(results.length > 150);
    for (const r of results) {
      assert.equal(r.error, null, `example ${r.i} (${r.kind}) is rejected by Mermaid:\n${r.code}`);
      assert.deepEqual(r.got, r.want, `example ${r.i} (${r.kind}) means something else to Mermaid:\n${r.code}`);
    }
  });
});
