/* flowchart.dev — draw.io / diagrams.net import (.drawio, .xml, uncompressed or compressed).
 *
 * The XML is read with DOMParser (no scripts run, no external entities or images are
 * fetched); only geometry, labels as plain text and a whitelist of style keys are used,
 * and the result goes through the normal sanitizer.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const ImportError = FD.ImportError;
  const MAX_INFLATED = 20 * 1024 * 1024;

  const looksLike = (text) => /<mxfile[\s>]|<mxGraphModel[\s>]/i.test(String(text || '').slice(0, 4096)) || /<mxGraphModel[\s>]/i.test(String(text || ''));

  /** base64 → raw-deflate → (URI-encoded) XML, with a cap on the inflated size. */
  async function inflate(b64) {
    if (typeof DecompressionStream === 'undefined') throw new ImportError('This browser can\'t read compressed draw.io files.', 'In draw.io use File → Properties → uncheck "Compressed", then save again.');
    let bytes;
    try { bytes = FD.base64ToBytes(b64.replace(/\s+/g, '')); } catch (e) { throw new ImportError('The draw.io file is damaged.'); }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_INFLATED) { reader.cancel(); throw new ImportError('The draw.io diagram is too large once unpacked.'); }
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError('The draw.io file is damaged and couldn\'t be unpacked.');
    }
    const all = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    const text = new TextDecoder().decode(all);
    try { return decodeURIComponent(text); } catch (e) { return text; }
  }

  const xml = (text) => {
    const d = new DOMParser().parseFromString(text, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new ImportError('The draw.io file isn\'t valid XML.', 'It may be damaged or cut off.');
    return d;
  };

  const parseStyle = (s) => {
    const out = Object.create(null);
    String(s || '').split(';').forEach((part, i) => {
      if (!part) return;
      const k = part.indexOf('=');
      if (k === -1) { if (i === 0) out._shape = part.trim(); else out[part.trim()] = '1'; }
      else out[part.slice(0, k).trim()] = part.slice(k + 1).trim();
    });
    return out;
  };

  /** HTML label → plain text (DOMParser "text/html" never runs scripts). */
  function labelText(value, isHtml) {
    if (!value) return '';
    if (!isHtml && !/<[a-z]/i.test(value)) return value;
    const prepared = String(value).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|h\d)>/gi, '\n');
    const doc = new DOMParser().parseFromString(`<body>${prepared}</body>`, 'text/html');
    for (const x of doc.body.querySelectorAll('script, style, template, noscript')) x.remove();
    return (doc.body.textContent || '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  const SHAPE_MAP = FD.dict({
    ellipse: 'ellipse', rhombus: 'decision', triangle: 'triangle', text: 'text', label: 'rect', swimlane: 'laneV',
    cylinder: 'database', cylinder3: 'database', datastore: 'database', parallelogram: 'data', hexagon: 'hexagon',
    document: 'document', process: 'predefined', trapezoid: 'trapezoid', note: 'note', cloud: 'cloud', umlactor: 'actor',
    step: 'step', card: 'card', delay: 'delay', manualinput: 'manualInput', callout: 'callout', cube: 'cube', cross: 'plus',
    singlearrow: 'arrowRight', doublearrow: 'arrowDouble', star: 'star', pentagon: 'pentagon', octagon: 'octagon',
    'mxgraph.flowchart.terminator': 'terminator', 'mxgraph.flowchart.decision': 'decision', 'mxgraph.flowchart.process': 'process',
    'mxgraph.flowchart.data': 'data', 'mxgraph.flowchart.document': 'document', 'mxgraph.flowchart.multi-document': 'multidoc',
    'mxgraph.flowchart.predefined_process': 'predefined', 'mxgraph.flowchart.database': 'database', 'mxgraph.flowchart.manual_input': 'manualInput',
    'mxgraph.flowchart.manual_operation': 'manualOp', 'mxgraph.flowchart.preparation': 'preparation', 'mxgraph.flowchart.delay': 'delay',
    'mxgraph.flowchart.display': 'display', 'mxgraph.flowchart.on-page_reference': 'connectorCircle', 'mxgraph.flowchart.off-page_reference': 'offPage',
    'mxgraph.flowchart.stored_data': 'storedData', 'mxgraph.flowchart.internal_storage': 'internalStorage', 'mxgraph.flowchart.merge_or_storage': 'merge',
    'mxgraph.flowchart.extract_or_measurement': 'extract', 'mxgraph.flowchart.collate': 'collate', 'mxgraph.flowchart.sort': 'sort',
    'mxgraph.flowchart.or': 'or', 'mxgraph.flowchart.summing_function': 'summing', 'mxgraph.flowchart.loop_limit': 'loopLimit',
    'mxgraph.flowchart.start_1': 'terminator', 'mxgraph.flowchart.start_2': 'circle',
  });
  const ARROW = FD.dict({ none: 'none', classic: 'arrow', classicThin: 'arrow', block: 'arrow', blockThin: 'arrow', open: 'open', openThin: 'open',
    oval: 'circle', diamond: 'diamond', diamondThin: 'diamond', ERmandOne: 'arrow', ERmany: 'open' });

  function mapShape(st, w, h) {
    const shape = (st.shape || st._shape || '').trim();
    const key = shape.toLowerCase();
    if (SHAPE_MAP[shape] || SHAPE_MAP[key]) {
      const t = SHAPE_MAP[shape] || SHAPE_MAP[key];
      if (t === 'ellipse' && Math.abs(w - h) < 2) return 'circle';
      if (t === 'laneV' && st.horizontal === '0') return 'laneH';
      return t;
    }
    if (key === 'group') return null;
    if (key.startsWith('mxgraph.')) return 'rect';
    return st.rounded === '1' ? 'rounded' : 'rect';
  }

  const color = (v) => (v === 'none' ? 'none' : /^#[0-9a-f]{3,8}$/i.test(v || '') ? v : undefined);

  /** Parse draw.io text into a sanitized { doc, warnings }. */
  async function parse(text) {
    let root = xml(text);
    let model = root.getElementsByTagName('mxGraphModel')[0];
    const pages = root.getElementsByTagName('diagram');
    let title = pages.length ? pages[0].getAttribute('name') : '';
    if (!model && pages.length) {
      const packed = (pages[0].textContent || '').trim();
      if (!packed) throw new ImportError('The draw.io file has no diagram in it.');
      root = xml(await inflate(packed));
      model = root.getElementsByTagName('mxGraphModel')[0];
    }
    if (!model) throw new ImportError('No draw.io diagram was found in this file.');
    const warnings = [];
    if (pages.length > 1) warnings.push(`This draw.io file has ${pages.length} pages; only the first ("${title || 'Page 1'}") was imported.`);

    // cells may be wrapped in <object>/<UserObject> that carry the id and label
    const cells = [];
    for (const el of model.getElementsByTagName('mxCell')) {
      const wrap = el.parentNode && /^(object|UserObject)$/.test(el.parentNode.nodeName) ? el.parentNode : null;
      cells.push({
        el, id: (wrap || el).getAttribute('id') || '',
        value: wrap ? wrap.getAttribute('label') || '' : el.getAttribute('value') || '',
        style: parseStyle(el.getAttribute('style')), parent: el.getAttribute('parent') || '',
        vertex: el.getAttribute('vertex') === '1', edge: el.getAttribute('edge') === '1',
        source: el.getAttribute('source') || '', target: el.getAttribute('target') || '',
        geo: el.getElementsByTagName('mxGeometry')[0] || null,
      });
      if (cells.length > FD.LIMITS.nodes + FD.LIMITS.edges) throw new ImportError('This draw.io diagram is too large.');
    }
    const byId = new Map(cells.map((c) => [c.id, c]));
    const num = (el, a, d = 0) => { const v = parseFloat(el && el.getAttribute(a)); return isFinite(v) ? v : d; };
    // absolute position: geometry is relative to a vertex/group parent
    const absCache = new Map();
    const abs = (c, depth = 0) => {
      if (absCache.has(c.id)) return absCache.get(c.id);
      let x = num(c.geo, 'x'), y = num(c.geo, 'y');
      const p = byId.get(c.parent);
      if (p && p.vertex && depth < 50) { const pp = abs(p, depth + 1); x += pp.x; y += pp.y; }
      const r = { x, y };
      absCache.set(c.id, r);
      return r;
    };

    const nodes = [], edges = [];
    let images = 0, unknown = 0;
    for (const c of cells) {
      if (!c.vertex || !c.geo) continue;
      const st = c.style;
      const parent = byId.get(c.parent);
      if (parent && parent.edge) { // edge label cell
        const lbl = labelText(c.value, st.html === '1');
        if (lbl && !parent.value) parent.value = lbl;
        continue;
      }
      const w = num(c.geo, 'width', 120), h = num(c.geo, 'height', 60);
      if ((st._shape || st.shape) === 'image' || st.image) { images++; continue; }
      const type = mapShape(st, w, h);
      if (!type) continue; // groups only offset their children
      if (type === 'rect' && (st.shape || '').startsWith('mxgraph.')) unknown++;
      const p = abs(c);
      const style = {};
      const fill = color(st.fillColor), stroke = color(st.strokeColor), font = color(st.fontColor);
      if (fill !== undefined) style.fill = fill;
      else if (type === 'text') style.fill = 'none';
      if (stroke !== undefined) style.stroke = stroke;
      else if (type !== 'text') style.stroke = '#000000';
      if (font && font !== 'none') style.fontColor = font;
      if (isFinite(+st.strokeWidth) && st.strokeWidth !== '') style.strokeWidth = FD.clamp(+st.strokeWidth, 0.25, 20);
      if (st.dashed === '1') style.dash = st.dashPattern && /^1 /.test(st.dashPattern) ? 'dotted' : 'dashed';
      if (isFinite(+st.fontSize) && st.fontSize !== '') style.fontSize = FD.clamp(+st.fontSize, 6, 96);
      const fs = +st.fontStyle || 0;
      if (fs & 1) style.bold = true;
      if (fs & 2) style.italic = true;
      if (fs & 4) style.underline = true;
      if (['left', 'center', 'right'].includes(st.align)) style.align = st.align;
      if (['top', 'middle', 'bottom'].includes(st.verticalAlign)) style.valign = st.verticalAlign;
      if (isFinite(+st.opacity) && st.opacity !== '') style.opacity = FD.clamp(+st.opacity / 100, 0.05, 1);
      if (st.shadow === '1') style.shadow = true;
      nodes.push({ id: c.id, type, x: p.x, y: p.y, w, h, rotation: +st.rotation || 0, text: labelText(c.value, st.html === '1'), style });
    }

    for (const c of cells) {
      if (!c.edge) continue;
      const st = c.style;
      const end = (id, pointName) => {
        if (id && nodes.some((n) => n.id === id)) return { node: id };
        const pt = c.geo && [...c.geo.getElementsByTagName('mxPoint')].find((m) => m.getAttribute('as') === pointName);
        if (!pt) return null;
        const o = byId.get(c.parent) && byId.get(c.parent).vertex ? abs(byId.get(c.parent)) : { x: 0, y: 0 };
        return { x: num(pt, 'x') + o.x, y: num(pt, 'y') + o.y };
      };
      const source = end(c.source, 'sourcePoint'), target = end(c.target, 'targetPoint');
      if (!source || !target) continue;
      const style = {
        route: st.edgeStyle && /orthogonal|elbow|isometric|entityRelation/i.test(st.edgeStyle) ? 'orthogonal' : st.curved === '1' ? 'curved' : 'straight',
        rounded: st.rounded !== '0',
        endArrow: ARROW[st.endArrow] || (st.endArrow ? 'arrow' : 'arrow'),
        startArrow: ARROW[st.startArrow] || 'none',
      };
      if (st.endArrow === 'none') style.endArrow = 'none';
      const stroke = color(st.strokeColor);
      if (stroke && stroke !== 'none') style.stroke = stroke;
      if (isFinite(+st.strokeWidth) && st.strokeWidth !== '') style.strokeWidth = FD.clamp(+st.strokeWidth, 0.25, 20);
      if (st.dashed === '1') style.dash = 'dashed';
      const font = color(st.fontColor);
      if (font && font !== 'none') style.fontColor = font;
      edges.push({ id: c.id, source, target, label: labelText(c.value, st.html === '1'), style });
    }

    if (!nodes.length && !edges.length) throw new ImportError('The draw.io diagram is empty.');
    if (images) warnings.push(`${images} image(s) weren't imported — pictures from other sites are never downloaded.`);
    if (unknown) warnings.push(`${unknown} draw.io shape(s) without a flowchart.dev equivalent were drawn as rectangles.`);

    // containers to the back so their contents stay visible
    nodes.sort((a, b) => (FD.shapeDef(b.type).container ? 1 : 0) - (FD.shapeDef(a.type).container ? 1 : 0));
    const res = FD.sanitizeDoc({ version: FD.SCHEMA_VERSION, title: title || 'draw.io diagram', nodes, edges });
    return { doc: res.doc, warnings: warnings.concat(res.warnings) };
  }

  FD.drawio = { looksLike, parse };
})();
