/* flowchart.dev — export to PNG / JPG / SVG and embeddable code */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;

  const ex = (FD.exporter = {});
  const MAX_CANVAS = 16000;

  const opts = { tab: 'image', format: 'png', scale: 2, background: 'page', padding: 20, selectionOnly: false, embedFormat: 'png', includeData: true };

  /** Subset of the diagram to export. */
  function subset(selectionOnly) {
    const doc = store.doc;
    if (!selectionOnly || !ed.sel.size) return { nodes: doc.nodes, edges: doc.edges };
    const nodes = doc.nodes.filter((n) => ed.sel.has(n.id));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = doc.edges.filter((e) => ed.sel.has(e.id) || (ids.has(e.source.node) && ids.has(e.target.node)));
    return { nodes, edges };
  }

  const bgColor = (o) => (o.background === 'transparent' ? null : o.background === 'white' ? '#ffffff' : store.doc.settings.background || '#ffffff');

  /** Build a standalone SVG document string. */
  ex.svg = (o = opts, format = o.format) => {
    const part = subset(o.selectionOnly);
    const nodeMap = store.nodeMap();
    let bg = bgColor(o);
    if (format === 'jpg' && !bg) bg = '#ffffff';
    const b = FD.diagramBounds(part, nodeMap);
    if (!b) return null;
    const pad = Math.max(0, +o.padding || 0);
    const x = Math.floor(b.x - pad), y = Math.floor(b.y - pad);
    const w = Math.ceil(b.w + pad * 2), h = Math.ceil(b.h + pad * 2);
    const shadow = part.nodes.some((n) => n.style.shadow);
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">`;
    svg += `<title>${FD.esc(store.doc.title)}</title>`;
    if (o.includeData && format === 'svg') svg += `<metadata id="flowchartdev">${FD.esc(diagramJSON(part))}</metadata>`;
    if (shadow) svg += `<defs>${FD.SHADOW_DEF}</defs>`;
    if (bg) svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${bg}"/>`;
    svg += FD.renderDiagram(part, { export: true, nodeMap, labelBg: bg || '#ffffff' });
    svg += '</svg>';
    return { svg, width: w, height: h, background: bg };
  };

  /** The (sub)diagram as JSON, embedded in PNG/SVG exports so they can be re-imported. */
  const diagramJSON = (part) => JSON.stringify({
    version: FD.SCHEMA_VERSION, title: store.doc.title, settings: store.doc.settings, nodes: part.nodes, edges: part.edges,
  });

  const svgDataUri = (svg) => 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));

  /** Rasterise an SVG to a PNG or JPEG data URL. */
  ex.raster = (res, scale, format) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let s = scale;
      while ((res.width * s > MAX_CANVAS || res.height * s > MAX_CANVAS) && s > 0.25) s /= 2;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(res.width * s));
      c.height = Math.max(1, Math.round(res.height * s));
      const ctx = c.getContext('2d');
      if (format === 'jpg') { ctx.fillStyle = res.background || '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve({ dataUrl: c.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92), width: c.width, height: c.height, canvas: c });
    };
    img.onerror = () => reject(new Error('Could not render the diagram'));
    img.src = svgDataUri(res.svg);
  });

  /** Produce the export in the requested format. */
  ex.build = async (o = opts, format = o.format) => {
    const res = ex.svg(o, format);
    if (!res) return null;
    if (format === 'svg') return { format, dataUrl: svgDataUri(res.svg), svg: res.svg, width: res.width, height: res.height, cssWidth: res.width, cssHeight: res.height };
    const r = await ex.raster(res, +o.scale || 1, format);
    if (format === 'png' && o.includeData) {
      const bytes = FD.png.embedDiagram(FD.dataUrlToBytes(r.dataUrl), diagramJSON(subset(o.selectionOnly)));
      r.dataUrl = 'data:image/png;base64,' + FD.bytesToBase64(bytes);
    }
    return { format, dataUrl: r.dataUrl, canvas: r.canvas, width: r.width, height: r.height, cssWidth: res.width, cssHeight: res.height };
  };

  const filename = (format) => `${FD.safeFilename(store.doc.title)}.${format}`;

  ex.download = async (format = opts.format, o = opts) => {
    // downloaded SVGs keep the editable diagram so they can be re-opened
    const out = await ex.build(Object.assign({ includeData: true }, o), format);
    if (!out) { FD.toast('Nothing to export — the canvas is empty'); return; }
    if (format === 'svg') FD.download(filename('svg'), out.svg, 'image/svg+xml');
    else {
      const blob = await (await fetch(out.dataUrl)).blob();
      FD.download(filename(format), blob);
    }
    FD.toast(`Exported ${format.toUpperCase()}`);
  };

  /* ---------------- dialog ---------------- */
  let modal = null;
  let current = null;
  let token = 0;

  ex.open = (tab) => {
    if (!store.doc.nodes.length && !store.doc.edges.length) { FD.toast('Nothing to export — add some shapes first'); return; }
    if (tab) opts.tab = tab;
    opts.selectionOnly = false;
    modal = FD.ui.modal('Export diagram', '<div class="export"></div>', { wide: true, onClose: () => { modal = null; } });
    renderDialog();
  };

  const segHTML = (key, options, value, disabled = []) =>
    `<div class="seg">${options.map(([v, l]) => `<button data-opt="${key}" data-value="${v}" class="${String(value) === String(v) ? 'on' : ''}"${disabled.includes(v) ? ' disabled' : ''}>${l}</button>`).join('')}</div>`;

  function renderDialog() {
    if (!modal) return;
    const root = modal.el.querySelector('.export');
    const hasSel = ed.sel.size > 0;
    const isEmbed = opts.tab === 'embed';
    const format = isEmbed ? opts.embedFormat : opts.format;
    if (format === 'jpg' && opts.background === 'transparent') opts.background = 'white';
    root.innerHTML = `
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="image" class="${!isEmbed ? 'on' : ''}">${FD.icon('image', 16)} Image</button>
        <button role="tab" data-tab="embed" class="${isEmbed ? 'on' : ''}">${FD.icon('code', 16)} Embed &amp; code</button>
      </div>
      <div class="export-body">
        <div class="export-preview${opts.background === 'transparent' ? ' checker' : ''}"><div class="spinner"></div></div>
        <div class="export-opts">
          <div class="field"><label>Format</label>${segHTML(isEmbed ? 'embedFormat' : 'format', [['png', 'PNG'], ['jpg', 'JPG'], ['svg', 'SVG']], format)}</div>
          ${format !== 'svg' ? `<div class="field"><label>Resolution</label>${segHTML('scale', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], opts.scale)}</div>` : ''}
          <div class="field"><label>Background</label>${segHTML('background', [['page', 'Page'], ['white', 'White'], ['transparent', 'None']], opts.background, format === 'jpg' ? ['transparent'] : [])}</div>
          <div class="field"><label>Padding</label><input type="number" min="0" max="200" data-opt="padding" value="${opts.padding}"></div>
          <label class="check"><input type="checkbox" data-opt="selectionOnly"${opts.selectionOnly ? ' checked' : ''}${hasSel ? '' : ' disabled'}> Selection only</label>
          ${format !== 'jpg' ? `<label class="check" title="Lets you re-open this ${format.toUpperCase()} in flowchart.dev with File → Import"><input type="checkbox" data-opt="includeData"${opts.includeData ? ' checked' : ''}> Include editable diagram</label>` : ''}
          <div class="export-size" id="exportSize"></div>
          ${isEmbed ? '' : `<div class="export-actions">
            ${format !== 'jpg' ? `<button class="btn" data-do="copy">${FD.icon('copy', 16)} Copy</button>` : ''}
            <button class="btn primary" data-do="download">${FD.icon('download', 16)} Download ${format.toUpperCase()}</button>
          </div>`}
        </div>
      </div>
      ${isEmbed ? '<div class="embed-codes" id="embedCodes"></div>' : ''}`;

    root.onclick = onDialogClick;
    root.onchange = onDialogChange;
    refreshPreview();
  }

  async function refreshPreview() {
    if (!modal) return;
    const my = ++token;
    const isEmbed = opts.tab === 'embed';
    const format = isEmbed ? opts.embedFormat : opts.format;
    let out;
    try { out = await ex.build(opts, format); } catch (e) { out = null; }
    if (!modal || my !== token) return;
    current = out;
    const prev = modal.el.querySelector('.export-preview');
    const size = modal.el.querySelector('#exportSize');
    if (!out) { prev.innerHTML = '<p class="muted">Nothing to export.</p>'; return; }
    prev.innerHTML = `<img alt="Export preview" src="${out.dataUrl}">`;
    const bytes = Math.round((out.dataUrl.length - out.dataUrl.indexOf(',') - 1) * 0.75);
    size.textContent = `${out.width} × ${out.height} px · ${bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'}`;
    if (isEmbed) renderCodes(out);
  }

  function renderCodes(out) {
    const box = modal.el.querySelector('#embedCodes');
    const alt = FD.esc(store.doc.title || 'Diagram');
    const codes = [];
    codes.push({ id: 'html', title: 'HTML image tag', hint: 'Paste into any web page or CMS that accepts HTML.',
      code: `<img src="${out.dataUrl}" alt="${alt}" width="${out.cssWidth}" height="${out.cssHeight}" style="max-width:100%;height:auto">` });
    if (out.format === 'svg') {
      codes.push({ id: 'inline', title: 'Inline SVG', hint: 'Crisp at any size; text stays selectable.', code: out.svg });
    }
    codes.push({ id: 'md', title: 'Markdown', hint: 'For READMEs, wikis and docs that render data-URI images.', code: `![${store.doc.title || 'Diagram'}](${out.dataUrl})` });
    codes.push({ id: 'css', title: 'CSS background', hint: 'Use the diagram as a background image.', code: `background-image: url("${out.dataUrl}");` });
    codes.push({ id: 'uri', title: 'Data URI (Base64)', hint: 'The raw image encoded as text.', code: out.dataUrl });
    box.innerHTML = codes.map((c) => `
      <div class="code-block">
        <div class="code-head"><div><b>${c.title}</b><span>${c.hint}</span></div>
          <button class="btn sm" data-copy="${c.id}">${FD.icon('copy', 14)} Copy</button></div>
        <textarea readonly spellcheck="false" data-code="${c.id}">${FD.esc(c.code)}</textarea>
      </div>`).join('');
  }

  async function onDialogClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { opts.tab = t.dataset.tab; renderDialog(); return; }
    if (t.dataset.opt) {
      const v = t.dataset.value;
      opts[t.dataset.opt] = t.dataset.opt === 'scale' ? +v : v;
      renderDialog();
      return;
    }
    if (t.dataset.copy) {
      const ta = modal.el.querySelector(`textarea[data-code="${t.dataset.copy}"]`);
      const ok = await FD.copyText(ta.value);
      flash(t, ok);
      return;
    }
    if (t.dataset.do === 'download') { await ex.download(opts.format, opts); return; }
    if (t.dataset.do === 'copy' && current) {
      try {
        if (current.format === 'svg') {
          flash(t, await FD.copyText(current.svg));
        } else {
          const blob = await new Promise((r) => current.canvas.toBlob(r, 'image/png'));
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          flash(t, true);
        }
      } catch (err) {
        flash(t, false);
        FD.toast('Your browser blocked clipboard access — use Download instead');
      }
    }
  }

  function onDialogChange(e) {
    const t = e.target;
    if (!t.dataset.opt) return;
    opts[t.dataset.opt] = t.type === 'checkbox' ? t.checked : t.value;
    refreshPreview();
  }

  function flash(btn, ok) {
    const html = btn.innerHTML;
    btn.innerHTML = ok ? `${FD.icon('check', 14)} Copied` : 'Copy failed';
    btn.classList.toggle('ok', ok);
    setTimeout(() => { btn.innerHTML = html; btn.classList.remove('ok'); }, 1500);
  }
})();
