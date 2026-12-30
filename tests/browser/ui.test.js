'use strict';
/* Keyboard, small screens and auto-layout in the real app. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, launch, open, count } = require('./helpers.js');

let devices = null;
try { devices = require('playwright').devices; } catch (e) { /* skipped */ }

test.describe('keyboard, mobile and layout', { skip }, () => {
  let browser;
  test.before(async () => { browser = await launch(); });
  test.after(async () => { await browser.close(); });

  test('Space presses a focused toolbar button instead of panning', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.focus('[data-cmd="toggleCode"]');
    await page.keyboard.press('Space');
    assert.ok(await page.evaluate(() => FD.code.isOpen()), 'Space opened the code drawer');
    await page.focus('[data-cmd="toggleCode"]');
    await page.keyboard.press('Space');
    assert.ok(!(await page.evaluate(() => FD.code.isOpen())));
    await ctx.close();
  });

  test('Enter on Export exports, even with a shape selected', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.app.run('tpl:basic'));
    await page.evaluate(() => FD.editor.setSelection([FD.store.doc.nodes[0].id]));
    await page.focus('[data-cmd="export"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal-backdrop');
    assert.ok(await page.evaluate(() => document.getElementById('textEditorWrap').hidden), 'the shape is not being edited');
    await ctx.close();
  });

  test('Enter (and Space) on a shape in the full library adds it', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    await page.evaluate(() => FD.app.togglePanel('sidebar', true));
    const item = page.locator('#sidebar .shape-item[data-type="decision"]').first();
    await item.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await count(page), { nodes: 1, edges: 0 });
    assert.equal(await page.evaluate(() => FD.store.doc.nodes[0].type), 'decision');
    await page.evaluate(() => FD.app.togglePanel('sidebar', true));
    await page.locator('#sidebar .shape-item[data-type="process"]').first().focus();
    await page.keyboard.press('Space');
    assert.equal((await count(page)).nodes, 2);
    await ctx.close();
  });

  test('undo, redo and share have visible buttons on a phone', { skip: !devices && 'no device list' }, async () => {
    for (const name of ['iPhone 13', 'Pixel 7']) {
      const ctx = await browser.newContext({ ...devices[name] });
      const page = await open(ctx);
      await page.evaluate(() => FD.app.run('tpl:api'));
      const visible = await page.evaluate(() => Object.fromEntries(['undo', 'redo', 'share', 'export'].map((c) => {
        const el = document.querySelector(`[data-cmd="${c}"]`);
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return [c, r.width > 0 && r.bottom <= innerHeight && !!hit && el.contains(hit)];
      })));
      assert.deepEqual(visible, { undo: true, redo: true, share: true, export: true }, name);
      await page.locator('[data-cmd="undo"]').tap();
      assert.equal((await count(page)).nodes, 0, `${name}: undo works by tapping`);
      await ctx.close();
    }
  });

  test('auto-layout keeps shapes in their containers', async () => {
    const ctx = await browser.newContext();
    const page = await open(ctx);
    const result = await page.evaluate(() => {
      const s = FD.store;
      const box = s.makeNode('container', 0, 0, { text: 'Team', w: 500, h: 400 });
      const a = s.makeNode('process', 40, 60, { text: 'A' }), b = s.makeNode('process', 300, 250, { text: 'B' });
      const out = s.makeNode('process', 800, 100, { text: 'Out' });
      for (const n of [box, a, b, out]) s.addNode(n);
      s.doc.edges.push(s.makeEdge({ node: out.id }, { node: a.id }), s.makeEdge({ node: a.id }, { node: b.id }));
      s.commit();
      FD.app.run('autoLayout');
      const inside = (n) => n.x >= box.x && n.y >= box.y && n.x + n.w <= box.x + box.w && n.y + n.h <= box.y + box.h;
      const get = (id) => s.doc.nodes.find((n) => n.id === id);
      return { a: inside(get(a.id)), b: inside(get(b.id)), out: inside(get(out.id)) };
    });
    assert.deepEqual(result, { a: true, b: true, out: false });
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });
});
