/* flowchart.dev — Code ⇄ Canvas drawer.
 * The diagram as Mermaid or JSON, edited live: valid code is applied to the canvas
 * (one undo step per change, positions of existing shapes kept), canvas edits flow back
 * into the code whenever you're not in the middle of typing.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const KEY = 'flowchartdev.code';
  const SAMPLE = 'flowchart TD\n  A([Start]) --> B{Ready?}\n  B -->|yes| C[Ship it]\n  B -->|no| D[Fix it] --> B';

  const code = (FD.code = {});
  let el, ta, gutter, status, tabBtns;
  let state = { open: false, tab: 'mermaid', width: 420 };
  let dirty = false, applying = false, idMap = new Map(), timer = 0, lastApplied = '';

  try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ignore */ }
  state.tab = state.tab === 'json' ? 'json' : 'mermaid';
  state.width = FD.clamp(+state.width || 420, 280, 900);
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

  code.init = () => {
    el = FD.$('#codeDrawer');
    el.innerHTML = `
      <div class="code-head">
        <span class="title" id="codeFile">diagram.mmd</span>
        <div class="seg-toggle" role="tablist" aria-label="Code format">
          <button role="tab" data-tab="mermaid">Mermaid</button>
          <button role="tab" data-tab="json">JSON</button>
        </div>
        <button class="icon-btn" data-code="copy" title="Copy code" aria-label="Copy code">${FD.icon('copy', 16)}</button>
        <button class="icon-btn" data-code="close" title="Close code (${FD.modKey}J)" aria-label="Close code drawer">${FD.icon('close', 16)}</button>
      </div>
      <div class="code-body">
        <div class="code-gutter" aria-hidden="true">1</div>
        <textarea class="code-text" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Diagram code"></textarea>
      </div>
      <div class="code-foot"><span class="status" aria-live="polite"></span><span>${FD.isMac ? '⌘' : 'Ctrl'}+↵ apply</span></div>
      <div class="code-resize" title="Drag to resize"></div>`;
    ta = el.querySelector('.code-text');
    gutter = el.querySelector('.code-gutter');
    status = el.querySelector('.status');
    tabBtns = FD.$$('[data-tab]', el);

    ta.addEventListener('input', () => { dirty = true; lines(); clearTimeout(timer); setStatus('busy', 'Editing…'); timer = setTimeout(apply, 450); });
    ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); apply(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); code.toggle(false); return; }
      if (e.key === 'Escape') { ta.blur(); return; }
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
    });
    ta.addEventListener('blur', () => { if (!dirty) sync(); });
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab],[data-code]');
      if (!t) return;
      if (t.dataset.tab) { setTab(t.dataset.tab); return; }
      if (t.dataset.code === 'close') code.toggle(false);
      if (t.dataset.code === 'copy') FD.copyText(ta.value).then((ok) => FD.toast(ok ? 'Code copied' : 'Copy failed', { error: !ok }));
    });

    // resize
    const handle = el.querySelector('.code-resize');
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('drag');
      const x0 = e.clientX, w0 = el.offsetWidth;
      const move = (ev) => { state.width = FD.clamp(w0 + ev.clientX - x0, 280, Math.min(900, window.innerWidth * 0.7)); applyWidth(); };
      const up = () => { handle.classList.remove('drag'); handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); persist(); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });

    store.on(() => { if (!applying) { if (!dirty || document.activeElement !== ta) { dirty = false; sync(); } } });
    applyWidth();
    setTab(state.tab, true);
    code.toggle(state.open && window.innerWidth > 900, true);
  };

  function applyWidth() {
    el.style.width = state.width + 'px';
    ed.invalidate(false);
    if (FD.format) FD.format.refresh();
  }

  function lines() {
    const n = Math.max(1, ta.value.split('\n').length);
    if (gutter.childElementCount !== n) gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
    gutter.scrollTop = ta.scrollTop;
  }

  function setStatus(kind, text) { status.className = `status ${kind}`; status.textContent = text; status.title = text; }

  function setTab(tab, silent) {
    state.tab = tab;
    for (const b of tabBtns) { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    FD.$('#codeFile').textContent = tab === 'json' ? 'diagram.json' : 'diagram.mmd';
    ta.placeholder = tab === 'json' ? '{ "nodes": [], "edges": [] }' : `Type or paste a Mermaid flowchart:\n\n${SAMPLE}`;
    dirty = false;
    sync();
    if (!silent) persist();
  }

  /** Current diagram → code. */
  function generate() {
    const doc = store.doc;
    if (state.tab === 'json') {
      const d = JSON.parse(store.exportJSON());
      for (const n of d.nodes) if (n.style && n.style.src) n.style.src = '@image:' + n.id; // keep pictures out of the text
      return JSON.stringify(d, null, 2);
    }
    if (!doc.nodes.length && !doc.edges.length) { idMap = new Map(); return ''; }
    const out = FD.mermaid.stringify(doc);
    idMap = out.idMap;
    return out.code;
  }

  function sync() {
    if (!el || el.hidden) return;
    const text = generate();
    if (ta.value !== text) {
      const keep = document.activeElement === ta ? [ta.selectionStart, ta.selectionEnd, ta.scrollTop] : null;
      ta.value = text;
      if (keep) { ta.setSelectionRange(Math.min(keep[0], text.length), Math.min(keep[1], text.length)); ta.scrollTop = keep[2]; }
    }
    lastApplied = text;
    lines();
    const d = store.doc;
    setStatus('ok', d.nodes.length || d.edges.length ? `In sync · ${d.nodes.length} shape${d.nodes.length === 1 ? '' : 's'}, ${d.edges.length} connector${d.edges.length === 1 ? '' : 's'}` : 'Empty canvas — type or paste code');
  }

  /** Code → canvas. */
  function apply() {
    const text = ta.value;
    if (text === lastApplied) { dirty = false; sync(); return; }
    if (!text.trim()) { setStatus('busy', state.tab === 'json' ? 'Type JSON to build the diagram' : 'Type Mermaid to build the diagram'); return; }
    let doc, warnings = [], nextMap = null;
    try {
      if (state.tab === 'json') {
        const raw = FD.parseJSON(text);
        if (raw && Array.isArray(raw.nodes)) {
          for (const n of raw.nodes) {
            const src = n && n.style && n.style.src;
            if (typeof src === 'string' && src.startsWith('@image:')) { const old = store.node(src.slice(7)); n.style.src = old && old.style.src; }
          }
        }
        ({ doc, warnings } = FD.sanitizeDoc(raw));
      } else {
        const g = FD.mermaid.parse(text);
        ({ doc, warnings, idMap: nextMap } = FD.mermaid.toDoc(g, { base: store.doc, idMap }));
      }
    } catch (err) {
      const msg = err instanceof FD.ImportError ? err.message + (err.hint ? ' ' + err.hint : '') : String(err.message || err);
      setStatus('err', msg);
      return;
    }
    const wasEmpty = !store.doc.nodes.length;
    applying = true;
    try {
      store.replaceDoc(doc);
      if (nextMap) idMap = nextMap;
      lastApplied = text;
      dirty = document.activeElement === ta;
    } finally { applying = false; }
    if (wasEmpty) ed.fit();
    FD.app.syncTitle();
    setStatus(warnings.length ? 'busy' : 'ok', warnings.length ? `Applied · ${warnings[0]}` : `Applied · ${doc.nodes.length} shape${doc.nodes.length === 1 ? '' : 's'}, ${doc.edges.length} connector${doc.edges.length === 1 ? '' : 's'}`);
  }

  code.isOpen = () => !!el && !el.hidden;
  code.toggle = (force, silent) => {
    const open = force !== undefined ? !!force : el.hidden;
    el.hidden = !open;
    state.open = open;
    if (!silent) persist();
    if (open) { dirty = false; sync(); }
    ed.invalidate(false);
    FD.app && FD.app.updateChrome && FD.app.updateChrome();
  };
  code.open = (tab, { focus = true } = {}) => {
    code.toggle(true);
    if (tab && tab !== state.tab) setTab(tab);
    if (focus) { ta.focus(); if (!ta.value) ta.setSelectionRange(0, 0); }
  };
})();
