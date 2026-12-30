/* flowchart.dev — application shell: commands, menus, toolbar, shortcuts, files */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const app = (FD.app = {});
  const M = FD.modKey;

  /* ================= modal helper ================= */
  FD.ui = {
    modal(title, body, { wide = false, onClose } = {}) {
      const back = document.createElement('div');
      back.className = 'modal-backdrop';
      back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${FD.esc(title)}">
        <div class="modal-head"><h2>${FD.esc(title)}</h2><button class="icon-btn" data-close title="Close">${FD.icon('close')}</button></div>
        <div class="modal-body">${body}</div></div>`;
      document.body.appendChild(back);
      const close = () => {
        back.remove();
        document.removeEventListener('keydown', onKey, true);
        onClose && onClose();
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      document.addEventListener('keydown', onKey, true);
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
      back.querySelector('[data-close]').addEventListener('click', close);
      return { el: back.querySelector('.modal'), close };
    },
  };

  /* ================= commands ================= */
  const hasSel = () => ed.sel.size > 0;
  const hasNodes = (k = 1) => ed.selectedNodes().length >= k;
  const notEmpty = () => store.doc.nodes.length + store.doc.edges.length > 0;

  const C = (app.commands = {
    new: { label: 'New diagram', run: newDiagram },
    open: { label: 'Open…', kbd: `${M}O`, run: () => FD.$('#fileInput').click() },
    import: { label: 'Import…', kbd: `${M}I`, run: () => FD.importer.open() },
    save: { label: 'Save as file (.json)', kbd: `${M}S`, run: saveJSON },
    export: { label: 'Export image…', kbd: `${M}E`, run: () => FD.exporter.open('image') },
    embed: { label: 'Embed & code…', run: () => FD.exporter.open('embed') },
    png: { label: 'Download PNG', run: () => FD.exporter.download('png', { scale: 2, background: 'page', padding: 20 }), enabled: notEmpty },
    jpg: { label: 'Download JPG', run: () => FD.exporter.download('jpg', { scale: 2, background: 'page', padding: 20 }), enabled: notEmpty },
    svg: { label: 'Download SVG', run: () => FD.exporter.download('svg', { background: 'page', padding: 20 }), enabled: notEmpty },

    undo: { label: 'Undo', kbd: `${M}Z`, run: () => store.undo(), enabled: () => store.canUndo() },
    redo: { label: 'Redo', kbd: FD.isMac ? '⇧⌘Z' : 'Ctrl+Y', run: () => store.redo(), enabled: () => store.canRedo() },
    cut: { label: 'Cut', kbd: `${M}X`, run: () => ed.cut(), enabled: hasSel },
    copy: { label: 'Copy', kbd: `${M}C`, run: () => ed.copy(), enabled: hasSel },
    paste: { label: 'Paste', kbd: `${M}V`, run: () => ed.paste(), enabled: () => ed.hasClipboard() },
    duplicate: { label: 'Duplicate', kbd: `${M}D`, run: () => ed.duplicate(), enabled: hasSel },
    delete: { label: 'Delete', kbd: 'Del', run: () => ed.deleteSelection(), enabled: hasSel },
    selectAll: { label: 'Select all', kbd: `${M}A`, run: () => ed.selectAll(), enabled: notEmpty },
    editText: { label: 'Edit text', kbd: 'F2', run: () => { const id = [...ed.sel][0]; if (id) ed.editText(id); }, enabled: () => ed.sel.size === 1 },

    zoomIn: { label: 'Zoom in', kbd: `${M}+`, run: () => ed.zoomIn() },
    zoomOut: { label: 'Zoom out', kbd: `${M}−`, run: () => ed.zoomOut() },
    zoomReset: { label: 'Actual size', kbd: `${M}0`, run: () => ed.zoomReset() },
    fit: { label: 'Fit to screen', kbd: '⇧1', run: () => ed.fit() },
    grid: { label: 'Grid', run: () => toggleSetting('grid'), checked: () => store.doc.settings.grid },
    snap: { label: 'Snap to grid', run: () => toggleSetting('snap'), checked: () => store.doc.settings.snap },
    sidebar: { label: 'Shape library', run: () => app.togglePanel('sidebar'), checked: () => isPanelOpen('sidebar') },
    format: { label: 'Format panel', run: () => app.togglePanel('format'), checked: () => isPanelOpen('format') },

    rotateCW: { label: 'Rotate 90° clockwise', kbd: `${M}R`, run: () => ed.rotateBy(90), enabled: () => hasNodes(1) },
    rotateCCW: { label: 'Rotate 90° counter-clockwise', kbd: FD.isMac ? '⇧⌘R' : 'Ctrl+Shift+R', run: () => ed.rotateBy(-90), enabled: () => hasNodes(1) },
    rotateReset: { label: 'Reset rotation', run: () => ed.rotateBy(0, true), enabled: () => ed.selectedNodes().some((n) => FD.rotation(n)) },
    front: { label: 'Bring to front', kbd: `${M}]`, run: () => ed.bringToFront(), enabled: hasSel },
    back: { label: 'Send to back', kbd: `${M}[`, run: () => ed.sendToBack(), enabled: hasSel },
    alignLeft: { label: 'Align left', run: () => ed.align('left'), enabled: () => hasNodes(2) },
    alignCenter: { label: 'Align centre', run: () => ed.align('center'), enabled: () => hasNodes(2) },
    alignRight: { label: 'Align right', run: () => ed.align('right'), enabled: () => hasNodes(2) },
    alignTop: { label: 'Align top', run: () => ed.align('top'), enabled: () => hasNodes(2) },
    alignMiddle: { label: 'Align middle', run: () => ed.align('middle'), enabled: () => hasNodes(2) },
    alignBottom: { label: 'Align bottom', run: () => ed.align('bottom'), enabled: () => hasNodes(2) },
    distH: { label: 'Distribute horizontally', run: () => ed.distribute('h'), enabled: () => hasNodes(3) },
    distV: { label: 'Distribute vertically', run: () => ed.distribute('v'), enabled: () => hasNodes(3) },
    reverse: { label: 'Reverse direction', run: reverseEdges, enabled: () => ed.selectedEdges().length > 0 },

    shortcuts: { label: 'Keyboard shortcuts', kbd: '?', run: showShortcuts },
    about: { label: 'About flowchart.dev', run: showAbout },
  });

  app.run = (name) => {
    const c = C[name];
    if (!c || (c.enabled && !c.enabled())) return;
    app.closePopups();
    c.run();
  };

  const MENUS = {
    file: ['new', 'open', 'import', 'save', '-', 'export', 'embed', '-', 'png', 'jpg', 'svg'],
    edit: ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'duplicate', 'delete', '-', 'selectAll', 'editText'],
    view: ['zoomIn', 'zoomOut', 'zoomReset', 'fit', '-', 'grid', 'snap', '-', 'sidebar', 'format'],
    arrange: ['front', 'back', '-', 'rotateCW', 'rotateCCW', 'rotateReset', '-', 'alignLeft', 'alignCenter', 'alignRight', 'alignTop', 'alignMiddle', 'alignBottom', '-', 'distH', 'distV', '-', 'reverse'],
    help: ['shortcuts', 'about'],
  };

  /* ================= popups (menus + context menu) ================= */
  const popup = FD.$('#popup');
  let openMenu = null;

  function renderPopup(items, x, y) {
    popup.innerHTML = items.map((id) => {
      if (id === '-') return '<div class="sep"></div>';
      const c = C[id];
      const dis = c.enabled && !c.enabled();
      const chk = c.checked ? (c.checked() ? FD.icon('check', 14) : '') : '';
      return `<button data-run="${id}"${dis ? ' disabled' : ''}><span class="chk">${chk}</span><span class="lbl">${c.label}</span>${c.kbd ? `<kbd>${c.kbd}</kbd>` : ''}</button>`;
    }).join('');
    popup.hidden = false;
    const r = popup.getBoundingClientRect();
    popup.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 6)) + 'px';
    popup.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 6)) + 'px';
  }

  app.closePopups = () => {
    popup.hidden = true;
    if (openMenu) { openMenu.classList.remove('open'); openMenu = null; }
  };

  function showMenu(btn) {
    app.closePopups();
    openMenu = btn;
    btn.classList.add('open');
    const r = btn.getBoundingClientRect();
    renderPopup(MENUS[btn.dataset.menu], r.left, r.bottom + 4);
  }

  app.showContextMenu = (x, y) => {
    app.closePopups();
    let items;
    const edges = ed.selectedEdges().length, nodes = ed.selectedNodes().length;
    if (!ed.sel.size) items = ['paste', 'selectAll', '-', 'fit', 'grid', 'snap'];
    else {
      items = ['editText', '-', 'cut', 'copy', 'paste', 'duplicate', 'delete', '-', 'front', 'back'];
      if (nodes) items.push('-', 'rotateCW', 'rotateCCW');
      if (nodes > 1) items.push('-', 'alignLeft', 'alignCenter', 'alignRight', 'alignTop', 'alignMiddle', 'alignBottom');
      if (edges) items.push('-', 'reverse');
    }
    renderPopup(items, x, y);
  };

  popup.addEventListener('click', (e) => {
    const b = e.target.closest('[data-run]');
    if (b && !b.disabled) app.run(b.dataset.run);
  });

  FD.$('#menubar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]');
    if (!b) return;
    if (openMenu === b) app.closePopups(); else showMenu(b);
  });
  FD.$('#menubar').addEventListener('pointerover', (e) => {
    const b = e.target.closest('[data-menu]');
    if (b && openMenu && openMenu !== b) showMenu(b);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!popup.hidden && !popup.contains(e.target) && !e.target.closest('#menubar')) app.closePopups();
  });
  window.addEventListener('blur', app.closePopups);

  /* ================= toolbar ================= */
  const TB = [
    ['sidebar', 'shapes', 'Shape library'], '|',
    ['undo', 'undo', `Undo (${M}Z)`], ['redo', 'redo', 'Redo'], '|',
    ['delete', 'trash', 'Delete'], ['duplicate', 'duplicate', `Duplicate (${M}D)`, 1], ['front', 'front', 'Bring to front', 1], ['back', 'back', 'Send to back', 1], '|m',
    ['route:straight', 'straight', 'Straight connector'], ['route:orthogonal', 'orthogonal', 'Elbow connector'], ['route:curved', 'curved', 'Curved connector'],
    '~',
    ['zoomOut', 'zoomOut', 'Zoom out', 1], ['zoomLabel'], ['zoomIn', 'zoomIn', 'Zoom in', 1], ['fit', 'fit', 'Fit to screen'], '|',
    ['format', 'panel', 'Format panel'],
  ];

  function buildToolbar() {
    const tb = FD.$('#toolbar');
    tb.innerHTML = TB.map((t) => {
      if (t === '|' || t === '|m') return `<span class="tb-sep${t === '|m' ? ' m-hide' : ''}"></span>`;
      if (t === '~') return '<span class="tb-spacer"></span>';
      if (t[0] === 'zoomLabel') return `<button class="zoom-label m-hide" data-cmd="zoomReset" id="zoomLabel" title="Reset zoom (${M}0)">100%</button>`;
      return `<button class="icon-btn${t[3] ? ' m-hide' : ''}" data-cmd="${t[0]}" title="${t[2]}" aria-label="${t[2]}">${FD.icon(t[1])}</button>`;
    }).join('');
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (!b || b.disabled) return;
    const cmd = b.dataset.cmd;
    if (cmd.startsWith('route:')) { setRoute(cmd.slice(6)); return; }
    app.run(cmd);
  });

  function setRoute(route) {
    const edges = ed.selectedEdges();
    if (edges.length) ed.applyStyle({ route }, { nodes: false });
    else {
      store.edgeDefaults.route = route;
      try { localStorage.setItem('flowchartdev.edgeDefaults', JSON.stringify(store.edgeDefaults)); } catch (e) { /* ignore */ }
      FD.toast(`New connectors: ${{ straight: 'straight', orthogonal: 'elbow', curved: 'curved' }[route]}`);
    }
    FD.format.refresh();
    updateToolbar();
  }

  function updateToolbar() {
    for (const b of FD.$$('#toolbar [data-cmd]')) {
      const cmd = b.dataset.cmd;
      if (cmd.startsWith('route:')) {
        const edges = ed.selectedEdges();
        const route = edges.length ? edges[0].style.route : store.edgeDefaults.route;
        b.classList.toggle('on', route === cmd.slice(6));
        continue;
      }
      const c = C[cmd];
      if (!c) continue;
      b.disabled = !!(c.enabled && !c.enabled());
      if (c.checked) b.classList.toggle('on', c.checked());
    }
    const zl = FD.$('#zoomLabel');
    if (zl) zl.textContent = Math.round(ed.view.zoom * 100) + '%';
  }
  const updateToolbarSoon = FD.debounce(updateToolbar, 30);

  /* ================= panels ================= */
  const appEl = FD.$('#app');
  const isMobile = () => window.innerWidth < 760;
  const isPanelOpen = (p) => !appEl.classList.contains(`no-${p}`);
  app.togglePanel = (p, force) => {
    const open = force !== undefined ? force : !isPanelOpen(p);
    appEl.classList.toggle(`no-${p}`, !open);
    if (open && isMobile()) appEl.classList.add(p === 'sidebar' ? 'no-format' : 'no-sidebar');
    appEl.classList.toggle('drawer-open', isMobile() && (isPanelOpen('sidebar') || isPanelOpen('format')));
    ed.invalidate(false);
    updateToolbar();
  };
  FD.$('#scrim').addEventListener('click', () => { app.togglePanel('sidebar', false); app.togglePanel('format', false); });

  /* ================= settings / files ================= */
  function toggleSetting(key) {
    store.doc.settings[key] = !store.doc.settings[key];
    store.save();
    ed.invalidate(true);
    FD.format.refresh();
  }

  function newDiagram() {
    if (notEmpty() && !confirm('Start a new diagram? The current one will be replaced (export or save it first if you need it).')) return;
    store.newDoc();
    ed.setSelection([]);
    ed.view = { x: 0, y: 0, zoom: 1 };
    ed.fit();
    syncTitle();
  }

  function saveJSON() {
    FD.download(`${FD.safeFilename(store.doc.title)}.json`, store.exportJSON(), 'application/json');
    FD.toast('Diagram saved as JSON');
  }

  // File → Open and drag-and-drop both go through the importer's validation
  FD.$('#fileInput').setAttribute('accept', FD.importer.ACCEPT);
  FD.$('#fileInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) FD.importer.openFile(f);
  });

  const wrap = FD.$('#canvasWrap');
  wrap.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); wrap.classList.add('file-over'); } });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('file-over'));
  wrap.addEventListener('drop', (e) => {
    wrap.classList.remove('file-over');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    FD.importer.open({ file: f });
  });

  function reverseEdges() {
    for (const e of ed.selectedEdges()) {
      [e.source, e.target] = [e.target, e.source];
      [e.style.startArrow, e.style.endArrow] = [e.style.endArrow, e.style.startArrow];
    }
    store.commit();
  }

  /* ================= title & save state ================= */
  const titleEl = FD.$('#docTitle');
  app.syncTitle = () => syncTitle();
  function syncTitle() {
    titleEl.value = store.doc.title;
    document.title = `${store.doc.title} — flowchart.dev`;
  }
  titleEl.addEventListener('change', () => {
    store.doc.title = titleEl.value.trim() || 'Untitled diagram';
    syncTitle();
    store.save();
  });
  titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') titleEl.blur(); e.stopPropagation(); });

  const saveState = FD.$('#saveState');
  const markSaved = FD.debounce(() => { saveState.textContent = 'Saved'; saveState.classList.remove('busy'); }, 700);
  store.on(() => { saveState.textContent = 'Saving…'; saveState.classList.add('busy'); markSaved(); });

  /* ================= dialogs ================= */
  function showShortcuts() {
    const rows = [
      ['Select / move', 'Click, drag'], ['Add to selection', '⇧ Click'], ['Box select', 'Drag on empty canvas'],
      ['Pan', 'Scroll · Space + drag · middle mouse'], ['Zoom', `${M}scroll · pinch · ${M}+ / ${M}−`], ['Fit to screen', '⇧1'],
      ['Edit text', 'Double-click · F2 · Enter · just type'], ['New line in text', '⇧Enter'], ['Finish editing', 'Enter · Esc to cancel'],
      ['Connect shapes', 'Drag from a blue dot or arrow'], ['Add connected shape', 'Click a blue arrow'],
      ['Undo / redo', `${M}Z / ${FD.isMac ? '⇧⌘Z' : 'Ctrl+Y'}`], ['Copy / cut / paste', `${M}C / ${M}X / ${M}V`], ['Duplicate', `${M}D`],
      ['Delete', 'Delete · Backspace'], ['Nudge', 'Arrow keys (⇧ for 10px)'], ['Keep proportions', '⇧ while resizing'],
      ['Disable snapping', 'Alt while dragging'], ['Front / back', `${M}] / ${M}[`], ['Rotate 90°', `${M}R (⇧ counter-clockwise) · drag the round handle`], ['Import', `${M}I`], ['Select all', `${M}A`],
      ['Save file', `${M}S`], ['Open file', `${M}O`], ['Export', `${M}E`],
    ];
    FD.ui.modal('Keyboard shortcuts', `<table class="shortcuts">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`);
  }

  function showAbout() {
    FD.ui.modal('About flowchart.dev', `<div class="about">
      <p><b>flowchart.dev</b> is a free, minimal diagram builder that runs entirely in your browser. Nothing is uploaded — your work is saved locally.</p>
      <p>Export to PNG, JPG or SVG, copy embed code, or save a <code>.json</code> file to keep editing later. SVG exports also contain the editable diagram, so you can open them again here.</p>
      <p class="muted">Made by BKDevLabs · <a href="https://github.com/bkdevlabs/flowchart.dev" target="_blank" rel="noopener">Source on GitHub</a></p></div>`);
  }

  /* ================= keyboard ================= */
  const isTyping = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal-backdrop')) return;
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const lower = k.toLowerCase();

    if (k === ' ' && !mod) { if (!ed.spaceDown) { ed.spaceDown = true; wrap.classList.add('space-pan'); } e.preventDefault(); return; }
    if (k === 'Escape') { app.closePopups(); ed.clearSelection(); return; }

    if (mod) {
      if (lower === 'r' && hasNodes(1)) { e.preventDefault(); app.run(e.shiftKey ? 'rotateCCW' : 'rotateCW'); return; }
      const map = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', i: 'import', c: 'copy', x: 'cut', v: 'paste', d: 'duplicate', a: 'selectAll', s: 'save', o: 'open', e: 'export', 0: 'zoomReset', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', ']': 'front', '[': 'back' };
      const cmd = map[lower];
      if (cmd) { e.preventDefault(); app.run(cmd); }
      return;
    }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); app.run('delete'); return; }
    if (k === 'F2' || (k === 'Enter' && ed.sel.size === 1)) { e.preventDefault(); app.run('editText'); return; }
    if (k === '!' || (e.shiftKey && e.code === 'Digit1')) { e.preventDefault(); ed.fit(); return; }
    if (k === '?') { e.preventDefault(); showShortcuts(); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[k] && ed.sel.size) {
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      ed.nudge(arrows[k][0] * s, arrows[k][1] * s);
      return;
    }
    // start typing on a selected shape to replace its text
    if (k.length === 1 && !e.altKey && ed.sel.size === 1) {
      e.preventDefault();
      ed.editText([...ed.sel][0], k);
    }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') { ed.spaceDown = false; wrap.classList.remove('space-pan'); }
  });
  window.addEventListener('blur', () => { ed.spaceDown = false; wrap.classList.remove('space-pan'); });

  /* ================= boot ================= */
  try {
    const d = JSON.parse(localStorage.getItem('flowchartdev.edgeDefaults') || 'null');
    if (d) Object.assign(store.edgeDefaults, d);
  } catch (e) { /* ignore */ }

  if (!store.restore()) store.sample();
  buildToolbar();
  ed.init();
  FD.palette.init();
  FD.format.init();
  syncTitle();
  ed.onUI(() => updateToolbarSoon());
  if (isMobile()) { appEl.classList.add('no-sidebar', 'no-format'); }
  requestAnimationFrame(() => { ed.fit(); updateToolbar(); });
})();
