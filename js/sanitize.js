/* flowchart.dev — strict validation of diagram data from any outside source
 * (files, pasted code, localStorage). Everything that ends up in the SVG markup
 * is checked against a whitelist here, so crafted files cannot inject markup
 * or script through style values, ids or shape types.
 */
(function () {
  'use strict';
  const FD = window.FD;

  const LIMITS = (FD.LIMITS = {
    nodes: 5000,
    edges: 10000,
    text: 10000,
    title: 200,
    coord: 1e6,
    size: 1e5,
    imageBytes: 8 * 1024 * 1024,
    mermaid: 512 * 1024,
  });

  /** Current document schema. Bump it and add a step to MIGRATIONS whenever the format changes. */
  const SCHEMA_VERSION = (FD.SCHEMA_VERSION = 3);
  const MAX_DEPTH = 64;
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  class ImportError extends Error {
    constructor(message, hint) { super(message); this.hint = hint; this.name = 'ImportError'; }
  }
  FD.ImportError = ImportError;

  /**
   * JSON.parse for untrusted text: rejects absurd nesting before parsing (so a crafted file
   * can't exhaust the stack) and drops prototype-polluting keys from every object.
   */
  FD.parseJSON = (text, { maxDepth = MAX_DEPTH } = {}) => {
    const src = String(text);
    let depth = 0, inStr = false;
    for (let i = 0; i < src.length; i++) {
      const c = src.charCodeAt(i);
      if (inStr) {
        if (c === 92) i++; // backslash: skip escaped char
        else if (c === 34) inStr = false;
      } else if (c === 34) inStr = true;
      else if (c === 123 || c === 91) { if (++depth > maxDepth) throw new ImportError('The JSON is nested too deeply to be a diagram.', `The limit is ${maxDepth} levels.`); }
      else if (c === 125 || c === 93) depth--;
    }
    try {
      return JSON.parse(src, (key, value) => (FORBIDDEN_KEYS.has(key) ? undefined : value));
    } catch (err) {
      throw new ImportError('The JSON is not valid.', String(err.message || '').replace(/^JSON\.parse: /, ''));
    }
  };

  /** Plain own-property copy that never touches prototypes. */
  FD.safeCopy = (obj) => {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const k of Object.keys(obj)) if (!FORBIDDEN_KEYS.has(k)) out[k] = obj[k];
    return out;
  };

  /**
   * Schema migrations. Each step receives a (shallow-copied) raw document of version N and
   * returns it as version N + 1. Steps must be deterministic and must never throw for
   * well-formed old files; the sanitizer validates the result afterwards.
   */
  const MIGRATIONS = (FD.MIGRATIONS = {
    // v1 (the original flowchart.dev) and unversioned files: same node/edge shape, no settings
    1: (d) => Object.assign(d, { settings: d.settings || {} }),
    // v2 → v3: rotation and picture nodes were added; nothing to convert, defaults apply
    2: (d) => d,
  });

  /** Bring a raw document up to SCHEMA_VERSION. Returns { raw, newer }. */
  FD.migrateDoc = (input) => {
    let d = FD.safeCopy(input);
    let v = Number.isInteger(d.version) && d.version > 0 ? d.version : 1;
    const newer = v > SCHEMA_VERSION;
    while (v < SCHEMA_VERSION) { d = (Object.hasOwn(MIGRATIONS, v) ? MIGRATIONS[v](d) : null) || d; v++; }
    d.version = SCHEMA_VERSION;
    return { raw: d, newer };
  };

  const NAMED = /^[a-z]{3,20}$/i;
  const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const FUNC = /^(?:rgb|rgba|hsl|hsla)\(\s*[\d.]+%?\s*(?:,\s*[\d.]+%?\s*){2}(?:,\s*[\d.]+%?\s*)?\)$/i;
  const ID = /^[A-Za-z0-9_-]{1,64}$/;
  const IMAGE_URI = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  // Mermaid ids of shapes / links: letters, digits, _ and inner - or .
  // (subgraph ids can be any word: `subgraph "**Two**"` has the id **Two**)
  const MID = /^[^\s"'`<>()[\]{}|;:&]{1,64}$/u;
  const isMid = (v) => typeof v === 'string' && MID.test(v);
  const isColor = (v) => typeof v === 'string' && (HEX.test(v) || FUNC.test(v) || NAMED.test(v));
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;

  // eslint-disable-next-line no-control-regex
  const cleanText = (s, max) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n?/g, '\n').slice(0, max);

  const oneOf = (list) => (v) => list.includes(v);
  const NODE_STYLE = {
    fill: (v) => v === 'none' || isColor(v),
    stroke: (v) => v === 'none' || isColor(v),
    strokeWidth: (v) => num(v, 0, 50),
    dash: oneOf(['solid', 'dashed', 'dotted']),
    opacity: (v) => num(v, 0.05, 1),
    shadow: (v) => typeof v === 'boolean',
    fontSize: (v) => num(v, 4, 200),
    fontColor: isColor,
    bold: (v) => typeof v === 'boolean',
    italic: (v) => typeof v === 'boolean',
    underline: (v) => typeof v === 'boolean',
    align: oneOf(['left', 'center', 'right']),
    valign: oneOf(['top', 'middle', 'bottom']),
    src: (v) => typeof v === 'string' && v.length <= LIMITS.imageBytes * 1.4 && IMAGE_URI.test(v),
  };
  const EDGE_STYLE = {
    stroke: isColor,
    strokeWidth: (v) => num(v, 0.25, 50),
    dash: oneOf(['solid', 'dashed', 'dotted']),
    route: oneOf(['straight', 'orthogonal', 'curved']),
    rounded: (v) => typeof v === 'boolean',
    startArrow: (v) => FD.ARROWS.some((a) => a.id === v),
    endArrow: (v) => FD.ARROWS.some((a) => a.id === v),
    fontSize: (v) => num(v, 4, 200),
    fontColor: isColor,
    opacity: (v) => num(v, 0.05, 1),
    bold: (v) => typeof v === 'boolean',
    italic: (v) => typeof v === 'boolean',
  };

  /** Copy only whitelisted, valid style values on top of the defaults. */
  function cleanStyle(raw, base, rules, warn) {
    const out = Object.assign({}, base);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const key of Object.keys(raw)) {
      if (!Object.prototype.hasOwnProperty.call(rules, key)) continue; // unknown keys (incl. __proto__) dropped
      if (rules[key](raw[key])) out[key] = raw[key];
      else warn('invalid style');
    }
    return out;
  }

  /**
   * Validate a flowchart.dev document. Returns { doc, warnings } or throws
   * ImportError when the data is not a diagram at all.
   */
  FD.sanitizeDoc = (raw, { strict = true, trusted = false } = {}) => {
    const counts = new Map();
    const warn = (what) => counts.set(what, (counts.get(what) || 0) + 1);

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ImportError('The file does not contain a diagram.');
    const migrated = FD.migrateDoc(raw);
    raw = migrated.raw;
    if (strict && !Array.isArray(raw.nodes)) throw new ImportError('This JSON is not a flowchart.dev diagram.', 'Expected a "nodes" list.');
    if (strict && raw.edges !== undefined && !Array.isArray(raw.edges)) throw new ImportError('This JSON is not a flowchart.dev diagram.', '"edges" must be a list.');
    const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
    const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
    // `trusted` (this browser's own autosave) skips the count limits: refusing to open the
    // user's own diagram would be worse than a slow one.
    if (!trusted && rawNodes.length > LIMITS.nodes) throw new ImportError(`The diagram has too many shapes (${rawNodes.length}).`, `The limit is ${LIMITS.nodes}.`);
    if (!trusted && rawEdges.length > LIMITS.edges) throw new ImportError(`The diagram has too many connectors (${rawEdges.length}).`, `The limit is ${LIMITS.edges}.`);

    const doc = {
      version: SCHEMA_VERSION,
      title: typeof raw.title === 'string' && raw.title.trim() ? cleanText(raw.title, LIMITS.title).replace(/\n/g, ' ') : 'Untitled diagram',
      nodes: [], edges: [],
      settings: { grid: true, snap: true, background: '#ffffff' },
    };
    // The Mermaid code the diagram was last written as (kept so comments, ids and style lines survive).
    if (typeof raw.mermaid === 'string' && raw.mermaid.length <= LIMITS.mermaid) doc.mermaid = cleanText(raw.mermaid, LIMITS.mermaid);
    const s = raw.settings;
    if (s && typeof s === 'object') {
      if (typeof s.grid === 'boolean') doc.settings.grid = s.grid;
      if (typeof s.snap === 'boolean') doc.settings.snap = s.snap;
      if (isColor(s.background)) doc.settings.background = s.background;
    }

    const idMap = new Map();
    const used = new Set();
    for (const n of rawNodes) {
      if (!n || typeof n !== 'object') { warn('skipped shape'); continue; }
      const x = +n.x, y = +n.y;
      if (!num(x, -LIMITS.coord, LIMITS.coord) || !num(y, -LIMITS.coord, LIMITS.coord)) { warn('skipped shape'); continue; }
      const def = Object.hasOwn(FD.SHAPES, n.type) ? FD.SHAPES[n.type] : null;
      if (!def) warn('unknown shape type');
      const d = def || FD.SHAPES.rect;
      let id = typeof n.id === 'string' || typeof n.id === 'number' ? String(n.id) : '';
      const orig = id;
      if (!ID.test(id) || used.has(id)) id = FD.uid();
      used.add(id);
      if (orig && !idMap.has(orig)) idMap.set(orig, id);
      const w = num(+n.w, 1, LIMITS.size) ? Math.max(10, +n.w) : d.w;
      const h = num(+n.h, 1, LIMITS.size) ? Math.max(10, +n.h) : d.h;
      const rot = num(+n.rotation, -3600, 3600) ? ((+n.rotation % 360) + 360) % 360 : 0;
      const node = {
        id, type: d.id, x, y, w, h, rotation: rot,
        text: typeof n.text === 'string' ? cleanText(n.text, LIMITS.text) : '',
        style: cleanStyle(n.style, Object.assign({}, FD.DEFAULT_STYLE, d.style || {}), NODE_STYLE, warn),
      };
      if (isMid(n.mid)) node.mid = n.mid;
      if (d.id === 'image' && !node.style.src) { warn('skipped shape'); continue; }
      doc.nodes.push(node);
    }

    const end = (e) => {
      if (!e || typeof e !== 'object') return null;
      if (e.node !== undefined && e.node !== null) {
        const id = idMap.get(String(e.node));
        return id ? { node: id, port: Object.hasOwn(FD.PORTS, e.port) ? e.port : null } : null;
      }
      const x = +e.x, y = +e.y;
      return num(x, -LIMITS.coord, LIMITS.coord) && num(y, -LIMITS.coord, LIMITS.coord) ? { x, y } : null;
    };
    const edgeIds = new Set();
    for (const e of rawEdges) {
      if (!e || typeof e !== 'object') { warn('skipped connector'); continue; }
      const source = end(e.source), target = end(e.target);
      if (!source || !target) { warn('skipped connector'); continue; }
      let id = typeof e.id === 'string' ? e.id : '';
      if (!ID.test(id) || used.has(id) || edgeIds.has(id)) id = FD.uid();
      edgeIds.add(id);
      const edge = {
        id, source, target,
        label: typeof e.label === 'string' ? cleanText(e.label, LIMITS.text) : '',
        style: cleanStyle(e.style, FD.DEFAULT_EDGE_STYLE, EDGE_STYLE, warn),
      };
      if (isMid(e.mid)) edge.mid = e.mid;
      doc.edges.push(edge);
    }

    const warnings = [];
    if (migrated.newer) warnings.push('This diagram was made with a newer version of flowchart.dev; anything this version doesn\'t understand was left out.');
    if (counts.get('skipped shape')) warnings.push(`${counts.get('skipped shape')} invalid shape(s) were skipped.`);
    if (counts.get('skipped connector')) warnings.push(`${counts.get('skipped connector')} connector(s) with missing or invalid ends were skipped.`);
    if (counts.get('unknown shape type')) warnings.push(`${counts.get('unknown shape type')} shape(s) of an unknown type were drawn as rectangles.`);
    if (counts.get('invalid style')) warnings.push(`${counts.get('invalid style')} unsafe or invalid style value(s) were reset to defaults.`);
    return { doc, warnings };
  };
})();
