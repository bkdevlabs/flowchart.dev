/* flowchart.dev — File → Import.
 *
 * Accepts, by inspecting the actual bytes (never trusting the file name alone):
 *   • flowchart.dev diagrams: .json files, and PNG/SVG exports that carry the
 *     editable diagram (also when pasted as embed code / data URI)
 *   • generic graph JSON ({ nodes, edges } / { nodes, links } …), laid out automatically
 *   • Mermaid flowcharts and draw.io / diagrams.net files
 *   • plain pictures (PNG/JPG/GIF/WebP/SVG without diagram data) → can be
 *     inserted as a picture after the user is told they are not editable
 * Everything is processed locally; nothing is uploaded or executed.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const ed = FD.editor;
  const ImportError = FD.ImportError;

  const MAX_FILE = 10 * 1024 * 1024;
  const MAX_PICTURE_SIDE = 2000;
  // decompression-bomb guard: a tiny file can declare a gigantic canvas
  const MAX_SOURCE_PIXELS = 50e6;
  const MAX_SOURCE_SIDE = 20000;
  const ALLOWED_EXT = ['json', 'png', 'svg', 'jpg', 'jpeg', 'gif', 'webp', 'txt', 'md', 'html', 'htm', 'mmd', 'mermaid', 'drawio', 'xml'];
  const im = (FD.importer = { ACCEPT: ALLOWED_EXT.map((e) => '.' + e).join(',') });

  const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const ext = (name) => ((/\.([a-z0-9]+)$/i.exec(name || '') || [])[1] || '').toLowerCase();

  /* ======================= detection ======================= */
  const magic = (b) => {
    if (FD.png.isPNG(b)) return 'png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
    if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) || (b[0] === 0x4d && b[1] === 0x5a)) return 'binary';
    return null;
  };
  const MIME = FD.dict({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' });

  /** Read width/height from image headers and refuse absurd sizes before the browser decodes them. */
  function imageSize(b, kind) {
    const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    if (kind === 'png' && b.length >= 24) return { w: u32(16), h: u32(20) };
    if (kind === 'gif' && b.length >= 10) return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8) };
    if (kind === 'jpg') {
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        i += 2 + ((b[i + 2] << 8) | b[i + 3]);
      }
    }
    return null; // WebP/SVG: checked after decoding, before drawing to a canvas
  }
  function checkDimensions(bytes, kind) {
    const d = imageSize(bytes, kind);
    if (d && (d.w > MAX_SOURCE_SIDE || d.h > MAX_SOURCE_SIDE || d.w * d.h > MAX_SOURCE_PIXELS)) {
      throw new ImportError(`The image is too large (${d.w} × ${d.h} pixels).`, `Pictures can be at most ${MAX_SOURCE_SIDE} pixels wide or tall and ${MAX_SOURCE_PIXELS / 1e6} megapixels.`);
    }
  }

  /** Parse a File. Resolves to a result, or rejects with ImportError. */
  im.parseFile = async (file) => {
    if (!file) throw new ImportError('No file selected.');
    const e = ext(file.name);
    if (e && !ALLOWED_EXT.includes(e)) {
      throw new ImportError(`".${e}" files can't be imported.`, 'Supported: .json, .png, .svg, .jpg, .gif, .webp — or paste embed code.');
    }
    if (file.size > MAX_FILE) throw new ImportError(`The file is too large (${fmtSize(file.size)}).`, `The limit is ${fmtSize(MAX_FILE)}.`);
    if (!file.size) throw new ImportError('The file is empty.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    return parseBytes(bytes, file.name, e);
  };

  function parseBytes(bytes, name, e) {
    if (bytes.length > MAX_FILE) throw new ImportError(`The data is too large (${fmtSize(bytes.length)}).`, `The limit is ${fmtSize(MAX_FILE)}.`);
    const kind = magic(bytes);
    // the file name must agree with what the bytes really are
    const imgExt = { png: ['png'], jpg: ['jpg', 'jpeg'], gif: ['gif'], webp: ['webp'] };
    if (kind === 'binary') throw new ImportError('This file type is not supported.', 'Archives, PDFs and programs are never imported.');
    if (e && ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e) && !(kind && imgExt[kind] && imgExt[kind].includes(e))) {
      throw new ImportError(`The file's contents don't match its .${e} extension.`, 'It was not imported for safety. Re-export the file and try again.');
    }
    if (kind && kind !== 'binary' && e && !['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(e)) {
      throw new ImportError(`The file's contents don't match its .${e} extension.`, 'It was not imported for safety.');
    }
    if (kind) checkDimensions(bytes, kind);
    if (kind === 'png') {
      const text = FD.png.readDiagram(bytes);
      if (text) return fromJSONText(text, 'PNG image');
      return pictureResult(bytes, 'png', 'This PNG doesn\'t contain flowchart.dev diagram data, so it can\'t be turned into an editable diagram.',
        'Only PNGs exported from flowchart.dev (with "Include editable diagram" on) can be re-opened as diagrams.');
    }
    if (kind) {
      return pictureResult(bytes, kind, `${kind.toUpperCase()} images can't contain diagram data, so this can't be turned into an editable diagram.`,
        'To re-open a diagram, import the .json file or a PNG/SVG exported from flowchart.dev.');
    }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (err) {
      throw new ImportError('This file type is not supported.', 'Supported: .json, .png, .svg, .jpg, .gif, .webp.');
    }
    return im.parseText(text, name);
  }

  /**
   * Does the text start with an <svg> element (after an optional XML declaration, comments and
   * DOCTYPE)? A plain scanner rather than a regex: nested optional groups with lazy matches
   * backtrack exponentially on crafted input.
   */
  function startsWithSVG(text) {
    let i = 0;
    const n = text.length;
    const skipWs = () => { while (i < n && /\s/.test(text[i])) i++; };
    const at = (s) => text.substr(i, s.length).toLowerCase() === s;
    skipWs();
    if (at('<?xml')) { const e = text.indexOf('>', i); if (e < 0) return false; i = e + 1; skipWs(); }
    for (let guard = 0; guard < 10000; guard++) {
      if (at('<!--')) { const e = text.indexOf('-->', i + 4); if (e < 0) return false; i = e + 3; skipWs(); continue; }
      if (at('<!doctype')) { const e = text.indexOf('>', i); if (e < 0) return false; i = e + 1; skipWs(); continue; }
      break;
    }
    return at('<svg') && (i + 4 >= n || /[\s>]/.test(text[i + 4]));
  }

  /** Parse pasted or decoded text: JSON, SVG, or embed code containing a data URI. */
  im.parseText = (raw, name) => {
    if (raw.length > MAX_FILE * 1.4) throw new ImportError('The text is too large to import.');
    const text = raw.replace(/^﻿/, '').trim();
    if (!text) throw new ImportError('There is nothing to import.', 'Paste JSON, embed code or SVG, or choose a file.');

    if (/^[[{]/.test(text)) return fromJSONText(text, name && /\.json$/i.test(name) ? 'JSON file' : 'JSON');

    if (startsWithSVG(text)) return fromSVGText(text);
    if (FD.drawio.looksLike(text)) {
      return FD.drawio.parse(text).then((r) => ({ kind: 'diagram', doc: r.doc, warnings: r.warnings, source: 'draw.io file' }));
    }
    if (FD.mermaid.looksLike(text) || FD.mermaid.isOtherDiagram(text)) return im.fromMermaid(text);

    // embed code: HTML <img>, Markdown, CSS url(), or a bare data URI
    const m = /data:image\/(png|jpeg|jpg|gif|webp|svg\+xml)((?:;[a-z-]+=[^;,"')\s]+)*)(;base64)?,([^"')\s]+)/i.exec(text);
    if (m) {
      const type = m[1].toLowerCase();
      let bytes;
      try {
        bytes = m[3] ? FD.base64ToBytes(m[4].replace(/%3D/gi, '=')) : new TextEncoder().encode(decodeURIComponent(m[4]));
      } catch (err) {
        throw new ImportError('The embed code is damaged and could not be decoded.', 'Copy the code again and paste the whole thing.');
      }
      if (type === 'svg+xml') {
        let svg;
        try { svg = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (err) { throw new ImportError('The embedded SVG is damaged.'); }
        return fromSVGText(svg);
      }
      return parseBytes(bytes, '', type === 'jpeg' ? 'jpg' : type);
    }
    throw new ImportError('This content isn\'t in a format flowchart.dev understands.',
      'Paste Mermaid, flowchart.dev JSON, draw.io XML, an embed code (HTML, Markdown or data URI) or SVG — or choose a file.');
  };

  /** Mermaid flowchart text → diagram result (laid out automatically). */
  im.fromMermaid = (text) => {
    const g = FD.mermaid.parse(text);
    const { doc, warnings } = FD.mermaid.toDoc(g, { title: 'Mermaid diagram' });
    // keep the code itself, so comments, ids and style lines survive later edits
    if (text.length <= FD.LIMITS.mermaid) doc.mermaid = g.fence.text.trim() + '\n';
    return { kind: 'diagram', doc, warnings, source: 'Mermaid flowchart' };
  };

  function fromSVGText(svg) {
    const m = /<metadata id="flowchartdev"[^>]*>([\s\S]*?)<\/metadata>/.exec(svg);
    if (m) {
      const json = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      return fromJSONText(json, 'SVG image');
    }
    return {
      kind: 'picture', svgText: svg, format: 'svg',
      message: 'This SVG wasn\'t exported from flowchart.dev, so it can\'t be turned into an editable diagram.',
      hint: 'You can still insert it as a picture. It is converted to a flat image, so any scripts inside it never run.',
    };
  }

  function fromJSONText(text, source) {
    return fromJSON(FD.parseJSON(text), source);
  }

  /* ======================= JSON formats ======================= */
  const pick = (o, keys) => { for (const k of keys) if (o && Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
  const NODE_LISTS = ['nodes', 'vertices', 'elements', 'steps', 'states', 'items'];
  const EDGE_LISTS = ['edges', 'links', 'connections', 'transitions', 'arrows', 'relationships'];

  const isNative = (d) => Array.isArray(d.nodes) && d.nodes.length > 0 &&
    d.nodes.every((n) => n && typeof n === 'object' && isFinite(n.x) && isFinite(n.y) && typeof n.type === 'string') &&
    (!d.edges || d.edges.every((e) => e && typeof e === 'object' && e.source && typeof e.source === 'object'));

  function fromJSON(data, source) {
    if (Array.isArray(data)) data = { nodes: data };
    if (!data || typeof data !== 'object') throw new ImportError('The JSON does not describe a diagram.');
    if (isNative(data) || (Number.isInteger(data.version) && data.version >= 1 && Array.isArray(data.nodes) && Array.isArray(data.edges))) {
      const { doc, warnings } = FD.sanitizeDoc(data);
      if (!doc.nodes.length && !doc.edges.length) {
        if (data.nodes.length) throw new ImportError('None of the shapes in this file could be read.', 'The file may be damaged.');
        throw new ImportError('The diagram is empty.');
      }
      return { kind: 'diagram', doc, warnings, source };
    }
    return fromGraph(data, source);
  }

  /** Map free-form shape names to library shapes. */
  function mapType(t, label) {
    const s = typeof t === 'string' ? t.trim() : '';
    if (s && Object.hasOwn(FD.SHAPES, s) && !FD.SHAPES[s].hidden) return s;
    const k = s.toLowerCase().replace(/[\s_-]+/g, '');
    const table = {
      start: 'terminator', end: 'terminator', stop: 'terminator', begin: 'terminator', terminal: 'terminator', terminator: 'terminator', startend: 'terminator',
      decision: 'decision', condition: 'decision', if: 'decision', choice: 'decision', gateway: 'decision', diamond: 'decision', question: 'decision',
      io: 'data', input: 'data', output: 'data', inputoutput: 'data', data: 'data', parallelogram: 'data',
      process: 'process', task: 'process', action: 'process', step: 'process', activity: 'process', box: 'process', rectangle: 'process', rect: 'process',
      database: 'database', db: 'database', storage: 'database', datastore: 'database',
      document: 'document', doc: 'document', file: 'document', subprocess: 'predefined', subroutine: 'predefined', function: 'predefined',
      circle: 'circle', ellipse: 'ellipse', oval: 'ellipse', note: 'note', comment: 'note', user: 'user', actor: 'actor', person: 'user',
      server: 'server', cloud: 'cloudIcon', delay: 'delay', wait: 'delay', manual: 'manualOp', display: 'display', hexagon: 'preparation',
    };
    if (Object.hasOwn(table, k)) return table[k];
    const l = String(label || '').trim();
    if (/^(start|begin|end|stop|finish|done)$/i.test(l)) return 'terminator';
    if (/\?$/.test(l)) return 'decision';
    return 'process';
  }

  const labelOf = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

  function fromGraph(data, source) {
    let rawNodes = pick(data, NODE_LISTS);
    let rawEdges = pick(data, EDGE_LISTS);
    if (rawNodes !== undefined && !Array.isArray(rawNodes)) {
      // allow { nodes: { id: {...} } }
      if (rawNodes && typeof rawNodes === 'object') rawNodes = Object.entries(rawNodes).map(([id, v]) => (v && typeof v === 'object' ? Object.assign({ id }, FD.safeCopy(v)) : { id, label: labelOf(v) || id }));
      else rawNodes = undefined;
    }
    if (rawEdges !== undefined && !Array.isArray(rawEdges)) rawEdges = undefined;
    if (!rawNodes && !rawEdges) {
      throw new ImportError('This JSON isn\'t in a format flowchart.dev can turn into a diagram.',
        'Expected a flowchart.dev file, or JSON with a "nodes" list and an "edges" (or "links") list.');
    }
    rawNodes = rawNodes || [];
    rawEdges = rawEdges || [];
    if (rawNodes.length > FD.LIMITS.nodes) throw new ImportError(`Too many shapes (${rawNodes.length}).`, `The limit is ${FD.LIMITS.nodes}.`);
    if (rawEdges.length > FD.LIMITS.edges) throw new ImportError(`Too many connectors (${rawEdges.length}).`, `The limit is ${FD.LIMITS.edges}.`);

    const warnings = [];
    const byKey = new Map();
    const nodes = [];
    let skipped = 0;
    const addNode = (key, n) => {
      const label = labelOf(pick(n, ['label', 'text', 'title', 'name', 'value', 'caption'])) || key;
      const type = mapType(pick(n, ['shape', 'type', 'kind', 'category']), label);
      const def = FD.SHAPES[type];
      const node = FD.fitNodeToText(store.makeNode(type, 0, 0, { text: label.slice(0, FD.LIMITS.text) }));
      const fill = pick(n, ['color', 'fill', 'background']);
      if (typeof fill === 'string') node.style.fill = fill; // validated by the sanitizer below
      const x = pick(n, ['x']), y = pick(n, ['y']);
      node._pos = isFinite(x) && isFinite(y) && x !== '' && y !== '' ? { x: +x, y: +y } : null;
      byKey.set(key, node);
      nodes.push(node);
      return node;
    };

    rawNodes.forEach((n, i) => {
      if (typeof n === 'string' || typeof n === 'number') { const k = String(n); if (!byKey.has(k)) addNode(k, { label: k }); return; }
      if (!n || typeof n !== 'object') { skipped++; return; }
      const key = labelOf(pick(n, ['id', 'key', 'name', 'label'])) || `#${i}`;
      if (byKey.has(key)) { skipped++; return; }
      addNode(key, n);
    });

    const edges = [];
    let dangling = 0;
    const endKey = (v) => (v && typeof v === 'object' ? labelOf(pick(v, ['id', 'key', 'name', 'node'])) : labelOf(v));
    for (const e of rawEdges) {
      if (!e || typeof e !== 'object') { dangling++; continue; }
      let s = endKey(pick(e, ['source', 'from', 'src', 'start', 'sourceId', 'parent']));
      let t = endKey(pick(e, ['target', 'to', 'dst', 'end', 'targetId', 'child']));
      if (!s || !t) { dangling++; continue; }
      // edges may introduce nodes only when no node list was given
      for (const k of [s, t]) if (!byKey.has(k) && !rawNodes.length) addNode(k, { label: k });
      if (!byKey.has(s) || !byKey.has(t)) { dangling++; continue; }
      edges.push({ s: byKey.get(s), t: byKey.get(t), label: labelOf(pick(e, ['label', 'text', 'name', 'condition', 'value'])).slice(0, FD.LIMITS.text) });
    }
    if (nodes.length > FD.LIMITS.nodes) throw new ImportError(`Too many shapes (${nodes.length}).`, `The limit is ${FD.LIMITS.nodes}.`);
    if (!nodes.length) throw new ImportError('No shapes were found in this JSON.', 'Each item in "nodes" needs at least an id or a label.');
    if (skipped) warnings.push(`${skipped} node(s) without a usable id were skipped.`);
    if (dangling) warnings.push(`${dangling} connection(s) pointing to unknown nodes were skipped.`);

    const dirRaw = String(pick(data, ['direction', 'rankdir', 'orientation']) || '').toUpperCase();
    const laidOut = FD.layoutGraph(nodes, edges, { TD: 'TB', TB: 'TB', BT: 'BT', LR: 'LR', RL: 'RL', HORIZONTAL: 'LR', VERTICAL: 'TB' }[dirRaw] || 'TB');
    if (laidOut) warnings.unshift('Positions weren\'t included, so the diagram was laid out automatically.');

    const edgeObjs = edges.map((e) => ({ s: e.s, t: e.t, edge: { id: FD.uid(), source: { node: e.s.id }, target: { node: e.t.id }, label: e.label, style: Object.assign({}, store.edgeDefaults) } }));
    if (laidOut) FD.assignPorts(edgeObjs.filter((e) => !e.s._pos || !e.t._pos), dirRaw ? ({ TD: 'TB', TB: 'TB', BT: 'BT', LR: 'LR', RL: 'RL', HORIZONTAL: 'LR', VERTICAL: 'TB' }[dirRaw] || 'TB') : 'TB');
    const raw = {
      version: FD.SCHEMA_VERSION,
      title: labelOf(pick(data, ['title', 'name', 'label'])) || 'Imported diagram',
      nodes: nodes.map((nd) => { const c = Object.assign({}, nd); delete c._pos; return c; }),
      edges: edgeObjs.map((e) => e.edge),
    };
    const res = FD.sanitizeDoc(raw);
    return { kind: 'diagram', doc: res.doc, warnings: warnings.concat(res.warnings), source: (source || 'JSON') + ' (nodes & edges)' };
  }

  /* ======================= pictures ======================= */
  function pictureResult(bytes, format, message, hint) {
    return { kind: 'picture', bytes, format, message, hint };
  }

  /** Decode and re-encode a picture through a canvas: strips metadata and anything that isn't pixels. */
  im.rasterizePicture = (res) => new Promise((resolve, reject) => {
    const blob = res.svgText ? new Blob([res.svgText], { type: 'image/svg+xml' }) : new Blob([res.bytes], { type: MIME[res.format] });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth || 300, h = img.naturalHeight || 150;
      if (w > MAX_SOURCE_SIDE || h > MAX_SOURCE_SIDE || w * h > MAX_SOURCE_PIXELS) {
        reject(new ImportError(`The image is too large (${w} × ${h} pixels).`, `Pictures can be at most ${MAX_SOURCE_PIXELS / 1e6} megapixels.`));
        return;
      }
      const k = Math.min(1, MAX_PICTURE_SIDE / Math.max(w, h));
      w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      let dataUrl;
      try {
        dataUrl = res.format === 'jpg' ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
      } catch (err) { reject(new ImportError('This picture could not be converted.')); return; }
      if (dataUrl.length > FD.LIMITS.imageBytes * 1.37) { reject(new ImportError('The picture is too large to insert.', 'Try a smaller image.')); return; }
      resolve({ dataUrl, w, h });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new ImportError('The picture could not be read. It may be damaged.')); };
    img.src = url;
  });

  async function insertPicture(res) {
    const pic = await im.rasterizePicture(res);
    const k = Math.min(1, 420 / pic.w, 320 / pic.h);
    const w = Math.max(20, Math.round(pic.w * k)), h = Math.max(20, Math.round(pic.h * k));
    const c = ed.viewportCenter();
    const nd = store.makeNode('image', c.x - w / 2, c.y - h / 2, { w, h, text: '', style: { src: pic.dataUrl } });
    store.addNode(nd);
    store.commit();
    ed.setSelection([nd.id]);
    FD.toast('Picture inserted');
  }

  /* ======================= applying a diagram ======================= */
  /** Add an imported diagram to the current one, centred in the view, with fresh ids. */
  function insertDiagram(doc) {
    const map = new Map();
    const nodes = doc.nodes.map((n) => { const c = FD.clone(n); c.id = FD.uid(); map.set(n.id, c.id); return c; });
    const edges = doc.edges.map((e) => {
      const c = FD.clone(e); c.id = FD.uid();
      for (const end of ['source', 'target']) if (c[end].node) c[end].node = map.get(c[end].node);
      return c;
    });
    const b = FD.diagramBounds({ nodes, edges }) || { x: 0, y: 0, w: 0, h: 0 };
    const at = ed.viewportCenter();
    let dx = at.x - (b.x + b.w / 2), dy = at.y - (b.y + b.h / 2);
    dx = Math.round(dx / 10) * 10; dy = Math.round(dy / 10) * 10;
    for (const n of nodes) { n.x += dx; n.y += dy; }
    for (const e of edges) for (const end of ['source', 'target']) if (!e[end].node) { e[end].x += dx; e[end].y += dy; }
    for (const n of nodes) store.addNode(n);
    for (const e of edges) store.addEdge(e);
    store.commit();
    ed.setSelection([...nodes.map((n) => n.id), ...edges.map((e) => e.id)]);
    FD.toast(`Imported ${nodes.length} shape${nodes.length === 1 ? '' : 's'}`);
  }

  function replaceDiagram(doc) {
    store.replaceDoc(doc);
    ed.setSelection([]);
    ed.fit();
    FD.app.syncTitle();
    FD.toast('Diagram imported — undo with ' + FD.modKey + 'Z');
  }

  /** File → Open: replace straight away when it is a diagram, otherwise explain in the dialog. */
  im.openFile = async (file) => {
    let res;
    try { res = await im.parseFile(file); } catch (err) { im.open({ error: err }); return; }
    if (res.kind !== 'diagram') { im.open({ result: res }); return; }
    if (store.doc.nodes.length && !confirm('Replace the current diagram with this file? (You can undo this.)')) return;
    replaceDiagram(res.doc);
    if (res.warnings.length) FD.toast(res.warnings[0]);
  };

  /* ======================= dialog ======================= */
  let modal = null;

  im.open = (preset = {}) => {
    if (modal) modal.close();
    modal = FD.ui.modal('Import', `
      <div class="import">
        <label class="dropzone" tabindex="0">
          <input type="file" accept="${im.ACCEPT}" hidden>
          ${FD.icon('upload', 22)}
          <span><b>Choose a file</b> or drop it here</span>
          <small>flowchart.dev JSON, PNG or SVG · Mermaid · draw.io · JSON with nodes &amp; edges · pictures (PNG, JPG, GIF, WebP) · up to ${fmtSize(MAX_FILE)}</small>
        </label>
        <div class="or"><span>or paste code</span></div>
        <textarea class="paste" spellcheck="false" placeholder="Paste Mermaid (flowchart TD …), flowchart.dev JSON, draw.io XML, an embed code or SVG…"></textarea>
        <div class="import-row"><button class="btn" data-act="parse-text">Import from text</button></div>
        <div class="import-result" aria-live="polite"></div>
        <p class="import-note">${FD.icon('shield', 14)} Files are read locally in your browser and never uploaded. Only diagram data is used — scripts, links and anything else are ignored.</p>
      </div>`, { onClose: () => { modal = null; } });

    const root = modal.el.querySelector('.import');
    const input = root.querySelector('input[type=file]');
    const zone = root.querySelector('.dropzone');
    const resultEl = root.querySelector('.import-result');
    let current = null;

    const show = (res) => {
      if (res.kind === 'diagram') {
        try { FD.checkRenderable(res.doc); } catch (e) { fail(new ImportError('This diagram can\'t be drawn, so it wasn\'t opened.')); return; }
      }
      current = res;
      try { renderResult(resultEl, res); } catch (e) { fail(e); }
    };
    const fail = (err) => {
      current = null;
      if (!(err instanceof ImportError)) err = new ImportError('Something went wrong while reading this file.', 'It may be damaged or in an unsupported format.');
      resultEl.innerHTML = `<div class="notice error">${FD.icon('alert', 16)}<div><b>${FD.esc(err.message)}</b>${err.hint ? `<span>${FD.esc(err.hint)}</span>` : ''}</div></div>`;
    };
    const handleFile = async (file) => {
      resultEl.innerHTML = '<div class="spinner"></div>';
      try { show(await im.parseFile(file)); } catch (err) { fail(err); }
    };

    input.addEventListener('change', () => { if (input.files[0]) handleFile(input.files[0]); input.value = ''; });
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault(); zone.classList.remove('over');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'parse-text') {
        try { show(await im.parseText(root.querySelector('.paste').value, '')); } catch (err) { fail(err); }
        return;
      }
      if (!current) return;
      try {
        if (act === 'add') { insertDiagram(current.doc); modal.close(); }
        if (act === 'replace') { replaceDiagram(current.doc); modal.close(); }
        if (act === 'picture') { b.disabled = true; await insertPicture(current); modal.close(); }
      } catch (err) { b.disabled = false; fail(err); }
    });

    if (preset.file) handleFile(preset.file);
    if (preset.result) show(preset.result);
    if (preset.error) fail(preset.error);
  };

  function renderResult(el, res) {
    if (res.kind === 'picture') {
      el.innerHTML = `<div class="notice warn">${FD.icon('alert', 16)}<div><b>${FD.esc(res.message)}</b><span>${FD.esc(res.hint)}</span></div></div>
        <div class="import-preview picture"></div>
        <div class="import-actions"><button class="btn primary" data-act="picture">${FD.icon('image', 16)} Insert as picture</button></div>`;
      // preview only through an <img>: images can't run scripts
      const img = new Image();
      img.alt = 'Picture preview';
      img.src = URL.createObjectURL(res.svgText ? new Blob([res.svgText], { type: 'image/svg+xml' }) : new Blob([res.bytes], { type: MIME[res.format] }));
      img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
      el.querySelector('.import-preview').appendChild(img);
      return;
    }
    const doc = res.doc;
    const b = FD.diagramBounds(doc);
    const pad = 20;
    // the document has been sanitized, so it is safe to render with the normal renderer
    const svg = b ? `<svg viewBox="${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}" preserveAspectRatio="xMidYMid meet"><defs>${FD.SHADOW_DEF}</defs>${FD.renderDiagram(doc, { export: true })}</svg>` : '';
    const empty = !store.doc.nodes.length && !store.doc.edges.length;
    el.innerHTML = `<div class="notice ok">${FD.icon('check', 16)}<div><b>Found ${doc.nodes.length} shape${doc.nodes.length === 1 ? '' : 's'} and ${doc.edges.length} connector${doc.edges.length === 1 ? '' : 's'}</b><span>“${FD.esc(doc.title)}” · from ${FD.esc(res.source)}</span></div></div>
      ${res.warnings.length ? `<ul class="import-warnings">${res.warnings.map((w) => `<li>${FD.esc(w)}</li>`).join('')}</ul>` : ''}
      <div class="import-preview">${svg}</div>
      <div class="import-actions">
        ${empty ? '' : '<button class="btn" data-act="add">Add to current diagram</button>'}
        <button class="btn primary" data-act="replace">${empty ? 'Open diagram' : 'Replace current diagram'}</button>
      </div>`;
  }
})();
