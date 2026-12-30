'use strict';
/**
 * Browser tests drive the real app in Chromium with Playwright. Playwright is not a dependency
 * of the app: install it (`npm i --no-save playwright && npx playwright install chromium`) or
 * use a machine that has it. Without it these tests are skipped.
 */
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let playwright = null;
try { playwright = require('playwright'); } catch (e) { /* skipped below */ }

const APP = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;
const skip = playwright ? false : 'playwright is not installed';

async function launch() {
  const browser = await playwright.chromium.launch();
  return browser;
}

/** Open the app in a page and collect page errors. */
async function open(context, hash = '') {
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(APP + hash);
  await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
  return page;
}

const count = (page) => page.evaluate(() => ({ nodes: FD.store.doc.nodes.length, edges: FD.store.doc.edges.length }));
const texts = (page) => page.evaluate(() => FD.store.doc.nodes.map((n) => n.text));

/** Add a shape through the model the same way the UI does (one undo step). */
const addShape = (page, text) => page.evaluate((t) => {
  const n = FD.store.makeNode('process', Math.random() * 400, Math.random() * 400, { text: t });
  FD.store.addNode(n);
  FD.store.commit();
  return n.id;
}, text);

/** Wait until autosave has written everything. */
const settled = (page) => page.waitForFunction(() => FD.store.saveState === 'saved', null, { timeout: 5000 });

module.exports = { APP, skip, launch, open, count, texts, addShape, settled };
