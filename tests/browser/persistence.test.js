'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, launch, open, count, texts, addShape, settled } = require('./helpers.js');

test.describe('autosave', { skip }, () => {
  let browser;
  test.before(async () => { browser = await launch(); });
  test.after(async () => { await browser.close(); });

  test('an edit followed by an immediate reload is kept', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await addShape(page, 'quick');
    await page.reload(); // no waiting for the debounced save
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual(await texts(page), ['quick']);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  test('going over the shape limit is refused and never wipes the diagram', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => { FD.app.run('tpl:basic'); });
    await settled(page);
    const before = await count(page);
    const ok = await page.evaluate(() => {
      for (let i = 0; i <= FD.LIMITS.nodes; i++) FD.store.addNode(FD.store.makeNode('process', i, 0));
      return FD.store.commit();
    });
    assert.equal(ok, false);
    assert.deepEqual(await count(page), before);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual(await count(page), before);
    await ctx.close();
  });

  test('an autosave saved with more shapes than the import limit still opens', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    const n = await page.evaluate(async () => {
      const doc = FD.store.blankDoc();
      for (let i = 0; i < FD.LIMITS.nodes + 50; i++) doc.nodes.push(FD.store.makeNode('process', (i % 80) * 130, Math.floor(i / 80) * 80, { text: 'n' + i }));
      await FD.storage.set('current', { json: JSON.stringify(doc), savedAt: Date.now(), tab: 'other' });
      return doc.nodes.length;
    });
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.equal((await count(page)).nodes, n);
    await ctx.close();
  });

  test('if IndexedDB fails, the newer localStorage copy wins on the next load', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await addShape(page, 'in idb');
    await settled(page);
    await page.evaluate(() => { FD.storage.set = () => Promise.reject(new Error('disk error')); });
    await addShape(page, 'in localStorage');
    await settled(page);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual((await texts(page)).sort(), ['in idb', 'in localStorage']);
    await ctx.close();
  });

  test('an autosave that can no longer be opened is kept as a backup', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.storage.set('current', { json: '{"version":3,"nodes":"broken"', savedAt: Date.now(), tab: 'x' }));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual(await count(page), { nodes: 0, edges: 0 });
    assert.equal(await page.evaluate(() => FD.store.backup()), '{"version":3,"nodes":"broken"');
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });
});

test.describe('two tabs', { skip }, () => {
  let browser;
  test.before(async () => { browser = await launch(); });
  test.after(async () => { await browser.close(); });

  test('edits in one tab show up in the other and neither overwrites the other', async () => {
    const ctx = await browser.newContext();
    const a = await open(ctx);
    const b = await open(ctx);
    await a.bringToFront();
    await addShape(a, 'from A');
    await settled(a);
    await b.waitForFunction(() => FD.store.doc.nodes.some((n) => n.text === 'from A'), null, { timeout: 5000 });

    await b.bringToFront();
    await b.evaluate(() => window.dispatchEvent(new Event('focus')));
    await addShape(b, 'from B');
    await settled(b);
    await a.waitForFunction(() => FD.store.doc.nodes.some((n) => n.text === 'from B'), null, { timeout: 5000 });

    await a.bringToFront();
    await addShape(a, 'A again');
    await settled(a);
    const c = await open(ctx);
    assert.deepEqual((await texts(c)).sort(), ['A again', 'from A', 'from B']);
    for (const p of [a, b, c]) assert.deepEqual(p.errors, []);
    await ctx.close();
  });

  test('a tab without BroadcastChannel still picks up the other tab when focused', async () => {
    const ctx = await browser.newContext();
    const a = await open(ctx);
    const b = await open(ctx);
    await addShape(a, 'first');
    await settled(a);
    await b.waitForFunction(() => FD.store.doc.nodes.length === 1, null, { timeout: 5000 });
    // simulate a missed message: write directly, then focus b
    await a.evaluate(() => FD.storage.set('current', { json: JSON.stringify(Object.assign({}, FD.store.doc, { nodes: FD.store.doc.nodes.concat([FD.store.makeNode('process', 300, 0, { text: 'silent' })]) })), savedAt: Date.now() + 1000, tab: 'ghost' }));
    await b.evaluate(() => window.dispatchEvent(new Event('focus')));
    await b.waitForFunction(() => FD.store.doc.nodes.some((n) => n.text === 'silent'), null, { timeout: 5000 });
    await ctx.close();
  });
});
