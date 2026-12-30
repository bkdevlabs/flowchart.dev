'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, launch, open, count, texts, settled } = require('./helpers.js');

/** Build a share code in the page from a raw (unsanitized) document. */
const codeFor = (page, raw) => page.evaluate(async (r) => {
  const bytes = new TextEncoder().encode(JSON.stringify(r));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = ''; for (const b of out) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}, raw);

test.describe('share links', { skip }, () => {
  let browser;
  test.before(async () => { browser = await launch(); });
  test.after(async () => { await browser.close(); });

  test('a crafted link with a "constructor" port opens safely and survives reload', async () => {
    const ctx = await browser.newContext();
    const maker = await open(ctx);
    const code = await codeFor(maker, {
      version: 3, title: 'evil', nodes: [{ id: 'a', type: 'process', x: 0, y: 0, w: 100, h: 50, text: 'A' }, { id: 'b', type: 'constructor', x: 0, y: 200, w: 100, h: 50, text: 'B' }],
      edges: [{ id: 'e', source: { node: 'a', port: 'constructor' }, target: { node: 'b', port: '__proto__' }, style: { endArrow: 'toString' } }],
    });
    await ctx.close();
    const fresh = await browser.newContext();
    const page = await open(fresh, '#d=' + code);
    assert.deepEqual(await count(page), { nodes: 2, edges: 1 });
    assert.ok(await page.evaluate(() => document.querySelectorAll('#content [data-node]').length === 2));
    const drawn = () => page.evaluate(() => {
      const b = FD.diagramBounds(FD.store.doc);
      return { finite: !!b && [b.x, b.y, b.w, b.h].every(Number.isFinite), nan: document.querySelector('#content').innerHTML.includes('NaN') };
    });
    assert.deepEqual(await drawn(), { finite: true, nan: false }, 'the diagram is actually drawn, not a blank canvas');
    await settled(page);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual(await count(page), { nodes: 2, edges: 1 });
    assert.deepEqual(await drawn(), { finite: true, nan: false }, 'still drawn on the next visit');
    assert.deepEqual(page.errors, []);
    await fresh.close();
  });

  test('pasting a share link into an open tab opens it (hashchange)', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    const code = await page.evaluate(async () => {
      const r = FD.mermaid.toDoc(FD.mermaid.parse('flowchart TD\n A[Shared] --> B[Link]'), { title: 'via hash' });
      return FD.share.encode(r.doc);
    });
    await page.evaluate((c) => { location.hash = '#d=' + c; }, code);
    await page.waitForFunction(() => FD.store.doc.nodes.length === 2, null, { timeout: 5000 });
    assert.deepEqual((await texts(page)).sort(), ['Link', 'Shared']);
    assert.equal(await page.evaluate(() => location.hash), '');
    await ctx.close();
  });

  test('a share link over a non-empty canvas asks first', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.app.run('tpl:basic'));
    const before = (await count(page)).nodes;
    const code = await page.evaluate(async () => FD.share.encode(FD.mermaid.toDoc(FD.mermaid.parse('flowchart TD\n X --> Y'), {}).doc));
    await page.evaluate((c) => { location.hash = '#d=' + c; }, code);
    await page.waitForSelector('.import-actions [data-act="replace"]');
    assert.equal((await count(page)).nodes, before);
    await ctx.close();
  });

  test('garbage links show an error instead of a blank app', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx, '#d=AAAAAAAAAAAAAAAA');
    await page.waitForSelector('.notice.error');
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });
});
