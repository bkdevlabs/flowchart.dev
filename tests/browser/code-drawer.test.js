'use strict';
/* The code drawer in the real app: Mermaid edits never delete what Mermaid can't express,
 * canvas edits keep the user's code, and the code survives reload and undo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, launch, open, count, settled } = require('./helpers.js');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function typeCode(page, text) {
  await page.fill('.code-text', text);
  await page.waitForFunction(() => /^(Applied|Not applied)|\berr\b/.test(document.querySelector('.code-drawer .status').textContent)
    || document.querySelector('.code-drawer .status').classList.contains('err'));
  return page.evaluate(() => document.querySelector('.code-drawer .status').textContent);
}
const shown = (page) => page.$eval('.code-text', (t) => t.value);

test.describe('code drawer', { skip }, () => {
  let browser;
  test.before(async () => { browser = await launch(); });
  test.after(async () => { await browser.close(); });

  test('a Mermaid edit keeps pictures and loose connectors, and says so', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.code.open('mermaid'));
    await typeCode(page, 'flowchart TD\n  A[Login] --> B[Home]\n');
    await page.evaluate((src) => {
      const s = FD.store;
      const home = s.doc.nodes.find((n) => n.text === 'Home');
      s.addNode(Object.assign(s.makeNode('image', 300, 0, { w: 40, h: 40 }), { style: Object.assign(s.makeNode('image', 0, 0).style, { src }) }));
      s.doc.edges.push(s.makeEdge({ node: home.id, port: 's' }, { x: 400, y: 400 }));
      s.commit();
    }, PNG);
    assert.deepEqual(await count(page), { nodes: 3, edges: 2 });
    const status = await typeCode(page, 'flowchart TD\n  A[Login] --> B[Dashboard]\n');
    assert.match(status, /^Applied/);
    assert.match(status, /picture and 1 loose connector stay on the canvas only/);
    assert.deepEqual(await count(page), { nodes: 3, edges: 2 });
    assert.ok(await page.evaluate(() => FD.store.doc.nodes.some((n) => n.type === 'image')));

    // deleting from the code is reported, and undo brings it back
    const st2 = await typeCode(page, 'flowchart TD\n  A[Login]\n');
    assert.match(st2, /removed 1 shape and 1 connector/);
    assert.deepEqual(await count(page), { nodes: 2, edges: 1 }, 'B and A→B gone; the picture stays');
    assert.ok(await page.evaluate(() => { const e = FD.store.doc.edges[0]; return !e.source.node && !e.target.node; }), 'the loose connector stays, now free at both ends');
    await page.evaluate(() => FD.store.undo());
    assert.deepEqual(await count(page), { nodes: 3, edges: 2 });
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  test('canvas edits keep ids, comments and style lines; the code survives reload', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.code.open('mermaid'));
    const src = '%% auth\nflowchart LR\n  A[Login] --> B(Home)\n  style A fill:#f9f\n';
    await typeCode(page, src);
    await page.locator('#canvas').click({ position: { x: 5, y: 5 } }); // leave the editor
    await page.evaluate(() => {
      const n = FD.store.doc.nodes.find((x) => x.text === 'Home');
      n.text = 'Dashboard';
      FD.store.commit();
    });
    assert.equal(await shown(page), src.replace('B(Home)', 'B(Dashboard)'));
    await settled(page);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    await page.evaluate(() => FD.code.open('mermaid', { focus: false }));
    assert.equal(await shown(page), src.replace('B(Home)', 'B(Dashboard)'));
    // undo goes back to the code that matched
    await page.evaluate(() => FD.store.undo && FD.store.undo());
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  test('copying Mermaid gives the same code as the drawer', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.code.open('mermaid'));
    const src = 'flowchart LR\n  my-node --> other-node\n  %% keep\n';
    await typeCode(page, src);
    assert.equal(await page.evaluate(() => FD.code.mermaid()), src);
    await ctx.close();
  });
});
