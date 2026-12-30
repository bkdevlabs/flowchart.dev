'use strict';
/**
 * Loads the browser scripts into a Node `vm` context with the few browser APIs
 * they touch at load time stubbed out, and returns the resulting `FD` namespace.
 * No build step and no dependencies: the app's own files are tested as shipped.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const DEFAULT_FILES = ['util', 'png', 'icons', 'shapes', 'render', 'sanitize', 'model', 'layout', 'mermaid', 'share'];

function load(files = DEFAULT_FILES) {
  const storage = new Map();
  const ctx = {
    console,
    TextEncoder, TextDecoder, Blob, Response, URL,
    CompressionStream, DecompressionStream,
    btoa, atob, setTimeout, clearTimeout, queueMicrotask,
    navigator: { platform: 'Linux', userAgent: 'node' },
    location: { href: 'https://flowchart.dev/', hash: '' },
    history: { replaceState() {} },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    // Text is measured with a fixed-width approximation (0.55em per character).
    document: {
      createElement: () => ({
        getContext: () => ({ font: '', measureText(t) { const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] || 13); return { width: String(t).length * size * 0.55 }; } }),
      }),
      documentElement: { dataset: {} },
      addEventListener() {},
    },
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of files) {
    const file = path.join(ROOT, 'js', f + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  }
  return ctx.FD;
}

/** Copy a value out of the vm realm so deepStrictEqual compares plain objects. */
const plain = (v) => JSON.parse(JSON.stringify(v));

module.exports = { load, plain, ROOT };
