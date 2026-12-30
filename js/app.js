/* flowchart.dev — application shell: commands, ⌘K palette, dock, floating chrome, shortcuts, boot */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const app = (FD.app = {});
  const M = FD.modKey;
  const $ = FD.$;

  /* ================= modal helper ================= */
  FD.ui = {
    modal(title, body, { wide = false, onClose } = {}) {
      const back = document.createElement('div');
      back.className = 'modal-backdrop';
      back.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${FD.esc(title)}">
        <div class="modal-head"><h2>${FD.esc(title)}</h2><button class="icon-btn" data-close title="Close (Esc)" aria-label="Close">${FD.icon('close')}</button></div>
        <div class="modal-body">${body}</div></div>`;
      const prevFocus = document.activeElement;
      document.body.appendChild(back);
      const close = () => {
        back.remove();
        document.removeEventListener('keydown', onKey, true);
        onClose && onClose();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        if (e.key === 'Tab') trapFocus(back.querySelector('.modal'), e);
      };
      document.addEventListener('keydown', onKey, true);
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
      back.querySelector('[data-close]').addEventListener('click', close);
      requestAnimationFrame(() => { const f = back.querySelector('.modal-body button, .modal-body input, .modal-body textarea, [data-close]'); if (f) f.focus(); });
      return { el: back.querySelector('.modal'), close };
    },
  };
  function trapFocus(container, e) {
    const items = [...container.querySelectorAll('button:not([disabled]), input:not([hidden]), textarea, select, a[href], [tabindex="0"]')].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ================= commands ================= */
  const hasSel = () => ed.sel.size > 0;
  const hasNodes = (k = 1) => ed.selectedNodes().length >= k;
  const notEmpty = () => store.doc.nodes.length + store.doc.edges.length > 0;
  const routeName = { straight: 'straight', orthogonal: 'elbow', curved: 'curved' };

  const C = (app.commands = {
    palette: { label: 'Command palette', kbd: `${M}K`, run: () => openPalette(), palette: false },
    new: { label: 'New blank diagram', run: newDiagram, keys: 'clear reset empty start' },
    open: { label: 'Open file…', kbd: `${M}O`, run: () => $('#fileInput').click(), keys: 'load file json' },
    import: { label: 'Import…', kbd: `${M}I`, run: () => FD.importer.open(), keys: 'json png svg mermaid drawio draw.io xml upload paste embed' },
    pasteCode: { label: 'Paste Mermaid / JSON', run: () => FD.code.open('mermaid'), keys: 'code editor mermaid json llm ai paste' },
    toggleCode: { label: 'Toggle code drawer', kbd: `${M}J`, run: () => FD.code.toggle(), checked: () => FD.code.isOpen(), keys: 'code mermaid json split' },
    codeMermaid: { label: 'Edit as Mermaid', run: () => FD.code.open('mermaid'), keys: 'code' },
    codeJSON: { label: 'Edit as JSON', run: () => FD.code.open('json'), keys: 'code' },
    save: { label: 'Save as .json file', kbd: `${M}S`, run: saveJSON, keys: 'download backup' },
    downloadBackup: { label: 'Download autosave backup', run: downloadBackup, keys: 'recover restore conflict other tab' },
    export: { label: 'Export image…', kbd: `${M}E`, run: () => FD.exporter.open('image'), keys: 'png jpg jpeg svg download picture' },
    embed: { label: 'Embed & code…', run: () => FD.exporter.open('embed'), keys: 'html markdown data uri base64 readme' },
    share: { label: 'Copy share link', run: shareLink, enabled: notEmpty, keys: 'url link hash send' },
    png: { label: 'Download PNG', run: () => FD.exporter.download('png', { scale: 2, background: 'page', padding: 20 }), enabled: notEmpty },
    jpg: { label: 'Download JPG', run: () => FD.exporter.download('jpg', { scale: 2, background: 'page', padding: 20 }), enabled: notEmpty },
    svg: { label: 'Download SVG', run: () => FD.exporter.download('svg', { background: 'page', padding: 20 }), enabled: notEmpty },
    copyMermaid: { label: 'Copy as Mermaid', run: copyMermaid, enabled: notEmpty, keys: 'clipboard code' },

    undo: { label: 'Undo', kbd: `${M}Z`, run: () => store.undo(), enabled: () => store.canUndo() },
    redo: { label: 'Redo', kbd: FD.isMac ? '⇧⌘Z' : 'Ctrl+Y', run: () => store.redo(), enabled: () => store.canRedo() },
    cut: { label: 'Cut', kbd: `${M}X`, run: () => ed.cut(), enabled: hasSel },
    copy: { label: 'Copy', kbd: `${M}C`, run: () => ed.copy(), enabled: hasSel },
    paste: { label: 'Paste', kbd: `${M}V`, run: () => ed.paste(), enabled: () => ed.hasClipboard() },
    duplicate: { label: 'Duplicate', kbd: `${M}D`, run: () => ed.duplicate(), enabled: hasSel },
    delete: { label: 'Delete', kbd: 'Del', run: () => ed.deleteSelection(), enabled: hasSel },
    selectAll: { label: 'Select all', kbd: `${M}A`, run: () => ed.selectAll(), enabled: notEmpty },
    editText: { label: 'Edit text', kbd: 'Enter', run: () => { const id = [...ed.sel][0]; if (id) ed.editText(id); }, enabled: () => ed.sel.size === 1, keys: 'label rename' },
    inspector: { label: 'More options (inspector)', run: () => app.toggleInspector(), enabled: hasSel, checked: () => app.inspectorOpen(), keys: 'format style opacity shadow position' },

    shapes: { label: 'Shape library', kbd: '/', run: () => app.togglePanel('sidebar', true), keys: 'add insert icons' },
    zoomIn: { label: 'Zoom in', kbd: `${M}+`, run: () => ed.zoomIn() },
    zoomOut: { label: 'Zoom out', kbd: `${M}−`, run: () => ed.zoomOut() },
    zoomReset: { label: 'Zoom to 100%', kbd: `${M}0`, run: () => ed.zoomReset() },
    fit: { label: 'Zoom to fit', kbd: '⇧1', run: () => ed.fit() },
    grid: { label: 'Show grid', run: () => toggleSetting('grid'), checked: () => store.doc.settings.grid, keys: 'dots' },
    snap: { label: 'Snap to grid', run: () => toggleSetting('snap'), checked: () => store.doc.settings.snap },
    canvasSettings: { label: 'Canvas settings…', run: openCanvasSettings, keys: 'background page colour color grid snap connectors defaults' },
    themeSystem: { label: 'Theme: match system', run: () => FD.theme.set('system'), checked: () => FD.theme.pref === 'system', keys: 'appearance auto' },
    themeDark: { label: 'Theme: dark', run: () => FD.theme.set('dark'), checked: () => FD.theme.pref === 'dark', keys: 'appearance night' },
    themeLight: { label: 'Theme: light', run: () => FD.theme.set('light'), checked: () => FD.theme.pref === 'light', keys: 'appearance day' },
    'route:straight': { label: 'Connectors: straight', run: () => setRoute('straight'), checked: () => currentRoute() === 'straight', keys: 'line arrow' },
    'route:orthogonal': { label: 'Connectors: elbow', run: () => setRoute('orthogonal'), checked: () => currentRoute() === 'orthogonal', keys: 'line arrow orthogonal' },
    'route:curved': { label: 'Connectors: curved', run: () => setRoute('curved'), checked: () => currentRoute() === 'curved', keys: 'line arrow bezier' },

    rotateCW: { label: 'Rotate 90° clockwise', kbd: `${M}R`, run: () => ed.rotateBy(90), enabled: () => hasNodes(1) },
    rotateCCW: { label: 'Rotate 90° counter-clockwise', kbd: FD.isMac ? '⇧⌘R' : 'Ctrl+Shift+R', run: () => ed.rotateBy(-90), enabled: () => hasNodes(1) },
    rotateReset: { label: 'Reset rotation', run: () => ed.rotateBy(0, true), enabled: () => ed.selectedNodes().some((n) => FD.rotation(n)) },
    front: { label: 'Bring to front', kbd: `${M}]`, run: () => ed.bringToFront(), enabled: hasSel },
    back: { label: 'Send to back', kbd: `${M}[`, run: () => ed.sendToBack(), enabled: hasSel },
    alignLeft: { label: 'Align left', run: () => ed.align('left'), enabled: () => hasNodes(2) },
    alignCenter: { label: 'Align centre', run: () => ed.align('center'), enabled: () => hasNodes(2), keys: 'center' },
    alignRight: { label: 'Align right', run: () => ed.align('right'), enabled: () => hasNodes(2) },
    alignTop: { label: 'Align top', run: () => ed.align('top'), enabled: () => hasNodes(2) },
    alignMiddle: { label: 'Align middle', run: () => ed.align('middle'), enabled: () => hasNodes(2) },
    alignBottom: { label: 'Align bottom', run: () => ed.align('bottom'), enabled: () => hasNodes(2) },
    distH: { label: 'Distribute horizontally', run: () => ed.distribute('h'), enabled: () => hasNodes(3), keys: 'space evenly' },
    distV: { label: 'Distribute vertically', run: () => ed.distribute('v'), enabled: () => hasNodes(3), keys: 'space evenly' },
    autoLayout: { label: 'Auto-layout diagram', run: autoLayout, enabled: () => store.doc.nodes.length > 1, keys: 'arrange tidy layout organize organise' },
    reverse: { label: 'Reverse connector direction', run: reverseEdges, enabled: () => ed.selectedEdges().length > 0 },

    shortcuts: { label: 'Keyboard shortcuts', kbd: '?', run: showShortcuts, keys: 'help keys' },
    about: { label: 'About flowchart.dev', run: showAbout, keys: 'help privacy' },
    startBlank: { label: 'Start blank', run: startBlank, palette: false },
  });
  for (const t of FD.templates) {
    C['tpl:' + t.id] = { label: `New from template: ${t.name}`, run: () => useTemplate(t.id), keys: 'template example starter ' + t.hint, group: 'Templates' };
  }

  app.run = (name) => {
    const c = C[name];
    if (!c || (c.enabled && !c.enabled())) return;
    app.closePopups();
    c.run();
    updateChrome();
  };

  /* ================= popups (context menu, connector menu) ================= */
  const popup = $('#popup');
  function renderPopup(items, x, y, anchorBottom) {
    popup.innerHTML = items.map((id) => {
      if (id === '-') return '<div class="sep" role="separator"></div>';
      const c = C[id];
      const dis = c.enabled && !c.enabled();
      const chk = c.checked ? (c.checked() ? FD.icon('check', 14) : '') : '';
      return `<button role="menuitem" data-run="${id}"${dis ? ' disabled' : ''}><span class="chk">${chk}</span><span class="lbl">${c.label}</span>${c.kbd ? `<kbd>${c.kbd}</kbd>` : ''}</button>`;
    }).join('');
    popup.hidden = false;
    const r = popup.getBoundingClientRect();
    popup.style.left = Math.max(6, Math.min(x, window.innerWidth - r.width - 6)) + 'px';
    const top = anchorBottom ? y - r.height : y;
    popup.style.top = Math.max(6, Math.min(top, window.innerHeight - r.height - 6)) + 'px';
    const first = popup.querySelector('button:not([disabled])');
    if (first && anchorBottom) first.focus();
  }
  app.closePopups = () => { popup.hidden = true; };
  app.showContextMenu = (x, y) => {
    let items;
    const edges = ed.selectedEdges().length, nodes = ed.selectedNodes().length;
    if (!ed.sel.size) items = ['paste', 'selectAll', '-', 'fit', 'autoLayout', '-', 'grid', 'snap', 'canvasSettings'];
    else {
      items = ['editText', 'inspector', '-', 'cut', 'copy', 'paste', 'duplicate', 'delete', '-', 'front', 'back'];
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
  popup.addEventListener('keydown', (e) => {
    const items = [...popup.querySelectorAll('button:not([disabled])')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
    if (e.key === 'Escape') { app.closePopups(); }
  });
  document.addEventListener('pointerdown', (e) => { if (!popup.hidden && !popup.contains(e.target) && !e.target.closest('[data-cmd="connectorMenu"]')) app.closePopups(); });
  window.addEventListener('blur', app.closePopups);

  /* ================= command palette (⌘K) ================= */
  let pal = null;
  function paletteEntries() {
    const out = [];
    for (const [id, c] of Object.entries(C)) {
      if (c.palette === false) continue;
      out.push({ id, label: c.label, keys: (c.keys || '') + ' ' + id, kbd: c.kbd, group: c.group || 'Commands', icon: c.group === 'Templates' ? FD.icon('template', 16) : null, run: () => app.run(id), enabled: c.enabled, checked: c.checked });
    }
    for (const s of Object.values(FD.SHAPES)) {
      if (s.hidden) continue;
      const cat = FD.CATEGORIES.find((c) => c.id === s.cat);
      out.push({ id: 'shape:' + s.id, label: `Add ${s.label}`, keys: `shape insert ${s.id} ${cat ? cat.label : ''}`, group: 'Shapes', shape: s.id, run: () => { ed.addShape(s.id); updateChrome(); } });
    }
    return out;
  }
  const SUGGESTED = ['import', 'pasteCode', 'export', 'share', 'tpl:api', 'toggleCode', 'autoLayout', 'canvasSettings', 'shortcuts'];

  function score(entry, terms) {
    const label = entry.label.toLowerCase();
    const hay = label + ' ' + entry.keys.toLowerCase();
    let s = 0;
    for (const t of terms) {
      const i = hay.indexOf(t);
      if (i === -1) return -1;
      s += label.startsWith(t) ? 30 : new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(label) ? 20 : i < label.length ? 10 : 2;
    }
    if (entry.group === 'Shapes') s -= 6;
    if (entry.enabled && !entry.enabled()) s -= 25;
    return s;
  }

  function openPalette(initial = '') {
    if (pal) { pal.input.focus(); return; }
    app.closePopups();
    const back = document.createElement('div');
    back.className = 'palette-backdrop';
    back.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="palette-input">${FD.icon('search', 18)}<input type="text" placeholder="Search commands, shapes, templates…" aria-label="Search commands" role="combobox" aria-expanded="true" aria-controls="paletteList" aria-autocomplete="list" spellcheck="false" autocomplete="off"><kbd>esc</kbd></div>
      <div class="palette-list" id="paletteList" role="listbox"></div>
      <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> run</span><span><kbd>esc</kbd> close</span></div></div>`;
    document.body.appendChild(back);
    const input = back.querySelector('input');
    const list = back.querySelector('.palette-list');
    const all = paletteEntries();
    let shown = [], active = 0;
    const prevFocus = document.activeElement;

    const close = () => { back.remove(); pal = null; if (prevFocus && prevFocus.focus && prevFocus !== document.body) prevFocus.focus(); else $('#canvas').focus(); };
    const render = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        const byId = new Map(all.map((e) => [e.id, e]));
        const sugg = SUGGESTED.map((id) => byId.get(id)).filter(Boolean).map((e) => Object.assign({}, e, { group: 'Suggested' }));
        shown = [...sugg, ...all.filter((e) => e.group === 'Templates'), ...all.filter((e) => e.group === 'Commands' && !SUGGESTED.includes(e.id))];
      } else {
        const terms = q.split(/\s+/);
        shown = all.map((e) => [e, score(e, terms)]).filter(([, s]) => s >= 0).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([e]) => e);
      }
      active = Math.min(active, Math.max(0, shown.length - 1));
      if (!shown.length) { list.innerHTML = `<div class="palette-empty">No matches for “${FD.esc(input.value)}”. Try “export”, “mermaid” or a shape name.</div>`; return; }
      let html = '', group = null;
      shown.forEach((e, i) => {
        if (!q && e.group !== group) { group = e.group; html += `<div class="palette-group">${group}</div>`; }
        const dis = e.enabled && !e.enabled();
        const icon = e.shape ? FD.palette.preview(e.shape, 18).replace('<svg ', '<svg class="shape-thumb" ') : e.icon || (e.checked ? (e.checked() ? FD.icon('check', 15) : '') : FD.icon('chevron', 14));
        html += `<button class="palette-item" role="option" id="pi-${i}" data-i="${i}" aria-selected="${i === active}"${dis ? ' aria-disabled="true"' : ''}>
          <span class="pi-icon">${icon}</span><span class="pi-label">${FD.esc(e.label)}</span>${e.group === 'Shapes' && q ? '<span class="pi-hint">Shape</span>' : ''}${e.kbd ? `<kbd>${e.kbd}</kbd>` : ''}</button>`;
      });
      list.innerHTML = html;
      input.setAttribute('aria-activedescendant', 'pi-' + active);
      const el = list.querySelector(`[data-i="${active}"]`);
      if (el) el.scrollIntoView({ block: 'nearest' });
    };
    const setActive = (i) => {
      const prev = list.querySelector('[aria-selected="true"]');
      if (prev) prev.setAttribute('aria-selected', 'false');
      active = i;
      const el = list.querySelector(`[data-i="${i}"]`);
      if (el) { el.setAttribute('aria-selected', 'true'); el.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', 'pi-' + i); }
    };
    const runActive = (i = active) => {
      const e = shown[i];
      if (!e || (e.enabled && !e.enabled())) return;
      close();
      e.run();
    };
    input.addEventListener('input', () => { active = 0; render(); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(shown.length - 1, active + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, active - 1)); }
      else if (e.key === 'Enter') { e.preventDefault(); runActive(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); close(); }
    });
    list.addEventListener('pointermove', (e) => { const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== active) setActive(+b.dataset.i); });
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) runActive(+b.dataset.i); });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    pal = { input, close };
    input.value = initial;
    render();
    input.focus();
  }

  /* ================= floating chrome ================= */
  const DOCK = [
    ['process', 'Process'], ['decision', 'Decision'], ['terminator', 'Start / End'], ['data', 'Data (I/O)'],
    ['database', 'Database'], ['container', 'Container'], ['text', 'Text'],
  ];

  function buildChrome() {
    $('#dock').innerHTML = DOCK.map(([type, label]) =>
      `<button class="dock-item" data-type="${type}" data-tip="${label}" aria-label="Add ${label} — click, or drag onto the canvas">${FD.palette.preview(type, type === 'text' ? 22 : 26).replace('<svg ', '<svg class="shape-thumb" ')}</button>`).join('') +
      `<span class="dock-sep" aria-hidden="true"></span>
       <button class="dock-item" data-cmd="connectorMenu" id="dockRoute" data-tip="Connector style" aria-label="Connector style" aria-haspopup="menu">${FD.icon('orthogonal', 20)}</button>
       <button class="dock-item more" data-cmd="shapes" id="dockMore" data-tip="All shapes" data-kbd="/" aria-label="All shapes (/)" aria-haspopup="dialog">${FD.icon('plus', 20)}</button>`;
    FD.palette.bindDrag($('#dock'));
    $('#dock').addEventListener('keydown', (e) => {
      const b = e.target.closest('[data-type]');
      if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ed.addShape(b.dataset.type); }
    });

    $('#actionsPill').innerHTML = `
      <div class="seg-toggle" role="group" aria-label="View">
        <button data-cmd="viewCanvas" aria-pressed="true" data-tip="Canvas only">Canvas</button>
        <button data-cmd="toggleCode" aria-pressed="false" data-tip="Code ⇄ Canvas" data-kbd="${M}J"><span class="mono">&lt;/&gt;</span> Code</button>
      </div>
      <span class="sep hide-sm" aria-hidden="true"></span>
      <button class="icon-btn" data-cmd="cycleTheme" id="themeBtn" data-tip="Theme" aria-label="Theme"></button>
      <button class="icon-btn" data-cmd="share" data-tip="Copy share link" aria-label="Copy share link">${FD.icon('share', 17)}</button>
      <button class="btn primary sm" data-cmd="export" data-tip="Export PNG / SVG / embed" data-kbd="${M}E">${FD.icon('download', 15)}<span class="hide-sm">Export</span></button>`;

    $('#zoomPill').innerHTML = `
      <button class="icon-btn" data-cmd="undo" data-tip="Undo" data-kbd="${M}Z" aria-label="Undo">${FD.icon('undo', 16)}</button>
      <button class="icon-btn" data-cmd="redo" data-tip="Redo" data-kbd="${FD.isMac ? '⇧⌘Z' : 'Ctrl+Y'}" aria-label="Redo">${FD.icon('redo', 16)}</button>
      <span class="zoom-part"><span class="sep" aria-hidden="true"></span>
      <button class="icon-btn" data-cmd="zoomOut" data-tip="Zoom out" aria-label="Zoom out">${FD.icon('zoomOut', 16)}</button>
      <button class="zoom-label" data-cmd="zoomReset" id="zoomLabel" data-tip="Zoom to 100%" aria-label="Zoom level, click to reset">100%</button>
      <button class="icon-btn" data-cmd="zoomIn" data-tip="Zoom in" aria-label="Zoom in">${FD.icon('zoomIn', 16)}</button>
      <button class="icon-btn" data-cmd="fit" data-tip="Zoom to fit" data-kbd="⇧1" aria-label="Zoom to fit">${FD.icon('fit', 16)}</button></span>`;

    for (const k of FD.$$('[data-kbd="mod"]')) k.textContent = FD.isMac ? '⌘' : 'Ctrl';
  }

  // extra commands used only by chrome buttons
  C.viewCanvas = { label: 'Canvas only', run: () => FD.code.toggle(false), palette: false };
  C.cycleTheme = { label: 'Cycle theme', run: () => { FD.theme.cycle(); FD.toast(`Theme: ${FD.theme.pref === 'system' ? 'match system' : FD.theme.pref}`); }, palette: false };
  C.connectorMenu = { label: 'Connector style', palette: false, run: () => {
    const b = $('#dockRoute').getBoundingClientRect();
    renderPopup(['route:straight', 'route:orthogonal', 'route:curved'], b.left, b.top - 8, true);
  } };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (!b || b.disabled) return;
    if (b.dataset.cmd === 'connectorMenu' && !popup.hidden) { app.closePopups(); return; }
    app.run(b.dataset.cmd);
  });

  // tooltips for floating chrome
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  document.body.appendChild(tip);
  let tipTimer = 0;
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-tip]');
    clearTimeout(tipTimer);
    if (!t || e.pointerType === 'touch') { tip.hidden = true; return; }
    tipTimer = setTimeout(() => {
      tip.innerHTML = `${FD.esc(t.dataset.tip)}${t.dataset.kbd ? `<kbd>${FD.esc(t.dataset.kbd)}</kbd>` : ''}`;
      tip.hidden = false;
      const r = t.getBoundingClientRect();
      const below = r.top < 60;
      tip.style.left = FD.clamp(r.left + r.width / 2, 60, window.innerWidth - 60) + 'px';
      tip.style.top = (below ? r.bottom + 8 + tip.offsetHeight : r.top - 8) + 'px';
    }, 350);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(tipTimer); tip.hidden = true; });

  const currentRoute = () => { const edges = ed.selectedEdges(); return edges.length ? edges[0].style.route : store.edgeDefaults.route; };
  function setRoute(route) {
    const edges = ed.selectedEdges();
    if (edges.length) ed.applyStyle({ route }, { nodes: false });
    else {
      store.edgeDefaults.route = route;
      try { localStorage.setItem('flowchartdev.edgeDefaults', JSON.stringify(store.edgeDefaults)); } catch (e) { /* ignore */ }
      FD.toast(`New connectors: ${routeName[route]}`);
    }
    FD.format.refresh();
  }

  /* ================= panels: shapes popover + inspector ================= */
  const appEl = $('#app');
  const stage = $('#canvasWrap');
  const sidebar = $('#sidebar');
  const inspector = $('#formatPanel');
  let inspectorState = { open: false, canvas: false };

  app.togglePanel = (p, force) => {
    if (p === 'format') return app.toggleInspector(force);
    const open = force !== undefined ? force : sidebar.hidden;
    sidebar.hidden = !open;
    $('#dockMore').classList.toggle('on', open);
    $('#dockMore').setAttribute('aria-expanded', String(open));
    if (open) { app.closePopups(); requestAnimationFrame(() => FD.palette.focusSearch()); }
  };
  document.addEventListener('pointerdown', (e) => {
    if (!sidebar.hidden && !sidebar.contains(e.target) && !e.target.closest('#dockMore')) app.togglePanel('sidebar', false);
  });

  app.inspectorOpen = () => inspectorState.open && !inspector.hidden;
  app.toggleInspector = (force) => {
    inspectorState.open = force !== undefined ? !!force : !inspectorState.open;
    if (!inspectorState.open) inspectorState.canvas = false;
    syncInspector();
    FD.format.refresh();
  };
  function syncInspector() {
    if (ed.sel.size) inspectorState.canvas = false;
    const visible = inspectorState.open && (ed.sel.size > 0 || inspectorState.canvas);
    if (inspectorState.open && !visible) inspectorState.open = false;
    inspector.hidden = !visible;
  }
  function openCanvasSettings() {
    ed.clearSelection();
    inspectorState = { open: true, canvas: true };
    syncInspector();
    FD.format.refresh();
  }

  /* ================= state → chrome ================= */
  function updateChrome() {
    for (const b of FD.$$('.chrome [data-cmd]')) {
      const c = C[b.dataset.cmd];
      if (!c) continue;
      if (c.enabled) b.disabled = !c.enabled();
    }
    const codeOn = FD.code && FD.code.isOpen();
    const seg = FD.$$('#actionsPill .seg-toggle button');
    if (seg.length) {
      seg[0].classList.toggle('on', !codeOn); seg[0].setAttribute('aria-pressed', String(!codeOn));
      seg[1].classList.toggle('on', !!codeOn); seg[1].setAttribute('aria-pressed', String(!!codeOn));
    }
    const tb = $('#themeBtn');
    if (tb) {
      const pref = FD.theme.pref;
      tb.innerHTML = FD.icon(pref === 'system' ? 'monitor' : pref === 'dark' ? 'moon' : 'sun', 17);
      tb.dataset.tip = `Theme: ${pref === 'system' ? 'match system' : pref} (click to change)`;
      tb.setAttribute('aria-label', tb.dataset.tip);
    }
    const route = $('#dockRoute');
    if (route) { const r = currentRoute(); route.innerHTML = FD.icon(r, 20); route.dataset.tip = `Connectors: ${routeName[r]}`; }
    const zl = $('#zoomLabel');
    if (zl) zl.textContent = Math.round(ed.view.zoom * 100) + '%';
    syncInspector();
  }
  app.updateChrome = updateChrome;
  const updateChromeSoon = FD.debounce(updateChrome, 30);

  /* ================= settings / files ================= */
  function toggleSetting(key) {
    store.doc.settings[key] = !store.doc.settings[key];
    store.save();
    ed.invalidate(true);
    FD.format.refresh();
  }

  function newDiagram() {
    if (notEmpty() && !confirm('Start a new blank diagram? The current one will be replaced (export or save it first if you need it).')) return;
    store.newDoc();
    ed.setSelection([]);
    ed.view = { x: 0, y: 0, zoom: 1 };
    ed.fit();
    stage.classList.remove('blank');
    syncTitle();
  }

  function startBlank() {
    stage.classList.add('blank');
    $('#canvas').focus();
    FD.toast('Drag a shape from the dock, or double-click to add text');
  }

  function useTemplate(id) {
    const t = FD.templates.get(id);
    if (!t) return;
    const hadContent = notEmpty();
    const doc = t.build();
    doc.settings = Object.assign({}, store.doc.settings, { background: store.doc.settings.background });
    store.replaceDoc(doc);
    ed.setSelection([]);
    ed.fit();
    syncTitle();
    FD.toast(hadContent ? `${t.name} — undo with ${M}Z to go back` : `${t.name} — drag shapes to polish, or open the code with ${M}J`);
  }

  function saveJSON() {
    FD.download(`${FD.safeFilename(store.doc.title)}.json`, store.exportJSON(), 'application/json');
    FD.toast('Saved as JSON');
  }

  function copyMermaid() {
    FD.copyText(FD.code.mermaid()).then((ok) => FD.toast(ok ? 'Mermaid copied to clipboard' : 'Copy failed', { error: !ok }));
  }

  function autoLayout() {
    const all = store.doc.nodes;
    const plain = all.filter((n) => !FD.shapeDef(n.type).container);
    const byId = new Map(all.map((n) => [n.id, n]));
    const linked = store.doc.edges.filter((e) => byId.has(e.source.node) && byId.has(e.target.node));
    const edges = linked.map((e) => ({ s: byId.get(e.source.node), t: byId.get(e.target.node) }));
    const before = FD.diagramBounds({ nodes: all, edges: [] });
    let dx = 0, dy = 0;
    for (const e of edges) { dx += Math.abs(e.t.x - e.s.x); dy += Math.abs(e.t.y - e.s.y); }
    const dir = dx > dy * 1.3 ? 'LR' : 'TB';
    // contents are laid out inside their container, and containers move with their contents
    FD.layoutNested(all, edges, dir);
    const after = FD.diagramBounds({ nodes: all, edges: [] });
    if (before && after) for (const n of all) { n.x = Math.round(n.x + before.x - after.x); n.y = Math.round(n.y + before.y - after.y); }
    for (const e of linked) { e.source.port = null; e.target.port = null; }
    FD.assignPorts(linked.map((e) => ({ edge: e, s: byId.get(e.source.node), t: byId.get(e.target.node) })), dir);
    store.commit();
    ed.fit();
    FD.toast(`Laid out ${plain.length} shapes — undo with ${M}Z`);
  }

  async function shareLink() {
    let url;
    try { url = await FD.share.link(store.doc); } catch (err) { FD.toast(err.message || 'Couldn\'t create a link', { error: true }); return; }
    const kb = Math.round(url.length / 1024);
    const hasPictures = store.doc.nodes.some((n) => n.type === 'image');
    const ok = await FD.copyText(url);
    const m = FD.ui.modal('Share link', `<div class="share-box">
      <p class="share-meta" style="margin:0">Anyone with this link can open an editable copy of this diagram. It's stored entirely in the link — nothing is uploaded.</p>
      <textarea readonly aria-label="Share link">${FD.esc(url)}</textarea>
      <p class="share-meta" style="margin:0">${kb ? `${kb} KB` : `${url.length} characters`}${url.length > 8000 ? ` · long links may be cut off by some chat apps${hasPictures ? ' (pictures make links much longer)' : ''}` : ''}</p>
      <div class="import-actions"><button class="btn primary" data-copy>${FD.icon('copy', 15)} ${ok ? 'Copied — copy again' : 'Copy link'}</button></div></div>`);
    const ta = m.el.querySelector('textarea');
    ta.addEventListener('focus', () => ta.select());
    m.el.querySelector('[data-copy]').addEventListener('click', async (e) => {
      const done = await FD.copyText(url);
      e.currentTarget.innerHTML = `${FD.icon(done ? 'check' : 'alert', 15)} ${done ? 'Copied' : 'Copy failed — select the text'}`;
    });
    if (ok) FD.toast('Share link copied');
  }

  // File → Open and drag-and-drop both go through the importer's validation
  $('#fileInput').setAttribute('accept', FD.importer.ACCEPT);
  $('#fileInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) FD.importer.openFile(f);
  });
  stage.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); stage.classList.add('file-over'); } });
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) stage.classList.remove('file-over'); });
  stage.addEventListener('drop', (e) => {
    stage.classList.remove('file-over');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    FD.importer.open({ file: f });
  });
  // pasting Mermaid / JSON / draw.io text straight onto the canvas opens the import preview
  document.addEventListener('paste', (e) => {
    if (isTyping(e.target) || document.querySelector('.modal-backdrop, .palette-backdrop')) return;
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    e.preventDefault();
    if (text.length >= 8 && (FD.mermaid.looksLike(text) || FD.drawio.looksLike(text) || /^\s*[[{][\s\S]*"(nodes|edges|links)"/.test(text))) {
      Promise.resolve().then(() => FD.importer.parseText(text, '')).then((res) => FD.importer.open({ result: res }), (err) => FD.importer.open({ error: err }));
      return;
    }
    app.run('paste'); // shapes copied inside flowchart.dev
  });

  function reverseEdges() {
    for (const e of ed.selectedEdges()) {
      [e.source, e.target] = [e.target, e.source];
      [e.style.startArrow, e.style.endArrow] = [e.style.endArrow, e.style.startArrow];
    }
    store.commit();
  }

  /* ================= title & save state ================= */
  const titleEl = $('#docTitle');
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

  const saveDot = $('#saveState');
  let warnedStorage = false;
  store.onSave((state, detail) => {
    saveDot.classList.toggle('busy', state === 'saving');
    saveDot.classList.toggle('error', state === 'error');
    const label = state === 'error' ? detail : state === 'saving' ? 'Saving…' : 'Saved in this browser';
    saveDot.title = label;
    saveDot.setAttribute('aria-label', label);
    if (state === 'error' && !warnedStorage) { warnedStorage = true; FD.toast(detail, { error: true, ms: 6000 }); }
    if (state === 'saved') warnedStorage = false;
  });

  /* ================= dialogs ================= */
  function showShortcuts() {
    const rows = [
      ['Command palette', `${M}K`], ['Code ⇄ canvas', `${M}J`], ['All shapes', '/'],
      ['Select / move', 'Click, drag'], ['Add to selection', '⇧ Click'], ['Box select', 'Drag on empty canvas'],
      ['Pan', 'Scroll · Space + drag · middle mouse'], ['Zoom', `${M}scroll · pinch · ${M}+ / ${M}−`], ['Zoom to fit', '⇧1'],
      ['Edit text', 'Double-click · Enter · F2 · just type'], ['New line in text', '⇧Enter'], ['Finish editing', 'Enter · Esc to cancel'],
      ['Connect shapes', 'Drag from a dot or arrow'], ['Add connected shape', 'Click an arrow'],
      ['Undo / redo', `${M}Z / ${FD.isMac ? '⇧⌘Z' : 'Ctrl+Y'}`], ['Copy / cut / paste', `${M}C / ${M}X / ${M}V`], ['Duplicate', `${M}D`],
      ['Delete', 'Delete · Backspace'], ['Nudge', 'Arrow keys (⇧ = 10px)'], ['Keep proportions', '⇧ while resizing'],
      ['Disable snapping', 'Alt while dragging'], ['Front / back', `${M}] / ${M}[`], ['Rotate 90°', `${M}R (⇧ counter-clockwise)`],
      ['Import', `${M}I`], ['Paste Mermaid / JSON', `${M}V on the canvas`], ['Select all', `${M}A`],
      ['Save file', `${M}S`], ['Open file', `${M}O`], ['Export', `${M}E`],
    ];
    FD.ui.modal('Keyboard shortcuts', `<table class="shortcuts">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`);
  }

  function showAbout() {
    FD.ui.modal('About flowchart.dev', `<div class="about">
      <p><b>flowchart.dev</b> turns Mermaid, graph JSON and draw.io files into diagrams you can polish by hand — then exports PNG, SVG or embed code.</p>
      <p>Everything runs in your browser. Nothing is uploaded: diagrams are saved locally, and share links carry the diagram inside the link itself.</p>
      <p>PNG and SVG exports contain the editable diagram, so you can import them again later.</p>
      <p class="muted">Made by BKDevLabs · <a href="https://github.com/bkdevlabs/flowchart.dev" target="_blank" rel="noopener noreferrer">Source on GitHub</a></p></div>`);
  }

  /* ================= keyboard ================= */
  const isTyping = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  // Buttons, links and menu items handle Space / Enter / letters themselves (keyboard users)
  const CONTROL = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="switch"], [role="checkbox"]';
  const isControl = (t) => !!(t && t.closest && t.closest(CONTROL));

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const lower = k.toLowerCase();
    if (mod && lower === 'k' && !document.querySelector('.modal-backdrop')) { e.preventDefault(); openPalette(); return; }
    if (document.querySelector('.modal-backdrop, .palette-backdrop')) return;
    if (mod && lower === 'j') { e.preventDefault(); app.run('toggleCode'); return; }
    if (isTyping(e.target) || e.defaultPrevented) return;
    if (isControl(e.target) && !mod && k !== 'Escape' && k !== 'Delete' && k !== 'Backspace') return;

    if (k === ' ' && !mod) { if (!ed.spaceDown) { ed.spaceDown = true; stage.classList.add('space-pan'); } e.preventDefault(); return; }
    if (k === 'Escape') {
      if (!popup.hidden) { app.closePopups(); return; }
      if (!sidebar.hidden) { app.togglePanel('sidebar', false); return; }
      if (app.inspectorOpen()) { app.toggleInspector(false); return; }
      ed.clearSelection();
      return;
    }

    if (mod) {
      if (lower === 'r' && hasNodes(1)) { e.preventDefault(); app.run(e.shiftKey ? 'rotateCCW' : 'rotateCW'); return; }
      const map = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', i: 'import', c: 'copy', x: 'cut', v: 'paste', d: 'duplicate', a: 'selectAll', s: 'save', o: 'open', e: 'export', 0: 'zoomReset', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', ']': 'front', '[': 'back' };
      const cmd = map[lower];
      // let the real paste event through: it may carry Mermaid / JSON text from another app
      if (cmd === 'paste') return;
      if (cmd) { e.preventDefault(); app.run(cmd); }
      return;
    }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); app.run('delete'); return; }
    if (k === 'F2' || (k === 'Enter' && ed.sel.size === 1)) { e.preventDefault(); app.run('editText'); return; }
    if (k === '!' || (e.shiftKey && e.code === 'Digit1')) { e.preventDefault(); ed.fit(); return; }
    if (k === '?') { e.preventDefault(); showShortcuts(); return; }
    if (k === '/' && !ed.sel.size) { e.preventDefault(); app.togglePanel('sidebar', true); return; }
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
    if (e.key === ' ') { ed.spaceDown = false; stage.classList.remove('space-pan'); }
  });
  window.addEventListener('blur', () => { ed.spaceDown = false; stage.classList.remove('space-pan'); });

  /* ================= boot ================= */
  const ROUTES = ['straight', 'orthogonal', 'curved'];
  try {
    const d = FD.parseJSON(localStorage.getItem('flowchartdev.edgeDefaults') || 'null');
    if (d && ROUTES.includes(d.route)) store.edgeDefaults.route = d.route;
    if (d && FD.ARROWS.some((a) => a.id === d.endArrow)) store.edgeDefaults.endArrow = d.endArrow;
  } catch (e) { /* ignore */ }

  async function downloadBackup() {
    const text = await store.backup();
    if (!text) { FD.toast('There is no autosave backup in this browser.'); return; }
    FD.download('flowchart-autosave-backup.json', text, 'application/json');
  }

  async function openSharedLink() {
    const data = FD.share.fromLocation();
    if (!data) return;
    FD.share.clearLocation();
    let res;
    try { res = await FD.share.decode(data); } catch (err) { FD.importer.open({ error: err }); return; }
    if (!notEmpty()) {
      store.replaceDoc(res.doc);
      ed.fit();
      syncTitle();
      FD.toast(`Opened shared diagram “${res.doc.title}”`);
    } else FD.importer.open({ result: res });
  }

  async function boot() {
    store.newDoc({ persist: false });
    buildChrome();
    ed.init();
    FD.palette.init();
    FD.format.init();
    FD.code.init();
    syncTitle();
    ed.onUI((what) => {
      if (what === 'selection' || what === 'doc' || what === 'zoom') updateChromeSoon();
      if (what === 'selection' && !ed.sel.size && inspectorState.open && !inspectorState.canvas) { inspectorState.open = false; syncInspector(); }
    });
    FD.theme.on(() => updateChrome());
    store.on(() => updateChromeSoon());
    let restored;
    try { restored = await store.restore(); } catch (e) { restored = 'failed'; store.newDoc({ persist: false }); }
    if (restored === 'failed') {
      FD.toast('Your autosaved diagram couldn\'t be opened. A copy was kept: ⌘K → “Download autosave backup”.', { error: true, ms: 9000 });
    }
    syncTitle();
    await openSharedLink();
    window.addEventListener('hashchange', () => { if (FD.share.fromLocation()) openSharedLink(); });
    store.onRemote((what) => {
      if (what === 'synced') { ed.setSelection([]); syncTitle(); FD.toast('Updated with changes made in another tab — undo to go back'); }
      if (what === 'conflict') FD.toast('Another tab saved different changes. Its version was kept: ⌘K → “Download autosave backup”.', { ms: 8000 });
    });
    requestAnimationFrame(() => { ed.fit(); updateChrome(); document.documentElement.classList.add('ready'); });
  }
  boot();
})();
