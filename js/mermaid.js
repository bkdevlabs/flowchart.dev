/* flowchart.dev — Mermaid flowchart ⇄ diagram.
 *
 * parse():     Mermaid `flowchart` / `graph` text → plain graph (no code is executed;
 *              `click` callbacks/links, styles and classes are ignored on purpose).
 * toDoc():     graph → sanitized diagram, laid out automatically (optionally keeping the
 *              positions/styles of nodes that already exist, for the code drawer).
 * stringify(): diagram → Mermaid text.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const ImportError = FD.ImportError;

  const MAX_TEXT = 512 * 1024;
  const MAX_STATEMENTS = 20000;

  /* ---------- shapes ---------- */
  // [open, close, type] — longest openers first
  const SHAPES = [
    ['(((', ')))', 'circle'], ['((', '))', 'circle'], ['([', '])', 'terminator'], ['[[', ']]', 'predefined'],
    ['[(', ')]', 'database'], ['{{', '}}', 'preparation'], ['[/', '/]', 'data'], ['[\\', '\\]', 'data'],
    ['[/', '\\]', 'trapezoid'], ['[\\', '/]', 'manualOp'], ['>', ']', 'offPage'], ['{', '}', 'decision'],
    ['(', ')', 'rounded'], ['[', ']', 'process'],
  ];
  // new-style `A@{ shape: ... }` names
  const NAMED_SHAPES = {
    rect: 'process', rectangle: 'process', proc: 'process', process: 'process', rounded: 'rounded', event: 'rounded',
    stadium: 'terminator', pill: 'terminator', terminal: 'terminator', start: 'circle', stop: 'circle', circle: 'circle', circ: 'circle',
    diamond: 'decision', diam: 'decision', decision: 'decision', question: 'decision', hex: 'preparation', hexagon: 'preparation', prepare: 'preparation',
    cyl: 'database', cylinder: 'database', database: 'database', db: 'database', doc: 'document', document: 'document', docs: 'multidoc', documents: 'multidoc',
    lean_r: 'data', 'lean-r': 'data', 'in-out': 'data', lean_l: 'data', 'lean-l': 'data', 'out-in': 'data', trap_b: 'trapezoid', 'trap-b': 'trapezoid', trap_t: 'manualOp', 'trap-t': 'manualOp',
    subproc: 'predefined', subprocess: 'predefined', 'fr-rect': 'predefined', delay: 'delay', 'half-rounded-rectangle': 'delay', notch_rect: 'card', card: 'card',
    sl_rect: 'manualInput', 'sl-rect': 'manualInput', 'manual-input': 'manualInput', comment: 'note', brace: 'note', text: 'text', cloud: 'cloud', 'h-cyl': 'storedData',
    tri: 'triangle', triangle: 'triangle', flag: 'offPage', display: 'display', curv_trap: 'display', 'curv-trap': 'display', 'lin-cyl': 'database', fork: 'process', bolt: 'process',
  };
  // which Mermaid syntax each library shape is written as
  const TOKEN_OF = {
    process: ['[', ']'], rect: ['[', ']'], square: ['[', ']'], rounded: ['(', ')'], terminator: ['([', '])'], circle: ['((', '))'],
    initialState: ['((', '))'], finalState: ['(((', ')))'], connectorCircle: ['((', '))'], ellipse: ['((', '))'],
    predefined: ['[[', ']]'], database: ['[(', ')]'], cylinder: ['[(', ')]'], db: ['[(', ')]'], storedData: ['[(', ')]'],
    preparation: ['{{', '}}'], hexagon: ['{{', '}}'], data: ['[/', '/]'], parallelogram: ['[/', '/]'],
    trapezoid: ['[/', '\\]'], manualOp: ['[\\', '/]'], offPage: ['>', ']'], decision: ['{', '}'], diamond: ['{', '}'],
  };
  const tokenFor = (type) => (TOKEN_OF[type] || ['[', ']']).join('');

  const DIRECTIONS = { TB: 'TB', TD: 'TB', BT: 'BT', LR: 'LR', RL: 'RL' };

  /* ---------- text helpers ---------- */
  const ENTITIES = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', '#': '#' };
  function cleanLabel(s) {
    let t = String(s).trim();
    if (/^".*"$/s.test(t)) t = t.slice(1, -1);
    const md = /^`.*`$/s.test(t);
    if (md) t = t.slice(1, -1); // markdown strings: keep the text
    t = t.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n');
    t = t.replace(/<\/?[a-z][^<>]{0,200}>/gi, ''); // any other HTML tag: text only
    t = t.replace(/#(\d{1,6});/g, (m, d) => { const c = +d; return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ''; });
    t = t.replace(/#([a-z]{2,6});/gi, (m, n) => (ENTITIES[n.toLowerCase()] !== undefined ? ENTITIES[n.toLowerCase()] : m));
    t = t.replace(/&(quot|amp|lt|gt|apos|nbsp);/gi, (m, n) => ENTITIES[n.toLowerCase()]);
    t = t.replace(/\bfa[kbrs]?:fa-[\w-]+\s*/g, ''); // Font Awesome icon names
    if (md) t = t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|[^*])\*([^*]+)\*/g, '$1$2');
    return t.split('\n').map((l) => l.trim()).join('\n').trim().slice(0, FD.LIMITS.text);
  }

  /** Does this text look like a Mermaid flowchart? */
  const HEADER = /^\s*(?:%%\{[\s\S]*?\}%%\s*)?(?:---[\s\S]*?---\s*)?(?:%%[^\n]*\n\s*)*(flowchart|graph)(?:[ \t]+(TB|TD|BT|LR|RL))?[ \t]*(?:;|\r?\n|$)/i;
  const OTHER_DIAGRAM = /^\s*(sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4\w*|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|architecture(?:-beta)?|kanban)\b/i;

  const stripFences = (text) => {
    const m = /```\s*mermaid\s*\n([\s\S]*?)```/i.exec(text);
    return (m ? m[1] : text).replace(/^\uFEFF/, '');
  };

  /* ---------- statement splitting ---------- */
  function statements(body) {
    const out = [];
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.replace(/^\s*%%.*$/, '');
      let cur = '', quote = false, depth = 0;
      for (const ch of line) {
        if (ch === '"') quote = !quote;
        if (!quote) {
          if ('[({'.includes(ch)) depth++;
          else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
        }
        if (ch === ';' && !quote && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      if (out.length > MAX_STATEMENTS) throw new ImportError('This Mermaid diagram is too large.', `The limit is ${MAX_STATEMENTS} statements.`);
    }
    return out;
  }

  /* ---------- statement parsing ---------- */
  const ID_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_.]*/u;

  function Parser(src) { this.s = src; this.i = 0; }
  Parser.prototype.ws = function () { while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++; };
  Parser.prototype.rest = function () { return this.s.slice(this.i); };
  Parser.prototype.eof = function () { this.ws(); return this.i >= this.s.length; };

  /** Read up to the closing token, honouring "quoted" labels. */
  Parser.prototype.until = function (close) {
    const s = this.s;
    let j = this.i;
    while (j < s.length && /\s/.test(s[j])) j++;
    if (s[j] === '"') {
      const end = s.indexOf('"', j + 1);
      if (end !== -1) {
        let k = end + 1;
        while (k < s.length && /\s/.test(s[k])) k++;
        if (s.startsWith(close, k)) { const label = s.slice(j, end + 1); this.i = k + close.length; return label; }
      }
    }
    const end = s.indexOf(close, this.i);
    if (end === -1) return null;
    const label = s.slice(this.i, end);
    this.i = end + close.length;
    return label;
  };

  Parser.prototype.node = function () {
    this.ws();
    const m = ID_RE.exec(this.rest());
    if (!m) return null;
    const id = m[0];
    this.i += id.length;
    const node = { id, label: null, type: null, token: null };
    // new syntax: A@{ shape: diamond, label: "Text" }
    if (this.s.startsWith('@{', this.i)) {
      let end = this.i + 2, q = false;
      while (end < this.s.length && (q || this.s[end] !== '}')) { if (this.s[end] === '"') q = !q; end++; }
      if (end < this.s.length) {
        const body = this.s.slice(this.i + 2, end);
        this.i = end + 1;
        const shape = /shape\s*:\s*"?([\w-]+)"?/i.exec(body);
        const label = /label\s*:\s*("(?:[^"\\]|\\.)*"|[^,}]+)/i.exec(body);
        if (shape) { node.type = NAMED_SHAPES[shape[1].toLowerCase()] || 'process'; node.token = tokenFor(node.type); }
        if (label) node.label = cleanLabel(label[1]);
      }
    } else {
      for (const [open, close, type] of SHAPES) {
        if (!this.s.startsWith(open, this.i)) continue;
        const save = this.i;
        this.i += open.length;
        const label = this.until(close);
        if (label === null) { this.i = save; continue; }
        node.label = cleanLabel(label);
        node.type = type;
        node.token = open + close;
        break;
      }
    }
    const cls = /^:::[\w-]+/.exec(this.rest());
    if (cls) this.i += cls[0].length;
    return node;
  };

  Parser.prototype.group = function () {
    const list = [];
    const first = this.node();
    if (!first) return null;
    list.push(first);
    for (;;) {
      const save = this.i;
      this.ws();
      if (this.s[this.i] !== '&') { this.i = save; break; }
      this.i++;
      const n = this.node();
      if (!n) throw new ImportError('A Mermaid line has "&" without a node after it.');
      list.push(n);
    }
    return list;
  };

  const LINKS = [
    // inline text forms first:  A -- text --> B,  A -. text .-> B,  A == text ==> B
    { re: /^([<xo])?--(?![->])\s*(.+?)\s*(-{2,})([>xo])?(?![\p{L}\p{N}_])/u, dash: 'solid', w: 1 },
    { re: /^([<xo])?-\.(?![-.>])\s*(.+?)\s*\.-+([>xo])?/u, dash: 'dashed', w: 1, text: 2, end: 3 },
    { re: /^([<xo])?==(?![=>])\s*(.+?)\s*(={2,})([>xo])?(?![\p{L}\p{N}_])/u, dash: 'solid', w: 2.5 },
    // plain arrows:  --> --- -.-> -.- ==> === <--> --o --x ~~~
    { re: /^([<xo](?=[-=]))?(-{2,}|-\.+-|={2,}|~{3,})(>|[xo](?![\p{L}\p{N}_]))?/u, plain: true },
  ];

  Parser.prototype.link = function () {
    this.ws();
    const rest = this.rest();
    for (const L of LINKS) {
      const m = L.re.exec(rest);
      if (!m) continue;
      this.i += m[0].length;
      let label = '', start, endMark, body, dash = L.dash, width = L.w;
      if (L.plain) {
        [, start, body, endMark] = m;
        dash = body.includes('.') ? 'dashed' : 'solid';
        width = body[0] === '=' ? 2.5 : 1;
        if (body[0] === '~') return { invisible: true };
      } else if (L.text) { start = m[1]; label = m[2]; endMark = m[3]; }
      else { start = m[1]; label = m[2]; endMark = m[4]; }
      // optional |label|
      const pipe = /^\s*\|([^|]*)\|/.exec(this.rest());
      if (pipe) { label = pipe[1]; this.i += pipe[0].length; }
      const head = (c) => (c === '>' || c === '<' ? 'arrow' : c === 'o' ? 'circle' : c === 'x' ? 'open' : 'none');
      return { label: cleanLabel(label), dash, width, endArrow: head(endMark), startArrow: start ? head(start) : 'none' };
    }
    return null;
  };

  /**
   * Parse Mermaid flowchart text into
   * { direction, nodes: [{id,label,type,token}], edges: [{from,to,label,...}], groups: [{id,title,members,parent}], ignored }
   */
  function parse(input) {
    if (typeof input !== 'string') throw new ImportError('Mermaid input must be text.');
    if (input.length > MAX_TEXT) throw new ImportError('This Mermaid diagram is too large.', `The limit is ${MAX_TEXT / 1024} KB.`);
    const text = stripFences(input);
    const head = HEADER.exec(text);
    if (!head) {
      const other = OTHER_DIAGRAM.exec(text.replace(/^\s*(%%[^\n]*\n\s*)*/, ''));
      if (other) throw new ImportError(`Mermaid ${other[1]} diagrams can't be imported.`, 'Only Mermaid flowcharts ("flowchart TD" / "graph LR") can be turned into an editable diagram.');
      throw new ImportError('This isn\'t a Mermaid flowchart.', 'It should start with "flowchart TD" or "graph LR".');
    }
    const direction = DIRECTIONS[(head[2] || 'TB').toUpperCase()];
    const body = text.slice(head.index + head[0].length);
    const nodes = new Map();
    const edges = [];
    const groups = [];
    const stack = [];
    const ignored = { click: 0, style: 0 };
    const errors = [];

    const touch = (n) => {
      let cur = nodes.get(n.id);
      if (!cur) {
        if (nodes.size >= FD.LIMITS.nodes) throw new ImportError('This Mermaid diagram has too many nodes.', `The limit is ${FD.LIMITS.nodes}.`);
        cur = { id: n.id, label: null, type: null, token: null, group: null };
        nodes.set(n.id, cur);
      }
      if (n.label !== null) cur.label = n.label;
      if (n.type) { cur.type = n.type; cur.token = n.token; }
      if (stack.length && !cur.group && !groups.some((g) => g.id === n.id)) { cur.group = stack[stack.length - 1]; cur.group.members.push(n.id); }
      return cur;
    };

    statements(body).forEach((st, lineNo) => {
      let m;
      if ((m = /^subgraph\b\s*(.*)$/i.exec(st))) {
        const spec = m[1].trim();
        let id, title;
        const br = /^([\p{L}\p{N}_.-]+)\s*\[(.*)\]$/u.exec(spec);
        if (br) { id = br[1]; title = cleanLabel(br[2]); }
        else if (/^".*"$/.test(spec)) { title = cleanLabel(spec); id = 'subgraph' + (groups.length + 1); }
        else if (/^[\p{L}\p{N}_.-]+$/u.test(spec)) { id = spec; title = spec; }
        else { title = cleanLabel(spec) || 'Group'; id = 'subgraph' + (groups.length + 1); }
        const g = { id, title, members: [], parent: stack[stack.length - 1] || null };
        if (g.parent) g.parent.members.push(id);
        groups.push(g);
        stack.push(g);
        return;
      }
      if (/^end$/i.test(st)) { stack.pop(); return; }
      if (/^direction\s+\w+$/i.test(st)) return;
      if (/^click\b/i.test(st)) { ignored.click++; return; }
      if (/^(classDef|class|style|linkStyle|accTitle|accDescr|title)\b/i.test(st)) { ignored.style++; return; }

      const p = new Parser(st);
      let left = p.group();
      if (!left) { errors.push(lineNo); return; }
      left = left.map(touch);
      for (;;) {
        if (p.eof()) break;
        const link = p.link();
        if (!link) { errors.push(lineNo); break; }
        const right = p.group();
        if (!right) { errors.push(lineNo); break; }
        const r = right.map(touch);
        if (!link.invisible) {
          for (const a of left) for (const b of r) {
            if (edges.length >= FD.LIMITS.edges) throw new ImportError('This Mermaid diagram has too many links.', `The limit is ${FD.LIMITS.edges}.`);
            edges.push(Object.assign({ from: a.id, to: b.id }, link));
          }
        }
        left = r;
      }
    });

    // a subgraph id used as a node is the container itself, not a separate box
    for (const g of groups) if (nodes.has(g.id) && !nodes.get(g.id).type) { const n = nodes.get(g.id); if (n.group) n.group.members = n.group.members.filter((x) => x !== g.id); nodes.delete(g.id); }
    if (!nodes.size && !groups.length) throw new ImportError('No nodes were found in this Mermaid diagram.');
    return { direction, nodes: [...nodes.values()], edges, groups, ignored, errors: errors.length };
  }

  /* ---------- graph → document ---------- */
  /**
   * opts.base:  current document (keep positions/styles of nodes that already exist)
   * opts.idMap: Map(mermaidId → existing node id) from stringify()
   */
  function toDoc(g, opts = {}) {
    const store = FD.store;
    const base = opts.base || null;
    const idMap = opts.idMap || new Map();
    const baseNodes = new Map(base ? base.nodes.map((n) => [n.id, n]) : []);
    const groupIds = new Set(g.groups.map((x) => x.id));
    const nodeById = new Map();
    const warnings = [];
    const list = [];

    const outMap = new Map();
    const existingFor = (mid) => baseNodes.get(idMap.get(mid) || mid) || null;

    for (const pn of g.nodes) {
      const old = existingFor(pn.id);
      const label = pn.label !== null ? pn.label : old ? old.text : pn.id;
      let node;
      if (old && !FD.shapeDef(old.type).container && (!pn.token || tokenFor(old.type) === pn.token)) {
        node = FD.clone(old);
        node.text = label;
        node._pos = { x: old.x, y: old.y };
      } else {
        node = store.makeNode(pn.type || 'process', 0, 0, { text: label });
        if (old) { node.id = old.id; node.style = Object.assign({}, node.style, FD.safeCopy(old.style)); node._pos = { x: old.x, y: old.y }; }
        else node._pos = null;
        FD.fitNodeToText(node);
      }
      nodeById.set(pn.id, node);
      list.push(node);
      outMap.set(pn.id, node.id);
    }

    const containers = [];
    for (const grp of g.groups) {
      const old = existingFor(grp.id);
      const c = old && FD.shapeDef(old.type).container ? FD.clone(old) : store.makeNode('container', 0, 0, { text: grp.title });
      c.text = grp.title;
      c._grp = grp;
      nodeById.set(grp.id, c);
      outMap.set(grp.id, c.id);
      containers.push(c);
    }
    for (const c of containers) c._members = c._grp.members.map((id) => nodeById.get(id)).filter(Boolean);

    const edges = [];
    const usedOld = new Set();
    for (const pe of g.edges) {
      const s = nodeById.get(pe.from), t = nodeById.get(pe.to);
      if (!s || !t) continue;
      // keep the style of an existing connector between the same two shapes
      const old = base && base.edges.find((e) => !usedOld.has(e.id) && e.source.node === s.id && e.target.node === t.id);
      let edge;
      if (old) {
        usedOld.add(old.id);
        edge = FD.clone(old);
        edge.label = pe.label;
        edge.style.endArrow = pe.endArrow; edge.style.startArrow = pe.startArrow;
        edge.style.dash = pe.dash === 'dashed' ? (old.style.dash === 'dotted' ? 'dotted' : 'dashed') : 'solid';
        if ((pe.width > 1) !== (old.style.strokeWidth >= 2.5)) edge.style.strokeWidth = pe.width > 1 ? 2.5 : 1.5;
      } else {
        edge = store.makeEdge({ node: s.id }, { node: t.id }, { label: pe.label, style: { dash: pe.dash, endArrow: pe.endArrow, startArrow: pe.startArrow } });
        if (pe.width > 1) edge.style.strokeWidth = 2.5;
      }
      edges.push({ edge, s, t });
    }

    const plain = list.filter((n) => !containers.includes(n));
    const known = plain.filter((n) => n._pos).length;
    if (base && known && known >= plain.length / 2) FD.placeNearNeighbours(plain, edges, g.direction);
    else if (base) for (const n of plain) n._pos = null; // mostly new: lay everything out fresh
    const fresh = new Set(plain.filter((n) => !n._pos));
    const laidOut = FD.layoutGraph(plain, edges, g.direction);
    FD.assignPorts(edges.filter((e) => fresh.has(e.s) || fresh.has(e.t)).filter((e) => !base || !base.edges.some((o) => o.id === e.edge.id) || fresh.has(e.s) || fresh.has(e.t)), g.direction);
    FD.fitContainers(containers);
    if (containers.length && laidOut) { FD.clearContainers(containers, plain.filter((n) => fresh.has(n)), g.direction); FD.fitContainers(containers); }

    if (laidOut && !base) warnings.push('Mermaid has no positions, so the diagram was laid out automatically — drag shapes to polish it.');
    if (g.ignored.click) warnings.push(`${g.ignored.click} "click" link/callback line(s) were ignored for safety.`);
    if (g.ignored.style) warnings.push(`${g.ignored.style} style/class line(s) were ignored.`);
    if (g.errors) warnings.push(`${g.errors} line(s) couldn't be understood and were skipped.`);

    const strip = (n) => { const c = Object.assign({}, n); delete c._pos; delete c._members; delete c._grp; return c; };
    const raw = {
      version: FD.SCHEMA_VERSION,
      title: base ? base.title : opts.title || 'Mermaid diagram',
      settings: base ? base.settings : undefined,
      // containers behind their contents, outer before inner
      nodes: [...containers.slice().sort((a, b) => b.w * b.h - a.w * a.h).map(strip), ...plain.map(strip)],
      edges: edges.map((e) => e.edge),
    };
    const res = FD.sanitizeDoc(raw);
    return { doc: res.doc, warnings: warnings.concat(res.warnings), idMap: outMap };
  }

  /* ---------- document → Mermaid ---------- */
  const quote = (s) => '"' + String(s).replace(/"/g, '#quot;').replace(/\n/g, '<br>') + '"';

  function stringify(doc) {
    const ids = new Map(), back = new Map();
    const used = new Set();
    const mid = (node) => {
      if (ids.has(node.id)) return ids.get(node.id);
      let base = String(node.text || '').split('\n')[0].replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).slice(0, 3).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join('');
      if (!base || !/^[\p{L}_]/u.test(base)) base = 'n' + base;
      base = base.slice(0, 24);
      if (/^(end|subgraph|graph|flowchart|style|class|classDef|click|linkStyle|direction)$/i.test(base)) base += '_';
      let id = base, k = 2;
      while (used.has(id)) id = base + k++;
      used.add(id);
      ids.set(node.id, id); back.set(id, node.id);
      return id;
    };

    const nodes = doc.nodes.filter((n) => n.type !== 'image');
    const containers = nodes.filter((n) => FD.shapeDef(n.type).container);
    const shapes = nodes.filter((n) => !FD.shapeDef(n.type).container);
    // innermost container whose box holds the shape's centre
    const inside = (n, c) => { const b = FD.nodeBounds(n), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return n !== c && cx > c.x && cx < c.x + c.w && cy > c.y && cy < c.y + c.h; };
    const parentOf = new Map();
    for (const n of [...containers, ...shapes]) {
      const owners = containers.filter((c) => inside(n, c) && (!FD.shapeDef(n.type).container || c.w * c.h > n.w * n.h));
      if (owners.length) parentOf.set(n, owners.sort((a, b) => a.w * a.h - b.w * b.h)[0]);
    }

    // direction: follow the connectors
    let dx = 0, dy = 0;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const e of doc.edges) {
      const s = byId.get(e.source.node), t = byId.get(e.target.node);
      if (s && t) { dx += Math.abs(t.x + t.w / 2 - s.x - s.w / 2); dy += Math.abs(t.y + t.h / 2 - s.y - s.h / 2); }
    }
    const lines = [`flowchart ${dx > dy * 1.3 ? 'LR' : 'TD'}`];
    const decl = (n) => {
      const [o, c] = TOKEN_OF[n.type] || ['[', ']'];
      const text = n.text || '';
      return `${mid(n)}${o}${quote(text)}${c}`;
    };
    const emit = (owner, indent) => {
      for (const c of containers.filter((x) => parentOf.get(x) === owner)) {
        lines.push(`${indent}subgraph ${mid(c)}[${quote(c.text || 'Group')}]`);
        emit(c, indent + '  ');
        lines.push(`${indent}end`);
      }
      for (const n of shapes.filter((x) => parentOf.get(x) === owner)) lines.push(indent + decl(n));
    };
    emit(undefined, '  ');

    const sorted = shapes.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    sorted.forEach(mid); // stable ids in reading order
    let skipped = 0;
    for (const e of doc.edges) {
      const s = byId.get(e.source.node), t = byId.get(e.target.node);
      if (!s || !t) { skipped++; continue; }
      const st = e.style;
      const thick = st.strokeWidth >= 2.5, dashed = st.dash !== 'solid';
      const head = (a) => (a === 'none' ? '' : a === 'circle' ? 'o' : a === 'open' ? 'x' : '>');
      const end = head(st.endArrow), startH = st.startArrow === 'none' ? '' : st.startArrow === 'circle' ? 'o' : st.startArrow === 'open' ? 'x' : '<';
      let body = dashed ? '-.-' : thick ? '==' : '--';
      if (!end && !dashed) body += thick ? '=' : '-';
      const arrow = startH + body + end;
      const label = e.label ? `|${quote(e.label)}|` : '';
      lines.push(`  ${mid(s)} ${arrow}${label} ${mid(t)}`);
    }
    if (skipped) lines.push(`  %% ${skipped} connector(s) without both ends attached are not shown`);
    return { code: lines.join('\n') + '\n', idMap: back };
  }

  FD.mermaid = {
    looksLike: (text) => HEADER.test(stripFences(String(text || ''))) || /```\s*mermaid/i.test(String(text || '')),
    isOtherDiagram: (text) => OTHER_DIAGRAM.test(stripFences(String(text || '')).replace(/^\s*(%%[^\n]*\n\s*)*/, '')),
    parse, toDoc, stringify, tokenFor,
  };
})();
