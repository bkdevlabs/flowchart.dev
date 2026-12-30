/* flowchart.dev — shape library sidebar: categories, search, drag & drop */
(function () {
  'use strict';
  const FD = window.FD;
  const COLLAPSE_KEY = 'flowchartdev.collapsed';

  const palette = (FD.palette = {});
  let root, list, search;
  let collapsed;

  try { collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')); } catch (e) { collapsed = new Set(); }

  /** Small SVG thumbnail of a shape, drawn by the real renderer. */
  palette.preview = (type, size = 36) => {
    const def = FD.shapeDef(type);
    const node = { id: 'p', type, x: 0, y: 0, w: def.w, h: def.h, text: '', style: Object.assign({}, FD.DEFAULT_STYLE, def.style || {}) };
    if (type === 'text') {
      return `<svg viewBox="0 0 40 40" width="${size}" height="${size}"><text x="20" y="28" text-anchor="middle" font-family="${FD.FONT}" font-size="24" fill="#334155">T</text></svg>`;
    }
    if (node.style.fill === 'none' && def.container) node.style.fill = '#ffffff';
    const pad = Math.max(def.w, def.h) * 0.06;
    return `<svg viewBox="${-pad} ${-pad} ${def.w + pad * 2} ${def.h + pad * 2}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet">${FD.renderNode(node, { export: true })}</svg>`;
  };

  palette.init = () => {
    root = FD.$('#sidebar');
    root.innerHTML = `
      <div class="sidebar-search">
        ${FD.icon('search', 16)}
        <input id="shapeSearch" type="search" placeholder="Search shapes" autocomplete="off" spellcheck="false" aria-label="Search shapes">
      </div>
      <div class="shape-lib" id="shapeLib"></div>
      <div class="sidebar-foot">Drag onto the canvas, or click to add · <kbd>/</kbd> to search</div>`;
    list = FD.$('#shapeLib');
    search = FD.$('#shapeSearch');
    search.addEventListener('input', render);
    render();
    list.addEventListener('click', (e) => {
      const head = e.target.closest('.cat-head');
      if (!head) return;
      const id = head.dataset.cat;
      if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
      try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed])); } catch (err) { /* ignore */ }
      head.parentElement.classList.toggle('collapsed', collapsed.has(id));
      head.setAttribute('aria-expanded', String(!collapsed.has(id)));
    });
    palette.bindDrag(list);
    palette.bindKeys(list, () => FD.app.togglePanel('sidebar', false));
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); FD.app.togglePanel('sidebar', false); }
      if (e.key === 'Enter') { const first = list.querySelector('.shape-item'); if (first) { FD.editor.addShape(first.dataset.type); FD.app.togglePanel('sidebar', false); } }
      e.stopPropagation();
    });
  };

  palette.focusSearch = () => { search.value = ''; render(); search.focus(); };

  /** Make every `.shape-item` / `[data-type]` inside `el` draggable onto the canvas. */
  palette.bindDrag = (el) => el.addEventListener('pointerdown', onItemDown);

  /** Keyboard (Enter / Space on a focused shape) adds it in the middle of the view. */
  palette.bindKeys = (el, after) => el.addEventListener('click', (e) => {
    const item = e.target.closest('[data-type]');
    if (!item || e.detail !== 0) return; // pointer clicks go through the drag code
    FD.editor.addShape(item.dataset.type);
    if (after) after();
  });

  function itemHTML(s) {
    return `<button class="shape-item" data-type="${s.id}" title="${FD.esc(s.label)}" aria-label="${FD.esc(s.label)}">${palette.preview(s.id)}</button>`;
  }

  function render() {
    const q = search.value.trim().toLowerCase();
    const shapes = Object.values(FD.SHAPES).filter((s) => !s.hidden);
    if (q) {
      const hits = shapes.filter((s) => s.label.toLowerCase().includes(q) || s.id.toLowerCase().includes(q) ||
        FD.CATEGORIES.find((c) => c.id === s.cat).label.toLowerCase().includes(q));
      list.innerHTML = hits.length
        ? `<section class="cat"><div class="cat-title">Results</div><div class="shape-grid">${hits.map(itemHTML).join('')}</div></section>`
        : '<p class="no-results">No shapes match.</p>';
      return;
    }
    list.innerHTML = FD.CATEGORIES.map((c) => {
      const items = shapes.filter((s) => s.cat === c.id);
      const open = !collapsed.has(c.id);
      return `<section class="cat${open ? '' : ' collapsed'}">
        <button class="cat-head" data-cat="${c.id}" aria-expanded="${open}">${FD.icon('chevron', 14)}<span>${c.label}</span><small>${items.length}</small></button>
        <div class="shape-grid">${items.map(itemHTML).join('')}</div>
      </section>`;
    }).join('');
  }

  /* ---------- drag from palette to canvas ---------- */
  let drag = null;

  function onItemDown(e) {
    const item = e.target.closest('[data-type]');
    if (!item || e.button > 0) return;
    e.preventDefault();
    drag = { type: item.dataset.type, sx: e.clientX, sy: e.clientY, id: e.pointerId, ghost: null, item };
    item.setPointerCapture(e.pointerId);
    item.addEventListener('pointermove', onItemMove);
    item.addEventListener('pointerup', onItemUp);
    item.addEventListener('pointercancel', onItemCancel);
  }

  function onItemMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
      const def = FD.shapeDef(drag.type);
      const z = FD.editor.view.zoom;
      const g = document.createElement('div');
      g.className = 'drag-ghost';
      g.style.width = def.w * z + 'px';
      g.style.height = def.h * z + 'px';
      g.innerHTML = palette.preview(drag.type).replace(/width="\d+" height="\d+"/, 'width="100%" height="100%"');
      document.body.appendChild(g);
      drag.ghost = g;
      document.body.classList.add('dragging-shape');
      FD.app && FD.app.togglePanel('sidebar', false);
    }
    drag.ghost.style.transform = `translate(${e.clientX - drag.ghost.offsetWidth / 2}px, ${e.clientY - drag.ghost.offsetHeight / 2}px)`;
  }

  function cleanup() {
    if (!drag) return;
    drag.item.removeEventListener('pointermove', onItemMove);
    drag.item.removeEventListener('pointerup', onItemUp);
    drag.item.removeEventListener('pointercancel', onItemCancel);
    if (drag.ghost) drag.ghost.remove();
    document.body.classList.remove('dragging-shape');
    drag = null;
  }

  function onItemUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.ghost) FD.editor.dropShape(drag.type, e.clientX, e.clientY);
    else {
      FD.editor.addShape(drag.type);
      FD.app && FD.app.togglePanel('sidebar', false);
    }
    cleanup();
  }

  function onItemCancel() { cleanup(); }
})();
