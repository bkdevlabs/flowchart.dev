/* flowchart.dev — formatting UI:
 *   • the contextual toolbar that floats above the selection (fill, line, dash, text, label, duplicate, delete)
 *   • the advanced inspector behind "⋯" (presets, opacity, shadow, exact geometry, rotation, connector ends…)
 */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const fmt = (FD.format = {});

  const PRESETS = [
    { fill: '#ffffff', stroke: '#334155', fontColor: '#1e293b' },
    { fill: '#e0e7ff', stroke: '#4f46e5', fontColor: '#312e81' },
    { fill: '#dcfce7', stroke: '#16a34a', fontColor: '#14532d' },
    { fill: '#fef9c3', stroke: '#ca8a04', fontColor: '#713f12' },
    { fill: '#ffedd5', stroke: '#ea580c', fontColor: '#7c2d12' },
    { fill: '#fee2e2', stroke: '#dc2626', fontColor: '#7f1d1d' },
    { fill: '#e0f2fe', stroke: '#0284c7', fontColor: '#0c4a6e' },
    { fill: '#1e293b', stroke: '#0f172a', fontColor: '#ffffff' },
  ];
  const FILLS = ['#ffffff', '#f1f5f9', '#e0e7ff', '#dbeafe', '#e0f2fe', '#dcfce7', '#fef9c3', '#ffedd5', '#fee2e2', '#f3e8ff', '#cbd5e1', '#1e293b'];
  const STROKES = ['#334155', '#94a3b8', '#4f46e5', '#2563eb', '#0284c7', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#9333ea', '#0f172a', '#ffffff'];
  const TEXTS = ['#1e293b', '#64748b', '#4f46e5', '#2563eb', '#16a34a', '#ca8a04', '#dc2626', '#9333ea', '#ffffff'];
  const BACKGROUNDS = ['#ffffff', '#f8fafc', '#fffbeb', '#f0f9ff', '#0f172a'];
  const ROUTES = [['straight', 'Straight', 'straight'], ['orthogonal', 'Elbow', 'orthogonal'], ['curved', 'Curved', 'curved']];
  const DASH_CYCLE = FD.dict({ solid: 'dashed', dashed: 'dotted', dotted: 'solid' });

  let root, ctx, lastKey = null, openPop = null;

  fmt.init = () => {
    root = FD.$('#formatPanel');
    ctx = FD.$('#ctxbar');
    for (const el of [root, ctx]) {
      el.addEventListener('click', onClick);
      el.addEventListener('input', (e) => onInput(e, false));
      el.addEventListener('change', (e) => onInput(e, true));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
        if (e.key === 'Escape') { closePop(); if (e.target.matches('input')) e.target.blur(); }
        if (e.target.matches('input,select')) e.stopPropagation();
      });
    }
    // keep the toolbar from stealing canvas focus / starting a marquee
    ctx.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.addEventListener('pointerdown', (e) => { if (openPop && !ctx.contains(e.target)) closePop(); });
    ed.onUI(refresh);
    refresh('init');
  };

  function refresh(what) {
    if (what === 'frame' || what === 'zoom') { positionCtx(); return; }
    const key = [...ed.sel].sort().join(',');
    if (what === 'move') { syncGeometry(); positionCtx(); return; }
    if (what === 'selection' && key !== lastKey) openPop = null;
    const focusInside = (root.contains(document.activeElement) || ctx.contains(document.activeElement)) && document.activeElement.matches('input[type=number],input[type=text]');
    if (key === lastKey && focusInside) return;
    lastKey = key;
    build();
  }
  fmt.refresh = () => { lastKey = null; build(); };

  /* ---------- builders ---------- */
  const swatches = (prop, colors, current, scope, allowNone) =>
    `<div class="swatches">${allowNone ? `<button class="sw sw-none${current === 'none' ? ' on' : ''}" data-prop="${prop}" data-value="none" data-scope="${scope}" title="None" aria-label="None"></button>` : ''}` +
    colors.map((c) => `<button class="sw${current && current.toLowerCase() === c ? ' on' : ''}" style="--c:${c}" data-prop="${prop}" data-value="${c}" data-scope="${scope}" title="${c}" aria-label="${c}"></button>`).join('') +
    `<label class="sw sw-custom" title="Custom colour"><input type="color" data-prop="${prop}" data-scope="${scope}" value="${current && /^#[0-9a-f]{6}$/i.test(current) ? current : '#000000'}" aria-label="Custom colour"></label></div>`;

  const seg = (prop, options, current, scope) =>
    `<div class="seg" role="group">${options.map(([v, label, icon]) =>
      `<button class="${String(current) === String(v) ? 'on' : ''}" data-prop="${prop}" data-value="${v}" data-scope="${scope}" title="${label}" aria-label="${label}" aria-pressed="${String(current) === String(v)}">${icon ? FD.icon(icon, 16) : label}</button>`).join('')}</div>`;

  const select = (prop, options, current, scope) =>
    `<select data-prop="${prop}" data-scope="${scope}" aria-label="${prop}">${options.map(([v, label]) => `<option value="${v}"${String(current) === String(v) ? ' selected' : ''}>${label}</option>`).join('')}</select>`;

  const toggle = (prop, label, on, scope, icon) =>
    `<button class="tog${on ? ' on' : ''}" data-prop="${prop}" data-toggle="1" data-scope="${scope}" title="${label}" aria-label="${label}" aria-pressed="${!!on}">${icon || label}</button>`;

  const row = (label, control) => `<div class="row"><span class="row-label">${label}</span><div class="row-ctl">${control}</div></div>`;
  const section = (title, body) => `<section class="fmt-section"><h4>${title}</h4>${body}</section>`;
  const btn = (action, label, icon, title) => `<button class="btn-ghost" data-action="${action}" title="${title || label}" aria-label="${title || label}">${icon ? FD.icon(icon, 16) : ''}${label ? `<span>${label}</span>` : ''}</button>`;
  const ibtn = (action, icon, title, on) => `<button class="icon-btn${on ? ' on' : ''}" data-action="${action}" title="${title}" aria-label="${title}">${FD.icon(icon, 17)}</button>`;

  const WIDTHS = [[0.75, '0.75 px'], [1, '1 px'], [1.5, '1.5 px'], [2, '2 px'], [3, '3 px'], [4, '4 px'], [6, '6 px']];
  const DASHES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']];

  function textSection(st, scope) {
    return section('Text',
      row('Size', `<input type="number" min="6" max="96" step="1" data-prop="fontSize" data-scope="${scope}" value="${st.fontSize}" aria-label="Font size">` +
        toggle('bold', 'Bold', st.bold, scope, '<b>B</b>') + toggle('italic', 'Italic', st.italic, scope, '<i>I</i>') +
        (scope === 'node' ? toggle('underline', 'Underline', st.underline, scope, '<u>U</u>') : '')) +
      row('Colour', swatches('fontColor', TEXTS, st.fontColor, scope)) +
      (scope === 'node'
        ? row('Align', seg('align', [['left', 'Left', 'textLeft'], ['center', 'Centre', 'textCenter'], ['right', 'Right', 'textRight']], st.align, scope) +
            seg('valign', [['top', 'Top', 'vTop'], ['middle', 'Middle', 'vMiddle'], ['bottom', 'Bottom', 'vBottom']], st.valign, scope))
        : ''));
  }

  function build() {
    buildInspector();
    buildCtx();
  }

  /* ---------- inspector ---------- */
  function buildInspector() {
    const nodes = ed.selectedNodes();
    const edges = ed.selectedEdges();
    const close = `<button class="icon-btn close-x" data-action="close-inspector" title="Close (Esc)" aria-label="Close inspector">${FD.icon('close', 16)}</button>`;
    let html = close;

    if (!nodes.length && !edges.length) {
      const s = store.doc.settings;
      html += `<div class="fmt-title">Canvas</div>`;
      html += section('Page',
        row('Background', `<div class="swatches">${BACKGROUNDS.map((c) => `<button class="sw${s.background === c ? ' on' : ''}" style="--c:${c}" data-setting="background" data-value="${c}" title="${c}" aria-label="Background ${c}"></button>`).join('')}<label class="sw sw-custom" title="Custom colour"><input type="color" data-setting="background" value="${/^#[0-9a-f]{6}$/i.test(s.background) ? s.background : '#ffffff'}" aria-label="Custom background"></label></div>`) +
        row('Grid', `<label class="switch"><input type="checkbox" data-setting="grid"${s.grid ? ' checked' : ''} aria-label="Grid"><span></span></label>`) +
        row('Snap', `<label class="switch"><input type="checkbox" data-setting="snap"${s.snap ? ' checked' : ''} aria-label="Snap to grid"><span></span></label>`));
      html += section('New connectors',
        row('Style', seg('route', ROUTES, store.edgeDefaults.route, 'defaults')) +
        row('End', select('endArrow', FD.ARROWS.map((a) => [a.id, a.label]), store.edgeDefaults.endArrow, 'defaults')));
      root.innerHTML = html;
      return;
    }

    if (nodes.length) {
      const nd = nodes[0], st = nd.style;
      html += `<div class="fmt-title">${nodes.length === 1 ? FD.esc(FD.shapeDef(nd.type).label) : `${nodes.length} shapes`}${edges.length ? ` + ${edges.length} line${edges.length > 1 ? 's' : ''}` : ''}</div>`;
      html += section('Style',
        `<div class="presets">${PRESETS.map((p, i) => `<button class="preset" data-preset="${i}" title="Apply style" aria-label="Style preset ${i + 1}" style="background:${p.fill};border-color:${p.stroke};color:${p.fontColor}">Aa</button>`).join('')}</div>` +
        row('Fill', swatches('fill', FILLS, st.fill, 'node', true)) +
        row('Line', swatches('stroke', STROKES, st.stroke, 'node', true)) +
        row('Width', select('strokeWidth', WIDTHS, st.strokeWidth, 'node') + select('dash', DASHES, st.dash, 'node')) +
        row('Opacity', `<input type="range" min="0.1" max="1" step="0.05" data-prop="opacity" data-scope="node" value="${st.opacity}" aria-label="Opacity">`) +
        row('Shadow', `<label class="switch"><input type="checkbox" data-prop="shadow" data-scope="node"${st.shadow ? ' checked' : ''} aria-label="Shadow"><span></span></label>`));
      html += textSection(st, 'node');
      let arrange = '';
      if (nodes.length === 1) {
        arrange += `<div class="geom">
          <label>X<input type="number" data-geom="x" value="${Math.round(nd.x)}"></label>
          <label>Y<input type="number" data-geom="y" value="${Math.round(nd.y)}"></label>
          <label>W<input type="number" min="10" data-geom="w" value="${Math.round(nd.w)}"></label>
          <label>H<input type="number" min="10" data-geom="h" value="${Math.round(nd.h)}"></label></div>`;
      } else {
        arrange += `<div class="btn-row">${btn('align-left', '', 'alignLeft', 'Align left')}${btn('align-center', '', 'alignCenter', 'Align centre')}${btn('align-right', '', 'alignRight', 'Align right')}` +
          `${btn('align-top', '', 'alignTop', 'Align top')}${btn('align-middle', '', 'alignMiddle', 'Align middle')}${btn('align-bottom', '', 'alignBottom', 'Align bottom')}</div>`;
        if (nodes.length > 2) arrange += `<div class="btn-row">${btn('dist-h', 'Distribute', 'distH', 'Distribute horizontally')}${btn('dist-v', 'Distribute', 'distV', 'Distribute vertically')}</div>`;
      }
      arrange += row('Rotate', `<input type="number" min="-360" max="360" step="1" data-geom="rotation" value="${FD.rotation(nd)}" aria-label="Rotation in degrees"><span class="unit">°</span>` +
        btn('rot-ccw', '', 'rotateCcw', 'Rotate 90° counter-clockwise') + btn('rot-cw', '', 'rotateCw', `Rotate 90° clockwise (${FD.modKey}R)`));
      arrange += `<div class="btn-row">${btn('front', 'Front', 'front', 'Bring to front')}${btn('back', 'Back', 'back', 'Send to back')}</div>`;
      html += section('Arrange', arrange);
    }

    if (edges.length) {
      const e = edges[0], st = e.style;
      if (!nodes.length) html += `<div class="fmt-title">${edges.length === 1 ? 'Connector' : `${edges.length} connectors`}</div>`;
      html += section(nodes.length ? 'Connectors' : 'Line',
        row('Colour', swatches('stroke', STROKES, st.stroke, 'edge')) +
        row('Width', select('strokeWidth', WIDTHS, st.strokeWidth, 'edge') + select('dash', DASHES, st.dash, 'edge')) +
        row('Route', seg('route', ROUTES, st.route, 'edge')) +
        (st.route === 'orthogonal' ? row('Rounded', `<label class="switch"><input type="checkbox" data-prop="rounded" data-scope="edge"${st.rounded ? ' checked' : ''} aria-label="Rounded corners"><span></span></label>`) : '') +
        row('Start', select('startArrow', FD.ARROWS.map((a) => [a.id, a.label]), st.startArrow, 'edge')) +
        row('End', select('endArrow', FD.ARROWS.map((a) => [a.id, a.label]), st.endArrow, 'edge')) +
        `<div class="btn-row">${btn('swap', 'Reverse', 'redo', 'Reverse direction')}</div>`);
      if (!nodes.length) html += textSection(st, 'edge');
    }
    root.innerHTML = html;
  }

  /* ---------- contextual toolbar ---------- */
  function buildCtx() {
    const nodes = ed.selectedNodes();
    const edges = ed.selectedEdges();
    if (!nodes.length && !edges.length) { ctx.hidden = true; ctx.innerHTML = ''; return; }
    const inspectorOn = FD.app && FD.app.inspectorOpen && FD.app.inspectorOpen();
    let html = '';
    const pop = (name, title, body) => `<div class="ctx-pop" data-pop-body="${name}"${openPop === name ? '' : ' hidden'} role="dialog" aria-label="${title}">${body}</div>`;
    const swatchBtn = (name, color, title, stroke) =>
      `<button class="ctx-swatch${stroke ? ' stroke' : ''}" data-pop="${name}" title="${title}" aria-label="${title}" aria-expanded="${openPop === name}" style="--c:${color === 'none' ? 'transparent' : color}"><i${color === 'none' ? ' class="none"' : ''}></i></button>`;

    if (nodes.length) {
      const st = nodes[0].style;
      html += `<span style="position:relative">${swatchBtn('fill', st.fill, 'Fill colour')}${pop('fill', 'Fill', `<h5>Fill</h5>${swatches('fill', FILLS, st.fill, 'node', true)}<h5 style="margin-top:10px">Style</h5><div class="presets" style="grid-template-columns:repeat(8,1fr);margin:0">${PRESETS.map((p, i) => `<button class="preset" data-preset="${i}" title="Apply style" aria-label="Style preset ${i + 1}" style="background:${p.fill};border-color:${p.stroke};color:${p.fontColor}">A</button>`).join('')}</div>`)}</span>`;
      html += `<span style="position:relative">${swatchBtn('stroke', st.stroke, 'Line colour', true)}${pop('stroke', 'Line', `<h5>Line</h5>${swatches('stroke', STROKES, st.stroke, 'node', true)}<div class="row" style="margin-top:8px"><span class="row-label">Width</span><div class="row-ctl">${select('strokeWidth', WIDTHS, st.strokeWidth, 'node')}</div></div>`)}</span>`;
      html += ibtn('dash-cycle', 'dash', `Line: ${st.dash} (click to change)`, st.dash !== 'solid');
      html += '<span class="sep"></span>';
      html += `<span class="ctx-size" title="Font size"><input type="number" min="6" max="96" data-prop="fontSize" data-scope="node" value="${st.fontSize}" aria-label="Font size"></span>`;
      html += ibtn('toggle-bold', 'bold', 'Bold', st.bold);
      html += `<span style="position:relative">${swatchBtn('fontColor', st.fontColor, 'Text colour')}${pop('fontColor', 'Text colour', `<h5>Text</h5>${swatches('fontColor', TEXTS, st.fontColor, 'node')}<div class="row" style="margin-top:8px"><span class="row-label">Align</span><div class="row-ctl">${seg('align', [['left', 'Left', 'textLeft'], ['center', 'Centre', 'textCenter'], ['right', 'Right', 'textRight']], st.align, 'node')}</div></div>`)}</span>`;
    } else {
      const st = edges[0].style;
      html += `<span style="position:relative">${swatchBtn('stroke', st.stroke, 'Line colour', true)}${pop('stroke', 'Line', `<h5>Line</h5>${swatches('stroke', STROKES, st.stroke, 'edge')}<div class="row" style="margin-top:8px"><span class="row-label">Width</span><div class="row-ctl">${select('strokeWidth', WIDTHS, st.strokeWidth, 'edge')}</div></div>`)}</span>`;
      html += seg('route', ROUTES, st.route, 'edge');
      html += ibtn('dash-cycle', 'dash', `Line: ${st.dash} (click to change)`, st.dash !== 'solid');
      html += ibtn('arrow-cycle', 'arrowEnd', `Arrowhead: ${st.endArrow} (click to change)`, st.endArrow !== 'none');
    }
    html += '<span class="sep"></span>';
    if (ed.sel.size === 1) html += ibtn('edit-label', 'label', 'Edit label (Enter)');
    html += ibtn('duplicate', 'duplicate', `Duplicate (${FD.modKey}D)`);
    html += ibtn('delete', 'trash', 'Delete (Del)');
    html += '<span class="sep"></span>';
    html += ibtn('toggle-inspector', 'more', 'More options', inspectorOn);
    ctx.innerHTML = html;
    ctx.hidden = false;
    positionCtx();
  }

  function closePop() {
    if (!openPop) return;
    openPop = null;
    for (const p of FD.$$('[data-pop-body]', ctx)) p.hidden = true;
    for (const b of FD.$$('[data-pop]', ctx)) b.setAttribute('aria-expanded', 'false');
  }

  /** Screen-space bounds of the selection, relative to the stage. */
  function selectionScreenBox() {
    const rects = ed.selectedNodes().map((nd) => FD.nodeBounds(nd));
    const map = store.nodeMap();
    for (const e of ed.selectedEdges()) {
      const g = FD.edgeGeometry(e, map);
      if (g && g.points && g.points.length) {
        const xs = g.points.map((p) => p.x), ys = g.points.map((p) => p.y);
        rects.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
      }
    }
    const b = FD.rectUnion(rects);
    if (!b) return null;
    const { x, y, zoom } = ed.view;
    return { x: x + b.x * zoom, y: y + b.y * zoom, w: b.w * zoom, h: b.h * zoom };
  }

  function positionCtx() {
    if (!ctx || !ctx.innerHTML) return;
    const d = ed.drag;
    const busy = (d && d.type !== 'pan' && !(d.type === 'move' && !d.moved)) || ed.editing;
    const box = !busy && ed.sel.size ? selectionScreenBox() : null;
    const stage = ctx.parentElement.getBoundingClientRect();
    if (!box || box.x > stage.width || box.y > stage.height || box.x + box.w < 0 || box.y + box.h < 0) { ctx.style.visibility = 'hidden'; return; }
    ctx.style.visibility = '';
    const w = ctx.offsetWidth, h = ctx.offsetHeight;
    let left = box.x + box.w / 2 - w / 2;
    left = FD.clamp(left, 8, Math.max(8, stage.width - w - 8));
    let top = box.y - h - 34; // clear of the quick-connect arrows and rotate handle
    let below = false;
    if (top < 60) { top = box.y + box.h + 34; below = true; }
    if (top + h > stage.height - 70) { top = FD.clamp(box.y - h - 34, 60, stage.height - h - 70); below = false; }
    ctx.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    for (const p of FD.$$('.ctx-pop', ctx)) p.classList.toggle('up', below ? false : top > stage.height / 2);
  }

  function syncGeometry() {
    const nodes = ed.selectedNodes();
    if (nodes.length !== 1) return;
    for (const inp of FD.$$('[data-geom]', root)) {
      if (inp === document.activeElement) continue;
      inp.value = inp.dataset.geom === 'rotation' ? FD.rotation(nodes[0]) : Math.round(nodes[0][inp.dataset.geom]);
    }
  }

  /* ---------- events ---------- */
  const scopeOpts = (scope) => ({ nodes: scope !== 'edge', edges: scope !== 'node' });

  function setDefault(prop, value) {
    store.edgeDefaults[prop] = value;
    try { localStorage.setItem('flowchartdev.edgeDefaults', JSON.stringify(store.edgeDefaults)); } catch (e) { /* ignore */ }
    build();
    ed.emitUI('defaults');
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || !(root.contains(b) || ctx.contains(b))) return;
    if (b.dataset.pop) {
      openPop = openPop === b.dataset.pop ? null : b.dataset.pop;
      for (const p of FD.$$('[data-pop-body]', ctx)) p.hidden = p.dataset.popBody !== openPop;
      for (const x of FD.$$('[data-pop]', ctx)) x.setAttribute('aria-expanded', String(x.dataset.pop === openPop));
      positionCtx();
      return;
    }
    if (b.dataset.preset !== undefined) {
      const p = PRESETS[+b.dataset.preset];
      ed.applyStyle({ fill: p.fill, stroke: p.stroke, fontColor: p.fontColor }, { edges: false });
      openPop = null;
      return build();
    }
    if (b.dataset.setting) {
      store.doc.settings[b.dataset.setting] = b.dataset.value;
      store.save(); ed.invalidate(true); return build();
    }
    if (b.dataset.action) return action(b.dataset.action);
    const prop = b.dataset.prop;
    if (!prop) return;
    const scope = b.dataset.scope;
    let value = b.dataset.value;
    if (b.dataset.toggle) {
      const first = scope === 'edge' ? ed.selectedEdges()[0] : ed.selectedNodes()[0];
      value = !(first && first.style[prop]);
    }
    if (scope === 'defaults') return setDefault(prop, value);
    ed.applyStyle({ [prop]: value }, scopeOpts(scope));
    if (ctx.contains(b) && b.classList.contains('sw')) openPop = null;
    build();
  }

  function onInput(e, final) {
    const t = e.target;
    if (t.dataset.setting) {
      store.doc.settings[t.dataset.setting] = t.type === 'checkbox' ? t.checked : t.value;
      store.save(); ed.invalidate(true);
      if (final) build();
      return;
    }
    if (t.dataset.geom) {
      if (!final) return;
      const nd = ed.selectedNodes()[0];
      const v = parseFloat(t.value);
      if (!nd || !isFinite(v)) return;
      if (t.dataset.geom === 'rotation') { ed.rotateBy(v, true); return; }
      nd[t.dataset.geom] = t.dataset.geom === 'w' || t.dataset.geom === 'h' ? Math.max(10, v) : v;
      ed.invalidate(true); store.commit();
      return;
    }
    const prop = t.dataset.prop;
    if (!prop) return;
    const scope = t.dataset.scope;
    let value = t.type === 'checkbox' ? t.checked : t.value;
    if (['strokeWidth', 'fontSize', 'opacity'].includes(prop)) {
      value = parseFloat(value);
      if (!isFinite(value)) return;
      if (prop === 'fontSize') value = FD.clamp(value, 6, 96);
    }
    if (scope === 'defaults') { if (final) setDefault(prop, value); return; }
    // live preview while dragging a slider / colour picker; one undo step on release
    if (t.type === 'color' || t.type === 'range') {
      ed.applyStyle({ [prop]: value }, Object.assign(scopeOpts(scope), { commit: final }));
      if (final) build();
      return;
    }
    if (!final && t.type === 'number') return;
    ed.applyStyle({ [prop]: value }, scopeOpts(scope));
    if (t.tagName === 'SELECT' || t.type === 'checkbox') build();
  }

  function cycleArrow() {
    const order = ['arrow', 'triangle', 'open', 'circle', 'diamond', 'none'];
    const cur = ed.selectedEdges()[0].style.endArrow;
    ed.applyStyle({ endArrow: order[(order.indexOf(cur) + 1) % order.length] }, { nodes: false });
  }

  function action(a) {
    switch (a) {
      case 'front': ed.bringToFront(); break;
      case 'rot-cw': ed.rotateBy(90); break;
      case 'rot-ccw': ed.rotateBy(-90); break;
      case 'back': ed.sendToBack(); break;
      case 'duplicate': ed.duplicate(); break;
      case 'delete': ed.deleteSelection(); break;
      case 'dist-h': ed.distribute('h'); break;
      case 'dist-v': ed.distribute('v'); break;
      case 'close-inspector': FD.app.toggleInspector(false); break;
      case 'toggle-inspector': FD.app.toggleInspector(); break;
      case 'toggle-bold': {
        const nd = ed.selectedNodes()[0];
        ed.applyStyle({ bold: !(nd && nd.style.bold) }, { edges: false }); build(); break;
      }
      case 'dash-cycle': {
        const first = ed.selectedNodes()[0] || ed.selectedEdges()[0];
        ed.applyStyle({ dash: DASH_CYCLE[first.style.dash] || 'solid' }, ed.selectedNodes().length ? { edges: false } : { nodes: false });
        build(); break;
      }
      case 'arrow-cycle': cycleArrow(); build(); break;
      case 'swap':
        for (const e of ed.selectedEdges()) {
          [e.source, e.target] = [e.target, e.source];
          [e.style.startArrow, e.style.endArrow] = [e.style.endArrow, e.style.startArrow];
        }
        store.commit(); build(); break;
      case 'edit-label': { const id = [...ed.sel][0]; if (id) ed.editText(id); break; }
      default:
        if (a.startsWith('align-')) ed.align(a.slice(6));
    }
  }
})();
