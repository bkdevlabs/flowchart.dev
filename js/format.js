/* flowchart.dev — format panel: style, text, arrangement, connector options */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const fmt = (FD.format = {});

  const PRESETS = [
    { fill: '#ffffff', stroke: '#334155', fontColor: '#1e293b' },
    { fill: '#dbeafe', stroke: '#2563eb', fontColor: '#1e3a8a' },
    { fill: '#dcfce7', stroke: '#16a34a', fontColor: '#14532d' },
    { fill: '#fef9c3', stroke: '#ca8a04', fontColor: '#713f12' },
    { fill: '#ffedd5', stroke: '#ea580c', fontColor: '#7c2d12' },
    { fill: '#fee2e2', stroke: '#dc2626', fontColor: '#7f1d1d' },
    { fill: '#f3e8ff', stroke: '#9333ea', fontColor: '#581c87' },
    { fill: '#1e293b', stroke: '#0f172a', fontColor: '#ffffff' },
  ];
  const FILLS = ['#ffffff', '#f1f5f9', '#dbeafe', '#dcfce7', '#fef9c3', '#ffedd5', '#fee2e2', '#f3e8ff', '#cbd5e1', '#1e293b'];
  const STROKES = ['#334155', '#94a3b8', '#2563eb', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#9333ea', '#0f172a', '#ffffff'];
  const TEXTS = ['#1e293b', '#64748b', '#2563eb', '#16a34a', '#ca8a04', '#dc2626', '#9333ea', '#ffffff'];
  const BACKGROUNDS = ['#ffffff', '#f8fafc', '#fffbeb', '#f0f9ff', '#0f172a'];

  let root, lastKey = null;

  fmt.init = () => {
    root = FD.$('#formatPanel');
    root.addEventListener('click', onClick);
    root.addEventListener('input', (e) => onInput(e, false));
    root.addEventListener('change', (e) => onInput(e, true));
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
      if (e.target.matches('input,select')) e.stopPropagation();
    });
    ed.onUI(refresh);
    refresh('init');
  };

  function refresh(what) {
    if (what === 'frame' || what === 'zoom') return;
    const key = [...ed.sel].sort().join(',');
    if (what === 'move') { syncGeometry(); return; }
    const focusInside = root.contains(document.activeElement) && document.activeElement.matches('input[type=number],input[type=text]');
    if (key === lastKey && focusInside) return;
    lastKey = key;
    build();
  }
  fmt.refresh = () => { lastKey = null; build(); };

  /* ---------- builders ---------- */
  const swatches = (prop, colors, current, scope, allowNone) =>
    `<div class="swatches">${allowNone ? `<button class="sw sw-none${current === 'none' ? ' on' : ''}" data-prop="${prop}" data-value="none" data-scope="${scope}" title="None"></button>` : ''}` +
    colors.map((c) => `<button class="sw${current && current.toLowerCase() === c ? ' on' : ''}" style="--c:${c}" data-prop="${prop}" data-value="${c}" data-scope="${scope}" title="${c}"></button>`).join('') +
    `<label class="sw sw-custom" title="Custom colour"><input type="color" data-prop="${prop}" data-scope="${scope}" value="${current && current !== 'none' ? current : '#000000'}"></label></div>`;

  const seg = (prop, options, current, scope) =>
    `<div class="seg">${options.map(([v, label, icon]) =>
      `<button class="${String(current) === String(v) ? 'on' : ''}" data-prop="${prop}" data-value="${v}" data-scope="${scope}" title="${label}">${icon ? FD.icon(icon, 16) : label}</button>`).join('')}</div>`;

  const select = (prop, options, current, scope) =>
    `<select data-prop="${prop}" data-scope="${scope}">${options.map(([v, label]) => `<option value="${v}"${String(current) === String(v) ? ' selected' : ''}>${label}</option>`).join('')}</select>`;

  const toggle = (prop, label, on, scope, icon) =>
    `<button class="tog${on ? ' on' : ''}" data-prop="${prop}" data-toggle="1" data-scope="${scope}" title="${label}">${icon || label}</button>`;

  const row = (label, control) => `<div class="row"><span class="row-label">${label}</span><div class="row-ctl">${control}</div></div>`;
  const section = (title, body) => `<section class="fmt-section"><h4>${title}</h4>${body}</section>`;
  const btn = (action, label, icon, title) => `<button class="btn-ghost" data-action="${action}" title="${title || label}">${icon ? FD.icon(icon, 16) : ''}${label ? `<span>${label}</span>` : ''}</button>`;

  const WIDTHS = [[0.75, '0.75 px'], [1, '1 px'], [1.5, '1.5 px'], [2, '2 px'], [3, '3 px'], [4, '4 px'], [6, '6 px']];
  const DASHES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']];

  function textSection(st, scope) {
    return section('Text',
      row('Size', `<input type="number" min="6" max="96" step="1" data-prop="fontSize" data-scope="${scope}" value="${st.fontSize}">` +
        toggle('bold', 'Bold', st.bold, scope, '<b>B</b>') + toggle('italic', 'Italic', st.italic, scope, '<i>I</i>') +
        (scope === 'node' ? toggle('underline', 'Underline', st.underline, scope, '<u>U</u>') : '')) +
      row('Colour', swatches('fontColor', TEXTS, st.fontColor, scope)) +
      (scope === 'node'
        ? row('Align', seg('align', [['left', 'Left', 'textLeft'], ['center', 'Centre', 'textCenter'], ['right', 'Right', 'textRight']], st.align, scope) +
            seg('valign', [['top', 'Top', 'vTop'], ['middle', 'Middle', 'vMiddle'], ['bottom', 'Bottom', 'vBottom']], st.valign, scope))
        : ''));
  }

  function build() {
    const nodes = ed.selectedNodes();
    const edges = ed.selectedEdges();
    let html = '';

    if (!nodes.length && !edges.length) {
      const s = store.doc.settings;
      html += `<div class="fmt-title">Diagram</div>`;
      html += section('Page',
        row('Background', `<div class="swatches">${BACKGROUNDS.map((c) => `<button class="sw${s.background === c ? ' on' : ''}" style="--c:${c}" data-setting="background" data-value="${c}" title="${c}"></button>`).join('')}<label class="sw sw-custom" title="Custom colour"><input type="color" data-setting="background" value="${s.background}"></label></div>`) +
        row('Grid', `<label class="switch"><input type="checkbox" data-setting="grid"${s.grid ? ' checked' : ''}><span></span></label>`) +
        row('Snap', `<label class="switch"><input type="checkbox" data-setting="snap"${s.snap ? ' checked' : ''}><span></span></label>`));
      html += section('New connectors',
        row('Style', seg('route', [['straight', 'Straight', 'straight'], ['orthogonal', 'Elbow', 'orthogonal'], ['curved', 'Curved', 'curved']], store.edgeDefaults.route, 'defaults')) +
        row('End', select('endArrow', FD.ARROWS.map((a) => [a.id, a.label]), store.edgeDefaults.endArrow, 'defaults')));
      html += section('Tips', `<ul class="tips">
        <li>Drag shapes in from the library, or click one to add it.</li>
        <li>Hover a shape and drag from a <b>blue dot</b> to connect. Click a blue arrow to add a connected copy.</li>
        <li>Double-click a shape or line to edit its text. Double-click the canvas to add a text label.</li>
        <li>Scroll to pan. ${FD.modKey}scroll or pinch to zoom. Hold <kbd>Space</kbd> and drag to pan.</li>
        <li>Press <kbd>?</kbd> for all keyboard shortcuts.</li></ul>`);
      root.innerHTML = html;
      return;
    }

    if (nodes.length) {
      const nd = nodes[0], st = nd.style;
      html += `<div class="fmt-title">${nodes.length === 1 ? FD.esc(FD.shapeDef(nd.type).label) : `${nodes.length} shapes`}${edges.length ? ` + ${edges.length} line${edges.length > 1 ? 's' : ''}` : ''}</div>`;
      html += section('Style',
        `<div class="presets">${PRESETS.map((p, i) => `<button class="preset" data-preset="${i}" title="Apply style" style="background:${p.fill};border-color:${p.stroke};color:${p.fontColor}">Aa</button>`).join('')}</div>` +
        row('Fill', swatches('fill', FILLS, st.fill, 'node', true)) +
        row('Line', swatches('stroke', STROKES, st.stroke, 'node', true)) +
        row('Width', select('strokeWidth', WIDTHS, st.strokeWidth, 'node') + select('dash', DASHES, st.dash, 'node')) +
        row('Opacity', `<input type="range" min="0.1" max="1" step="0.05" data-prop="opacity" data-scope="node" value="${st.opacity}">`) +
        row('Shadow', `<label class="switch"><input type="checkbox" data-prop="shadow" data-scope="node"${st.shadow ? ' checked' : ''}><span></span></label>`));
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
      arrange += `<div class="btn-row">${btn('duplicate', 'Duplicate', 'duplicate')}${btn('delete', 'Delete', 'trash')}</div>`;
      html += section('Arrange', arrange);
    }

    if (edges.length) {
      const e = edges[0], st = e.style;
      if (!nodes.length) html += `<div class="fmt-title">${edges.length === 1 ? 'Connector' : `${edges.length} connectors`}</div>`;
      html += section(nodes.length ? 'Connectors' : 'Line',
        row('Colour', swatches('stroke', STROKES, st.stroke, 'edge')) +
        row('Width', select('strokeWidth', WIDTHS, st.strokeWidth, 'edge') + select('dash', DASHES, st.dash, 'edge')) +
        row('Route', seg('route', [['straight', 'Straight', 'straight'], ['orthogonal', 'Elbow', 'orthogonal'], ['curved', 'Curved', 'curved']], st.route, 'edge')) +
        (st.route === 'orthogonal' ? row('Rounded', `<label class="switch"><input type="checkbox" data-prop="rounded" data-scope="edge"${st.rounded ? ' checked' : ''}><span></span></label>`) : '') +
        row('Start', select('startArrow', FD.ARROWS.map((a) => [a.id, a.label]), st.startArrow, 'edge')) +
        row('End', select('endArrow', FD.ARROWS.map((a) => [a.id, a.label]), st.endArrow, 'edge')) +
        `<div class="btn-row">${btn('swap', 'Reverse', 'redo', 'Reverse direction')}${btn('edit-label', 'Label', 'textCenter', 'Edit label')}</div>`);
      if (!nodes.length) {
        html += textSection(st, 'edge');
        html += section('Arrange', `<div class="btn-row">${btn('duplicate', 'Duplicate', 'duplicate')}${btn('delete', 'Delete', 'trash')}</div>`);
      }
    }
    root.innerHTML = html;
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
    if (!b || !root.contains(b)) return;
    if (b.dataset.preset !== undefined) {
      const p = PRESETS[+b.dataset.preset];
      ed.applyStyle({ fill: p.fill, stroke: p.stroke, fontColor: p.fontColor }, { edges: false });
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
      case 'swap':
        for (const e of ed.selectedEdges()) {
          [e.source, e.target] = [e.target, e.source];
          [e.style.startArrow, e.style.endArrow] = [e.style.endArrow, e.style.startArrow];
        }
        store.commit(); build(); break;
      case 'edit-label': { const e = ed.selectedEdges()[0]; if (e) ed.editText(e.id); break; }
      default:
        if (a.startsWith('align-')) ed.align(a.slice(6));
    }
  }
})();
