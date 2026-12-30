'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { skip, launch, addShape, settled, texts } = require('./helpers.js');

const ROOT = path.join(__dirname, '..', '..');
const GUIDES = ['drawio-to-mermaid', 'mermaid-to-png', 'json-to-flowchart'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

/** The guide pages link to "../", so they need a server that knows about index.html. */
const serve = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    let file = path.join(ROOT, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (file.endsWith(path.sep)) file += 'index.html';
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  server.listen(0, '127.0.0.1', () => resolve(server));
});

test.describe('guide pages', { skip }, () => {
  let browser, server, base;
  test.before(async () => { [browser, server] = await Promise.all([launch(), serve()]); base = `http://127.0.0.1:${server.address().port}/`; });
  test.after(async () => { await browser.close(); server.close(); });

  const visit = async (ctx, slug) => {
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.goto(base + slug);
    return page;
  };
  const converted = (page) => page.waitForSelector('#cvStatus.ok');

  for (const slug of GUIDES) {
    test(`${slug} converts its example and opens it in the editor`, async () => {
      const ctx = await browser.newContext();
      const page = await visit(ctx, slug + '/');
      await converted(page);
      const labels = await page.evaluate(() => FD.store.doc.nodes.map((n) => n.text));
      assert.ok(labels.length >= 5);
      assert.ok(await page.locator('#cvPreview svg').isVisible());
      await page.click('[data-cv=edit]');
      await page.waitForFunction(() => document.documentElement.classList.contains('ready') && FD.store.doc.nodes.length > 0);
      assert.deepEqual((await texts(page)).sort(), labels.sort());
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });
  }

  test('draw.io shapes, arrows and labels arrive in the Mermaid code', async () => {
    const ctx = await browser.newContext();
    const page = await visit(ctx, 'drawio-to-mermaid/');
    await converted(page);
    const g = await page.evaluate(() => { const p = FD.mermaid.parse(document.getElementById('cvOutput').value); return { nodes: p.nodes.length, edges: p.edges.map((e) => e.label).sort() }; });
    assert.deepEqual(g, { nodes: 5, edges: ['', '', '', 'no', 'yes'] });
    assert.match(await page.inputValue('#cvOutput'), /\{"?Known email\?"?\}/);
    await ctx.close();
  });

  test('a loose draw.io arrow is reported, not silently lost', async () => {
    const ctx = await browser.newContext();
    const page = await visit(ctx, 'drawio-to-mermaid/');
    await page.fill('#cvInput', '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell><mxCell id="e" edge="1" parent="1" source="a"><mxGeometry as="geometry"><mxPoint x="200" y="200" as="targetPoint"/></mxGeometry></mxCell></root></mxGraphModel>');
    await page.waitForFunction(() => /1 connector left out/.test(document.getElementById('cvStatus').textContent));
    await ctx.close();
  });

  test('PNG and SVG downloads can be opened again as diagrams', async () => {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await visit(ctx, 'mermaid-to-png/');
    await converted(page);
    for (const kind of ['png', 'svg']) {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-cv=${kind}]`)]);
      assert.ok(dl.suggestedFilename().endsWith('.' + kind));
      await page.fill('#cvInput', '');
      await page.setInputFiles('#cvFile', { name: 'again.' + kind, mimeType: 'application/octet-stream', buffer: fs.readFileSync(await dl.path()) });
      await converted(page);
      assert.equal(await page.evaluate(() => FD.store.doc.nodes.length), 6);
    }
    await ctx.close();
  });

  test('bad input is explained and hostile labels stay text', async () => {
    const ctx = await browser.newContext();
    const page = await visit(ctx, 'mermaid-to-png/');
    await converted(page);
    await page.fill('#cvInput', 'sequenceDiagram\n  A->>B: hi');
    await page.waitForSelector('#cvStatus.err');
    assert.ok(await page.isDisabled('[data-cv=png]'));
    await page.fill('#cvInput', '{"nodes":[{"id":"a","label":"<img src=x onerror=window.hacked=1>"}]}');
    await converted(page);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#cvPreview img').length), 0);
    assert.equal(await page.evaluate(() => window.hacked), undefined);
    await ctx.close();
  });

  test('converting never touches the diagram saved in the editor', async () => {
    const ctx = await browser.newContext();
    const editor = await visit(ctx, '');
    await editor.waitForFunction(() => document.documentElement.classList.contains('ready'));
    await addShape(editor, 'Mine');
    await settled(editor);
    const guide = await visit(ctx, 'mermaid-to-png/');
    await converted(guide);
    await guide.fill('#cvInput', 'flowchart TD\n  x[Other]');
    await guide.waitForFunction(() => FD.store.doc.nodes.length === 1);
    await guide.close({ runBeforeUnload: true });
    await editor.reload();
    await editor.waitForFunction(() => document.documentElement.classList.contains('ready'));
    assert.deepEqual(await texts(editor), ['Mine']);
    await ctx.close();
  });
});
