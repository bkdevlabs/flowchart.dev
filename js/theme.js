/* flowchart.dev — theme (loaded in <head> so the page never flashes the wrong colours).
 * Preference: 'system' (default), 'dark' or 'light'. */
(function () {
  'use strict';
  const KEY = 'flowchartdev.theme';
  const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let pref = 'system';
  try { const v = localStorage.getItem(KEY); if (v === 'dark' || v === 'light' || v === 'system') pref = v; } catch (e) { /* ignore */ }
  const listeners = new Set();

  const resolved = () => (pref === 'system' ? (media && media.matches ? 'dark' : 'light') : pref);
  const apply = () => {
    document.documentElement.dataset.theme = resolved();
    listeners.forEach((fn) => fn(resolved()));
  };

  window.FD = window.FD || {};
  window.FD.theme = {
    get pref() { return pref; },
    get current() { return resolved(); },
    set(p) {
      pref = p === 'dark' || p === 'light' ? p : 'system';
      try { localStorage.setItem(KEY, pref); } catch (e) { /* ignore */ }
      apply();
    },
    /** cycle system → dark → light → system */
    cycle() { this.set(pref === 'system' ? 'dark' : pref === 'dark' ? 'light' : 'system'); },
    on(fn) { listeners.add(fn); },
  };
  if (media && media.addEventListener) media.addEventListener('change', () => { if (pref === 'system') apply(); });
  apply();
})();
