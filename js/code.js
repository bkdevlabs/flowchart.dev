/* flowchart.dev — Code ⇄ Canvas drawer.
 * The diagram as Mermaid or JSON, edited live: valid code is applied to the canvas
 * (one undo step per change, positions of existing shapes kept), canvas edits flow back
 * into the code whenever you're not in the middle of typing.
 *
 * Mermaid round trips are faithful: the drawer edits the code you wrote rather than
 * regenerating it (ids, comments, style lines and formatting stay), and applying code only
 * removes what you deleted from it — pictures and loose connectors, which Mermaid can't
 * express, always stay on the canvas.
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
  let dirty = false, applying = false, timer = 0, lastApplied = '', notShown = { pictures: 0, edges: 0 };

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

  /**
   * The diagram as Mermaid: the stored source with only the canvas changes patched in. The
   * result and the ids given to new shapes are remembered as part of the current step.
   */
  code.mermaid = () => {
    const doc = store.doc;
    if (!doc.nodes.length && !doc.edges.length) { notShown = { pictures: 0, edges: 0 }; return ''; }
    const r = FD.mermaid.sync(doc.mermaid || '', doc);
    notShown = r.notShown;
    const stale = r.code !== (doc.mermaid || '') || doc.nodes.some((n) => r.mids.has(n.id) && n.mid !== r.mids.get(n.id));
    if (stale) {
      store.amend((d) => {
        d.mermaid = r.code;
        for (const n of d.nodes) { const m = r.mids.get(n.id); if (m) n.mid = m; }
      });
    }
    return r.code;
  };

  /** Current diagram → code. */
  function generate() {
    if (state.tab === 'json') {
      const d = JSON.parse(store.exportJSON());
      delete d.mermaid;
      for (const n of d.nodes) if (n.style && n.style.src) n.style.src = '@image:' + n.id; // keep pictures out of the text
      return JSON.stringify(d, null, 2);
    }
    return code.mermaid();
  }

  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  function canvasOnlyNote() {
    if (state.tab === 'json') return '';
    const bits = [];
    if (notShown.pictures) bits.push(plural(notShown.pictures, 'picture'));
    if (notShown.edges) bits.push(plural(notShown.edges, 'loose connector'));
    return bits.length ? ` · ${bits.join(' and ')} stay${bits.length === 1 && (notShown.pictures + notShown.edges) === 1 ? 's' : ''} on the canvas only` : '';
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
    setStatus('ok', d.nodes.length || d.edges.length ? `In sync · ${plural(d.nodes.length, 'shape')}, ${plural(d.edges.length, 'connector')}${canvasOnlyNote()}` : 'Empty canvas — type or paste code');
  }

  /** Code → canvas. */
  function apply() {
    const text = ta.value;
    if (text === lastApplied) { dirty = false; sync(); return; }
    if (!text.trim()) { setStatus('busy', state.tab === 'json' ? 'Type JSON to build the diagram' : 'Type Mermaid to build the diagram'); return; }
    let doc, warnings = [], removed = null;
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
        if (store.doc.mermaid && !doc.mermaid) doc.mermaid = store.doc.mermaid;
      } else {
        const g = FD.mermaid.parse(text);
        let prev = null;
        try { prev = lastApplied.trim() ? FD.mermaid.parse(lastApplied) : null; } catch (e) { prev = null; }
        ({ doc, warnings, removed } = FD.mermaid.toDoc(g, { base: store.doc, prev: prev || { nodes: [], edges: [], groups: [] } }));
        if (text.length <= FD.LIMITS.mermaid) doc.mermaid = text;
      }
    } catch (err) {
      const msg = err instanceof FD.ImportError ? err.message + (err.hint ? ' ' + err.hint : '') : String(err.message || err);
      setStatus('err', msg);
      return;
    }
    const wasEmpty = !store.doc.nodes.length;
    applying = true;
    let ok;
    try {
      ok = store.replaceDoc(doc);
      if (ok) lastApplied = text;
      dirty = document.activeElement === ta;
    } finally { applying = false; }
    if (!ok) { setStatus('err', 'Not applied: the diagram would be too large.'); return; }
    if (wasEmpty) ed.fit();
    FD.app.syncTitle();
    if (state.tab === 'mermaid') notShown = FD.mermaid.sync(text, store.doc).notShown;
    const gone = removed && (removed.nodes || removed.edges)
      ? ` · removed ${[removed.nodes && plural(removed.nodes, 'shape'), removed.edges && plural(removed.edges, 'connector')].filter(Boolean).join(' and ')} (undo with ${FD.modKey}Z)` : '';
    const summary = `${plural(doc.nodes.length, 'shape')}, ${plural(doc.edges.length, 'connector')}`;
    setStatus(warnings.length || gone ? 'busy' : 'ok', `Applied · ${warnings.length ? warnings[0] : summary}${gone}${canvasOnlyNote()}`);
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
