/* flowchart.dev — shared helpers */
(function () {
  'use strict';
  const FD = (window.FD = window.FD || {});

  FD.FONT = 'Helvetica, Arial, sans-serif';

  /** Lookup table without a prototype, so untrusted keys like "constructor" never match. */
  FD.dict = (o) => Object.freeze(Object.assign(Object.create(null), o));
  FD.has = (o, k) => (typeof k === 'string' || typeof k === 'number') && Object.prototype.hasOwnProperty.call(o, k);

  /* ---------- colour helpers for the dark canvas ---------- */
  const rgbOf = (c) => {
    const m = /^#([0-9a-f]{3,8})$/i.exec(String(c || '').trim());
    if (!m) return null;
    let h = m[1];
    if (h.length <= 4) h = h.split('').map((x) => x + x).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  };
  const hex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  /** Same transform as CSS `invert(1) hue-rotate(180deg)` (it is its own inverse). */
  FD.invertHue = (c) => {
    const rgb = rgbOf(c);
    if (!rgb) return c;
    const [r, g, b] = rgb.map((v) => 255 - v);
    return hex([-0.574 * r + 1.43 * g + 0.144 * b, 0.426 * r + 0.43 * g + 0.144 * b, 0.426 * r + 1.43 * g - 0.856 * b]);
  };
  /** Page colour as shown on the dark stage: white pages become the stage colour. */
  FD.darkPage = (c) => (/^#f{3}(f{3})?$/i.test(String(c)) ? '#0b0d12' : FD.invertHue(c));
  FD.isDarkColor = (c) => { const rgb = rgbOf(c); return !!rgb && rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 < 128; };

  FD.uid = () => Math.random().toString(36).slice(2, 10);

  FD.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );

  FD.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  FD.snap = (v, g) => Math.round(v / g) * g;
  FD.n = (v) => Math.round(v * 100) / 100; // tidy number for SVG output
  FD.clone = (o) => JSON.parse(JSON.stringify(o));

  FD.debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  /* ---------- geometry ---------- */
  FD.rectContains = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  FD.rectInside = (inner, outer) =>
    inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
  FD.rectUnion = (rects) => {
    if (!rects.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const r of rects) {
      x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
      x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  };
  FD.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  /** Point at half the length of a polyline, plus the segment direction there. */
  FD.polylineMid = (pts) => {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += FD.dist(pts[i - 1], pts[i]);
    let half = total / 2;
    for (let i = 1; i < pts.length; i++) {
      const d = FD.dist(pts[i - 1], pts[i]);
      if (half <= d && d > 0) {
        const t = half / d;
        return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
      }
      half -= d;
    }
    return pts[0] || { x: 0, y: 0 };
  };

  /* ---------- text measurement / wrapping ---------- */
  const mctx = document.createElement('canvas').getContext('2d');
  const wrapCache = new Map();

  FD.fontString = (size, bold, italic) =>
    `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${FD.FONT}`;

  FD.measure = (text, size, bold, italic) => {
    mctx.font = FD.fontString(size, bold, italic);
    return mctx.measureText(text).width;
  };

  /** Word-wrap text into lines no wider than maxW (pixels). */
  FD.wrapText = (text, maxW, size, bold, italic) => {
    const key = `${text}|${Math.round(maxW)}|${size}|${bold ? 1 : 0}|${italic ? 1 : 0}`;
    const hit = wrapCache.get(key);
    if (hit) return hit;
    mctx.font = FD.fontString(size, bold, italic);
    const w = (s) => mctx.measureText(s).width;
    const lines = [];
    for (const para of String(text).split('\n')) {
      if (!para) { lines.push(''); continue; }
      const words = para.split(' ');
      let line = '';
      for (let word of words) {
        const test = line ? line + ' ' + word : word;
        if (w(test) <= maxW || !line) {
          // a single word wider than the box gets broken by characters
          if (!line && w(word) > maxW && maxW > 10) {
            let chunk = '';
            for (const ch of word) {
              if (w(chunk + ch) > maxW && chunk) { lines.push(chunk); chunk = ch; } else chunk += ch;
            }
            line = chunk;
          } else line = test;
        } else {
          lines.push(line);
          line = '';
          if (w(word) > maxW && maxW > 10) {
            let chunk = '';
            for (const ch of word) {
              if (w(chunk + ch) > maxW && chunk) { lines.push(chunk); chunk = ch; } else chunk += ch;
            }
            line = chunk;
          } else line = word;
        }
      }
      lines.push(line);
    }
    if (wrapCache.size > 2000) wrapCache.clear();
    wrapCache.set(key, lines);
    return lines;
  };

  /* ---------- misc DOM ---------- */
  FD.$ = (sel, root = document) => root.querySelector(sel);
  FD.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  FD.download = (filename, dataOrBlob, type) => {
    const blob = dataOrBlob instanceof Blob ? dataOrBlob : new Blob([dataOrBlob], { type: type || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  FD.safeFilename = (s) => (String(s || 'diagram').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-') || 'diagram').toLowerCase();

  FD.copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    }
  };

  let toastTimer;
  FD.toast = (msg, { error = false, ms } = {}) => {
    let el = FD.$('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('error', !!error);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || (error ? 4000 : 1900));
  };

  /* ---------- bytes <-> base64 / data URLs ---------- */
  FD.bytesToBase64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  FD.base64ToBytes = (b64) => {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  FD.dataUrlToBytes = (url) => FD.base64ToBytes(url.slice(url.indexOf(',') + 1));

  FD.isMac =/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  FD.modKey = FD.isMac ? '⌘' : 'Ctrl+';
})();
