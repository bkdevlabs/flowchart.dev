/* flowchart.dev — Mermaid flowcharts ⇄ diagrams, faithfully.
 *
 * parse(text)        Mermaid flowchart → graph plus a syntax tree that remembers where every
 *                    node, link and label sits in the source. The lexer is hand-written and
 *                    linear: no backtracking regular expressions, so hostile text can't freeze
 *                    the page. Nothing is executed: `click` callbacks never run, and style,
 *                    class and link-style lines are kept as text.
 * toDoc(g, opts)     graph → sanitized diagram. With opts.base (the diagram on the canvas)
 *                    existing shapes keep their position, size and colours, and nothing Mermaid
 *                    can't express (pictures, connectors with a loose end) is ever removed.
 *                    With opts.prev (the code the user started from), a shape or connector
 *                    is only removed when the user deleted it from the code.
 * sync(source, doc)  diagram → Mermaid by *editing* the previous source: lines that didn't
 *                    change stay byte-for-byte (ids, comments, style/classDef/click lines,
 *                    formatting); only what changed on the canvas is patched in.
 * stringify(doc)     fresh Mermaid for a diagram (sync with no previous source).
 */
(function () {
  'use strict';
  const FD = window.FD;
  const ImportError = FD.ImportError;
  const MAX_TEXT = (FD.MERMAID_MAX = 512 * 1024);
  const MAX_STATEMENTS = 20000;

  /* ================= shapes ================= */
  // Classic bracket shapes: opener → closers (each with the shape it means). Longest openers first.
  const BRACKETS = [
    ['(((', [[')))', 'circle']]], ['((', [['))', 'circle']]], ['([', [['])', 'terminator']]],
    ['[[', [[']]', 'predefined']]], ['[(', [[')]', 'database']]], ['{{', [['}}', 'preparation']]],
    ['[/', [['/]', 'data'], ['\\]', 'trapezoid']]], ['[\\', [['\\]', 'data'], ['/]', 'manualOp']]],
    ['>', [[']', 'offPage']]], ['{', [['}', 'decision']]], ['(', [[')', 'rounded']]], ['[', [[']', 'process']]],
  ];
  // `A@{ shape: … }` names (Mermaid 11) and their aliases → library shapes
  const NAMED = FD.dict(Object.fromEntries([
    ['process', 'rect proc process rectangle lin-rect lined-rectangle lin-proc lined-process shaded-process div-rect div-proc divided-rectangle divided-process fork join bolt com-link lightning-bolt tag-rect tagged-rectangle tag-proc tagged-process processes procs st-rect stacked-rectangle flag paper-tape'],
    ['rounded', 'rounded event'], ['terminator', 'stadium terminal pill'],
    ['predefined', 'fr-rect subprocess subproc framed-rectangle subroutine'],
    ['database', 'cyl cylinder database db lin-cyl disk lined-cylinder datastore data-store'],
    ['circle', 'circle circ dbl-circ double-circle'], ['offPage', 'odd'], ['decision', 'diam diamond decision question'],
    ['preparation', 'hex hexagon prepare'], ['data', 'lean-r lean-right in-out lean-l lean-left out-in'],
    ['trapezoid', 'trap-b trapezoid-bottom priority trapezoid'], ['manualOp', 'trap-t trapezoid-top manual inv-trapezoid'],
    ['text', 'text'], ['card', 'notch-rect notched-rectangle card'], ['initialState', 'sm-circ small-circle start'],
    ['finalState', 'fr-circ framed-circle stop'], ['collate', 'hourglass collate'], ['note', 'comment brace-l brace brace-r braces'],
    ['document', 'doc document lin-doc lined-document tag-doc tagged-document'], ['delay', 'delay half-rounded-rectangle'],
    ['storedData', 'das horizontal-cylinder h-cyl bow-rect stored-data bow-tie-rectangle'], ['display', 'curv-trap curved-trapezoid display'],
    ['extract', 'tri triangle extract'], ['internalStorage', 'win-pane window-pane internal-storage'],
    ['connectorCircle', 'f-circ filled-circle junction'], ['loopLimit', 'notch-pent notched-pentagon loop-limit'],
    ['merge', 'flip-tri flipped-triangle manual-file'], ['manualInput', 'sl-rect sloped-rectangle manual-input'],
    ['multidoc', 'docs documents st-doc stacked-document'], ['summing', 'cross-circ crossed-circle summary'],
  ].flatMap(([type, names]) => names.split(' ').map((nm) => [nm, type]))));
  // How each library shape is written: a bracket pair, or '@name' for the shape syntax.
  const SYNTAX = FD.dict({
    process: '[]', rect: '[]', square: '[]', rounded: '()', terminator: '([])', circle: '(())', ellipse: '(())',
    connectorCircle: '(())', predefined: '[[]]', database: '[()]', cylinder: '[()]', db: '[()]',
    preparation: '{{}}', hexagon: '{{}}', data: '[//]', parallelogram: '[//]', trapezoid: '[/\\]', manualOp: '[\\/]',
    offPage: '>]', decision: '{}', diamond: '{}', document: '@doc', multidoc: '@docs', manualInput: '@sl-rect',
    delay: '@delay', display: '@curv-trap', card: '@notch-rect', storedData: '@bow-rect', internalStorage: '@win-pane',
    collate: '@hourglass', extract: '@tri', triangle: '@tri', merge: '@flip-tri', loopLimit: '@notch-pent',
    summing: '@cross-circ', initialState: '@sm-circ', finalState: '@fr-circ', text: '@text',
  });
  const syntaxFor = (type) => (Object.hasOwn(SYNTAX, type) ? SYNTAX[type] : '[]');
  const typeForSyntax = (syn) => {
    if (!syn) return 'process';
    if (syn[0] === '@') { const nm = syn.slice(1).toLowerCase(); return Object.hasOwn(NAMED, nm) ? NAMED[nm] : 'process'; }
    for (const [open, closers] of BRACKETS) for (const [close, type] of closers) if (open + close === syn) return type;
    return 'process';
  };
  const tokenFor = (type) => syntaxFor(type);

  const DIRECTIONS = FD.dict({ TB: 'TB', TD: 'TB', BT: 'BT', LR: 'LR', RL: 'RL' });
  const ARROW_OF = FD.dict({ '>': 'arrow', '<': 'arrow', x: 'cross', o: 'circle' });
  const markFor = (arrow, start) => (arrow === 'none' || !arrow ? '' : arrow === 'circle' ? 'o' : arrow === 'cross' ? 'x' : start ? '<' : '>');

  /* ================= labels ================= */
  const ENTITIES = FD.dict({ quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', '#': '#' });
  // Formatting tags Mermaid renders: dropped, their text kept. Anything else (List<String>) is literal text.
  const HTML_TAGS = /^(?:b|i|u|s|em|strong|small|big|sub|sup|span|code|strike|del|ins|mark|font|a|p|div|center|tt|kbd|q|abbr|cite|img|script|style|iframe|svg|math|object|embed|video|audio|source|link|meta|base|form|input|button|textarea|select|option|table|tr|td|th|tbody|thead|ul|ol|li|h[1-6]|hr|pre|blockquote|details|summary|template|noscript|picture|canvas|label|nav|section|article|header|footer|main|aside)$/i;

  function cleanLabel(raw) {
    let t = String(raw).slice(0, FD.LIMITS.text * 2).trim();
    if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') t = t.slice(1, -1);
    const md = t.length >= 2 && t[0] === '`' && t[t.length - 1] === '`';
    if (md) t = t.slice(1, -1);
    t = t.replace(/<br\s*\/?>/gi, '\n');
    // HTML elements and anything with attributes are markup; <String> or <K, V> is text
    t = t.replace(/<\/?([a-z][a-z0-9]*)\b([^<>]{0,200})>/gi, (m, name, rest) => (HTML_TAGS.test(name) || rest.includes('=') ? '' : m));
    t = t.replace(/#(\d{1,6});/g, (m, d) => { const c = +d; return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ''; });
    t = t.replace(/#([a-z]{2,6});/gi, (m, nm) => (Object.hasOwn(ENTITIES, nm.toLowerCase()) ? ENTITIES[nm.toLowerCase()] : m));
    t = t.replace(/&(quot|amp|lt|gt|apos|nbsp);/gi, (m, nm) => ENTITIES[nm.toLowerCase()]);
    t = t.replace(/\bfa[kbrs]?:fa-[\w-]{1,60}\s*/g, ''); // Font Awesome icon names
    if (md) t = t.replace(/\*\*([^*\n]{1,500})\*\*/g, '$1').replace(/\*([^*\n]{1,500})\*/g, '$1');
    return t.split('\n').map((l) => l.trim()).join('\n').trim().slice(0, FD.LIMITS.text);
  }

  // Labels that can be written without quotes inside brackets or pipes.
  const SAFE = /^[\p{L}\p{N}][\p{L}\p{N} _,.:!?'+*/-]*$/u;
  const needsQuotes = (t) => !SAFE.test(t) || /--|==|-\.|\.-|\s$/.test(t) || /^(?:end|subgraph|graph|flowchart)$/i.test(t);
  const escapeLabel = (t) => String(t)
    .replace(/#(?=[\w]{1,8};)/g, '#35;')
    .replace(/&(?=[\w#]{1,8};)/g, '#amp;')
    .replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;')
    .replace(/\n/g, '<br>');
  /** Label text for inside brackets / pipes. `quoted`: keep the quoting style of the original. */
  const fmtLabel = (t, quoted) => {
    t = String(t || '');
    if (!t.trim()) return '" "'; // Mermaid rejects empty brackets
    return !quoted && !needsQuotes(t) ? t : `"${escapeLabel(t)}"`;
  };

  /* ================= header ================= */
  const OTHER_DIAGRAM = /^\s*(sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4\w*|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|architecture(?:-beta)?|kanban|radar(?:-beta)?|treemap(?:-beta)?)\b/;
  const HEADER = /^(flowchart-elk|flowchart|graph)(?:[ \t]+(TB|TD|BT|LR|RL))?[ \t]*$/i;

  /** Inner text of a ```mermaid fence, with where it starts and ends. */
  function unfence(text) {
    const open = /```[ \t]*mermaid[^\n]*\n/i.exec(text.slice(0, 4096));
    if (open) {
      const from = open.index + open[0].length;
      const close = text.indexOf('```', from);
      const to = close === -1 ? text.length : close;
      return { text: text.slice(from, to), before: text.slice(0, from), after: text.slice(to) };
    }
    const bom = text[0] === '\uFEFF' ? 1 : 0;
    return { text: text.slice(bom), before: text.slice(0, bom), after: '' };
  }

  /** Index after leading whitespace, YAML front matter and %% comment lines. */
  function skipPreamble(text) {
    const n = Math.min(text.length, 65536);
    let i = 0;
    const ws = () => { while (i < n && isSpace(text[i])) i++; };
    ws();
    if (text.startsWith('---', i) && text.slice(i, lineEnd(text, i)).trim() === '---') {
      let p = lineEnd(text, i);
      while (p < n) { const q = lineEnd(text, p + 1); if (text.slice(p + 1, q).trim() === '---') { i = q; break; } p = q; }
      if (p >= n) return 0;
    }
    for (;;) { ws(); if (text.startsWith('%%', i)) i = lineEnd(text, i); else break; }
    return i;
  }

  /* ================= statements ================= */
  const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n';
  const lineEnd = (text, i) => { const e = text.indexOf('\n', i); return e === -1 ? text.length : e; };

  /**
   * Split the text into statements with their positions. Statements end at a newline or a `;`
   * outside quotes and brackets; a quoted label may span lines. Linear in the text length.
   */
  function scan(text) {
    const n = text.length;
    const out = [];
    const lastQuote = text.lastIndexOf('"');
    const lastDirClose = text.lastIndexOf('}%%');
    const lastBrace = text.lastIndexOf('}');
    let i = 0;
    // YAML front matter
    let k = 0;
    while (k < n && isSpace(text[k])) k++;
    if (text.startsWith('---', k) && text.slice(k, lineEnd(text, k)).trim() === '---') {
      let p = lineEnd(text, k);
      while (p < n) {
        const q = lineEnd(text, p + 1);
        if (text.slice(p + 1, q).trim() === '---') { out.push({ kind: 'frontmatter', start: k, end: q }); i = q; break; }
        p = q;
      }
    }
    while (i < n) {
      if (out.length > MAX_STATEMENTS) throw new ImportError('This Mermaid diagram is too large.', `The limit is ${MAX_STATEMENTS} statements.`);
      const c = text[i];
      if (isSpace(c) || c === ';') { i++; continue; }
      if (text.startsWith('%%{', i)) { const e = lastDirClose > i ? text.indexOf('}%%', i + 3) : -1; const end = e === -1 ? lineEnd(text, i) : e + 3; out.push({ kind: 'directive', start: i, end }); i = end; continue; }
      if (text.startsWith('%%', i)) { const end = lineEnd(text, i); out.push({ kind: 'comment', start: i, end }); i = end; continue; }
      if (text.startsWith('accDescr', i) && /^accDescr\s*\{/.test(text.slice(i, i + 40))) {
        const e = lastBrace > i ? text.indexOf('}', i) : -1; const end = e === -1 ? lineEnd(text, i) : e + 1;
        out.push({ kind: 'stmt', start: i, end }); i = end; continue;
      }
      let j = i, q = false, depth = 0;
      for (; j < n; j++) {
        const ch = text[j];
        if (ch === '"') { q = !q; continue; }
        if (q) { if (ch === '\n' && j > lastQuote) { q = false; break; } continue; }
        if (ch === '\n') break;
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') { if (depth) depth--; }
        else if (depth === 0 && (ch === ';' || (ch === '%' && text[j + 1] === '%' && text[j + 2] !== '{'))) break;
      }
      let end = j;
      while (end > i && isSpace(text[end - 1])) end--;
      out.push({ kind: 'stmt', start: i, end });
      i = j;
    }
    return out;
  }

  /* ================= one statement ================= */
  const ID_CHAR = /[\p{L}\p{N}_]/u;
  const isIdChar = (c) => c !== undefined && ID_CHAR.test(c);

  function StatementParser(text, start, end) { this.t = text; this.i = start; this.e = end; this.found = new Map(); }
  const SP = StatementParser.prototype;
  /** indexOf within the statement; positions only move forward, so earlier answers are reused. */
  SP.find = function (str, from) {
    const c = this.found.get(str);
    if (c && from >= c.from && (c.at === -1 || from <= c.at)) return c.at;
    let at = this.t.indexOf(str, from);
    if (at >= this.e) at = -1;
    this.found.set(str, { from, at });
    return at;
  };
  SP.ws = function () { while (this.i < this.e && isSpace(this.t[this.i])) this.i++; };

  /** An id: letters, digits, `_`; inner `-` and `.` when followed by another id character. */
  SP.idAt = function (p) {
    const t = this.t, e = this.e;
    let j = p;
    while (j < e) {
      const c = t[j];
      if (isIdChar(c)) { j++; continue; }
      if ((c === '-' || c === '.') && j > p && j + 1 < e && isIdChar(t[j + 1])) { j++; continue; }
      break;
    }
    return j;
  };

  /** Where a quoted string that starts at p ends (index after the closing quote), or -1. */
  SP.quoteEnd = function (p) { const q = this.find('"', p + 1); return q !== -1 ? q + 1 : -1; };

  SP.vertex = function () {
    const t = this.t, e = this.e, start = this.i;
    const idEnd = this.idAt(start);
    if (idEnd === start) return null;
    const occ = { id: t.slice(start, idEnd), start, idEnd, end: idEnd, shape: null, meta: null, cls: null };
    let k = idEnd;
    if (t.startsWith('@{', k)) {
      let j = k + 2, q = false;
      while (j < e && (q || t[j] !== '}')) { if (t[j] === '"') q = !q; j++; }
      if (j >= e) return null;
      occ.meta = parseMeta(t, k + 2, j);
      occ.meta.start = k; occ.meta.end = j + 1;
      k = j + 1;
    } else {
      for (const [open, closers] of BRACKETS) {
        if (!t.startsWith(open, k)) continue;
        const from = k + open.length;
        let best = null;
        let s = from;
        while (s < e && (t[s] === ' ' || t[s] === '\t')) s++;
        if (t[s] === '"') {
          const qe = this.quoteEnd(s);
          if (qe !== -1) {
            let m = qe;
            while (m < e && (t[m] === ' ' || t[m] === '\t')) m++;
            for (const [close, type] of closers) if (t.startsWith(close, m)) { best = { close, type, at: m, quoted: true, ls: s, le: qe }; break; }
          }
        }
        if (!best) {
          for (const [close, type] of closers) {
            const at = this.find(close, from);
            if (at !== -1 && (!best || at < best.at)) best = { close, type, at, quoted: false, ls: from, le: at };
          }
        }
        if (!best) continue;
        occ.shape = { start: k, end: best.at + best.close.length, open, close: best.close, type: best.type,
          syntax: open + best.close, quoted: best.quoted, labelStart: best.ls, labelEnd: best.le, label: cleanLabel(t.slice(from, best.at)) };
        k = occ.shape.end;
        break;
      }
    }
    if (t.startsWith(':::', k)) { let j = k + 3; while (j < e && /[\w-]/.test(t[j])) j++; occ.cls = t.slice(k + 3, j); k = j; }
    occ.end = k;
    this.i = k;
    return occ;
  };

  /** `shape: diamond, label: "Text", …` (YAML-ish) → ordered pairs with their positions. */
  function parseMeta(t, from, to) {
    const pairs = [];
    let i = from;
    while (i < to) {
      while (i < to && (isSpace(t[i]) || t[i] === ',')) i++;
      if (i >= to) break;
      const ks = i;
      while (i < to && t[i] !== ':' && t[i] !== ',') i++;
      const key = t.slice(ks, i).trim();
      if (t[i] !== ':') continue;
      i++;
      while (i < to && (t[i] === ' ' || t[i] === '\t')) i++;
      const vs = i;
      if (t[i] === '"') { const q = t.indexOf('"', i + 1); i = q === -1 || q >= to ? to : q + 1; }
      else while (i < to && t[i] !== ',' && t[i] !== '\n') i++;
      let ve = i;
      while (ve > vs && isSpace(t[ve - 1])) ve--;
      pairs.push({ key, value: t.slice(vs, ve), vs, ve });
    }
    const get = (k) => { const p = pairs.find((x) => x.key === k); return p ? p.value.replace(/^"([\s\S]*)"$/, '$1') : null; };
    const shape = get('shape');
    const label = get('label');
    return { pairs, shapeName: shape, label: label === null ? null : cleanLabel(label), extra: pairs.some((p) => p.key === 'icon' || p.key === 'img') };
  }

  /**
   * A link at position p: --> --- -.-> ==> ~~~ <--> --o --x, with optional inline text
   * (-- text -->, -. text .->, == text ==>). Returns null when there is none.
   */
  SP.lexLink = function (p) {
    const t = this.t, e = this.e;
    const s0 = p;
    let head = null;
    if ((t[p] === '<' || t[p] === 'x' || t[p] === 'o') && (t[p + 1] === '-' || t[p + 1] === '=')) { head = t[p]; p++; }
    const mk = (end, stroke, tail, len, label) => ({ tokStart: s0, end, stroke, head, tail: tail || null, len, text: label || null });
    const c = t[p];
    if (c === '~') {
      let r = p; while (r < e && t[r] === '~') r++;
      return r - p >= 3 && !head ? mk(r, 'invisible', null, r - p - 2) : null;
    }
    if (c === '=' || (c === '-' && t[p + 1] !== '.')) {
      let r = p; while (r < e && t[r] === c) r++;
      const n = r - p;
      if (n < 2) return null;
      const stroke = c === '=' ? 'thick' : 'normal';
      const tl = t[r];
      if (tl === '>' || tl === 'x' || tl === 'o') return mk(r + 1, stroke, tl, n - 1);
      if (n >= 3) return mk(r, stroke, null, n - 2);
      // inline text: -- text -->  /  == text ==>
      let k = r;
      for (;;) {
        const at = t.indexOf(c + c, k);
        if (at === -1 || at >= e) return null;
        let r2 = at; while (r2 < e && t[r2] === c) r2++;
        const m = r2 - at, t2 = t[r2];
        if (t2 === '>' || t2 === 'x' || t2 === 'o') return Object.assign(mk(r2 + 1, stroke, t2, m - 1), this.inlineText(r, at));
        if (m >= 3) return Object.assign(mk(r2, stroke, null, m - 2), this.inlineText(r, at));
        k = r2;
      }
    }
    if (c === '-' && t[p + 1] === '.') {
      let r = p + 1; while (r < e && t[r] === '.') r++;
      const dots = r - p - 1;
      if (t[r] === '-') {
        r++;
        const tl = t[r];
        if (tl === '>' || tl === 'x' || tl === 'o') return mk(r + 1, 'dotted', tl, dots);
        return mk(r, 'dotted', null, dots);
      }
      // inline text: -. text .->
      const from = p + 2;
      let k = from;
      for (;;) {
        const at = t.indexOf('.-', k);
        if (at === -1 || at >= e) return null;
        let ts = at; while (ts > from && t[ts - 1] === '.') ts--;
        const d = at - ts + 1;
        if (ts > from && t[ts - 1] === '-') ts--;
        const tl = t[at + 2];
        if (tl === '>' || tl === 'x' || tl === 'o') return Object.assign(mk(at + 3, 'dotted', tl, d), this.inlineText(from, ts));
        return Object.assign(mk(at + 2, 'dotted', null, d), this.inlineText(from, ts));
      }
    }
    return null;
  };
  SP.inlineText = function (from, to) {
    let a = from, b = to;
    while (a < b && isSpace(this.t[a])) a++;
    while (b > a && isSpace(this.t[b - 1])) b--;
    return { text: this.t.slice(a, b), textStart: a, textEnd: b, inline: true };
  };

  const linkStartAt = (t, p) => { const c = t[p]; return c === '-' || c === '=' || c === '~' || ((c === '<' || c === 'x' || c === 'o') && (t[p + 1] === '-' || t[p + 1] === '=')); };

  SP.link = function () {
    const t = this.t, e = this.e, start = this.i;
    let p = start, edgeId = null;
    const idEnd = this.idAt(p);
    if (idEnd > p && t[idEnd] === '@' && linkStartAt(t, idEnd + 1)) { edgeId = t.slice(p, idEnd); p = idEnd + 1; }
    const L = this.lexLink(p);
    if (!L) return null;
    let end = L.end;
    let q = end;
    while (q < e && (t[q] === ' ' || t[q] === '\t')) q++;
    const link = { start, end, tokStart: L.tokStart, tokEnd: L.end, edgeId, stroke: L.stroke, head: L.head, tail: L.tail, len: L.len,
      labelForm: null, labelStart: -1, labelEnd: -1, raw: '', label: '' };
    if (L.inline) { link.labelForm = 'inline'; link.labelStart = L.textStart; link.labelEnd = L.textEnd; link.raw = L.text; }
    if (t[q] === '|') {
      let s = q + 1;
      while (s < e && (t[s] === ' ' || t[s] === '\t')) s++;
      let r = -1;
      if (t[s] === '"') { const qe = this.quoteEnd(s); if (qe !== -1) { let m = qe; while (m < e && (t[m] === ' ' || t[m] === '\t')) m++; if (t[m] === '|') r = m; } }
      if (r === -1) r = this.find('|', q + 1);
      if (r !== -1) { link.labelForm = 'pipe'; link.labelStart = q + 1; link.labelEnd = r; link.raw = t.slice(q + 1, r); end = r + 1; }
    }
    link.end = end;
    link.label = link.raw ? cleanLabel(link.raw) : '';
    link.quoted = /^\s*"/.test(link.raw);
    this.i = end;
    return link;
  };

  SP.group = function () {
    const list = [];
    const first = this.vertex();
    if (!first) return null;
    list.push(first);
    for (;;) {
      const save = this.i;
      this.ws();
      if (this.t[this.i] !== '&') { this.i = save; break; }
      this.i++;
      this.ws();
      const v = this.vertex();
      if (!v) return null;
      list.push(v);
    }
    return list;
  };

  /** node (& node)* (link node (& node)*)* — or null if the statement isn't one. */
  SP.graphStatement = function () {
    const groups = [], links = [];
    this.ws();
    const g0 = this.group();
    if (!g0) return null;
    groups.push(g0);
    for (;;) {
      this.ws();
      if (this.i >= this.e) break;
      const L = this.link();
      if (!L) return null;
      this.ws();
      const g = this.group();
      if (!g) return null;
      links.push(L);
      groups.push(g);
    }
    return { groups, links };
  };

  /* ================= whole diagram ================= */
  const KEYWORD = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|title)\b/;

  function headerError(text) {
    const other = OTHER_DIAGRAM.exec(text.slice(skipPreamble(text), skipPreamble(text) + 64));
    if (other) throw new ImportError(`Mermaid ${other[1]} diagrams can't be imported.`, 'Only Mermaid flowcharts ("flowchart TD" / "graph LR") can be turned into an editable diagram.');
    throw new ImportError('This isn\'t a Mermaid flowchart.', 'It should start with "flowchart TD" or "graph LR".');
  }

  /**
   * Parse Mermaid flowchart text. Returns
   * { direction, title, nodes, edges, groups, stmts, errors, ignored, text, fence }
   * nodes:  [{ id, label|null, type|null, syntax|null, def, occs }]
   * edges:  [{ from, to, label, dash, width, startArrow, endArrow, invisible, mid, stmt, link }]
   * groups: [{ id, title, members, parent, stmt, endStmt }]
   */
  function parse(input) {
    if (typeof input !== 'string') throw new ImportError('Mermaid input must be text.');
    if (input.length > MAX_TEXT) throw new ImportError('This Mermaid diagram is too large.', `The limit is ${MAX_TEXT / 1024} KB.`);
    const fence = unfence(input);
    const text = fence.text;
    const raw = scan(text);
    const stmts = [];
    let headerSeen = false, direction = 'TB', title = null;
    const lineStarts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) lineStarts.push(i + 1);
    const lineOf = (pos) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo + 1; };

    const nodes = new Map();
    const edges = [];
    const groups = [];
    const frames = [];
    const claimed = new Set(); // nodes already placed in a subgraph (Mermaid: first subgraph to close wins)
    let subCount = 0;
    const errors = [];
    const ignored = { click: 0, style: 0 };

    const touch = (occ) => {
      let v = nodes.get(occ.id);
      if (!v) {
        if (nodes.size >= FD.LIMITS.nodes) throw new ImportError('This Mermaid diagram has too many nodes.', `The limit is ${FD.LIMITS.nodes}.`);
        v = { id: occ.id, label: null, type: null, syntax: null, def: null, occs: [] };
        nodes.set(occ.id, v);
      }
      v.occs.push(occ);
      if (occ.shape) { v.label = occ.shape.label; v.type = occ.shape.type; v.syntax = occ.shape.syntax; v.def = occ; }
      else if (occ.meta) {
        if (occ.meta.label !== null) v.label = occ.meta.label;
        if (occ.meta.shapeName) { v.syntax = '@' + occ.meta.shapeName.toLowerCase(); v.type = typeForSyntax(v.syntax); }
        v.def = occ;
      }
      if (frames.length) frames[frames.length - 1].mentioned.push(occ.id);
      return v;
    };

    for (const r of raw) {
      const st = { kind: r.kind, start: r.start, end: r.end, index: stmts.length };
      stmts.push(st);
      if (r.kind !== 'stmt') continue;
      const src = text.slice(r.start, r.end);
      if (!headerSeen) {
        const h = HEADER.exec(src);
        if (!h) headerError(text);
        headerSeen = true;
        st.kind = 'header';
        direction = DIRECTIONS[(h[2] || 'TB').toUpperCase()];
        continue;
      }
      let m;
      if ((m = /^subgraph(?:[ \t]+([\s\S]*))?$/.exec(src))) {
        st.kind = 'subgraph';
        const specStart = r.start + src.length - (m[1] || '').length;
        Object.assign(st, parseSubgraphSpec(text, specStart, r.end));
        st.line = lineOf(r.start);
        frames.push({ st, mentioned: [] });
        continue;
      }
      if (src === 'end') {
        st.kind = 'end';
        const f = frames.pop();
        if (!f) { st.kind = 'error'; errors.push(lineOf(r.start)); continue; }
        closeFrame(f, st);
        continue;
      }
      if ((m = KEYWORD.exec(src))) {
        st.kind = 'other';
        st.keyword = m[1];
        if (m[1] === 'click') ignored.click++;
        else if (m[1] !== 'direction' && m[1] !== 'accTitle' && m[1] !== 'accDescr' && m[1] !== 'title') ignored.style++;
        if (m[1] === 'direction' && frames.length) frames[frames.length - 1].st.dir = src.slice(9).trim();
        st.refs = refsOf(m[1], src);
        continue;
      }
      const p = new StatementParser(text, r.start, r.end);
      const g = p.graphStatement();
      if (!g) { st.kind = 'error'; st.line = lineOf(r.start); errors.push(st.line); continue; }
      st.kind = 'graph';
      st.groups = g.groups;
      st.links = g.links;
      const touched = g.groups.map((grp) => grp.map(touch));
      g.links.forEach((L, li) => {
        for (const a of touched[li]) {
          for (const b of touched[li + 1]) {
            if (edges.length >= FD.LIMITS.edges) throw new ImportError('This Mermaid diagram has too many links.', `The limit is ${FD.LIMITS.edges}.`);
            edges.push({
              from: a.id, to: b.id, label: L.label, mid: L.edgeId,
              invisible: L.stroke === 'invisible',
              dash: L.stroke === 'dotted' ? 'dashed' : 'solid', width: L.stroke === 'thick' ? 2.5 : 1,
              endArrow: L.tail ? ARROW_OF[L.tail] : 'none', startArrow: L.head ? ARROW_OF[L.head] : 'none',
              stroke: L.stroke, head: L.head, tail: L.tail,
              stmt: stmts.length - 1, link: li,
            });
          }
        }
      });
    }
    if (!headerSeen) headerError(text);
    while (frames.length) { const f = frames.pop(); errors.push(f.st.line); closeFrame(f, null); }

    function closeFrame(f, endSt) {
      const st = f.st;
      const id = st.id || 'subGraph' + subCount;
      subCount++;
      const seen = new Set();
      const members = [];
      for (const x of f.mentioned) { if (seen.has(x)) continue; seen.add(x); if (!claimed.has(x)) members.push(x); }
      for (const x of members) claimed.add(x);
      const grp = { id, title: st.title !== null ? st.title : id, members, parent: null, stmt: st.index, endStmt: endSt ? endSt.index : -1, dir: st.dir || null };
      st.group = grp;
      groups.push(grp);
      if (frames.length) frames[frames.length - 1].mentioned.push(id);
    }
    // keep groups in source order (outer before inner) and link parents
    groups.sort((a, b) => a.stmt - b.stmt);
    const groupById = new Map(groups.map((x) => [x.id, x]));
    for (const grp of groups) for (const mId of grp.members) if (groupById.has(mId)) groupById.get(mId).parent = grp.id;

    // `e1@{ animate: true }` describes the link with id e1, `grp@{ view: collapsed }` a subgraph.
    const edgeIds = new Set(edges.map((x) => x.mid).filter(Boolean));
    for (const st of stmts) {
      if (st.kind !== 'graph' || st.links.length || st.groups[0].length !== 1) continue;
      const occ = st.groups[0][0];
      if (!occ.meta || occ.meta.shapeName || !(edgeIds.has(occ.id) || groupById.has(occ.id))) continue;
      st.kind = 'edgemeta';
      st.ref = occ.id;
      const v = nodes.get(occ.id);
      if (v) { v.occs = v.occs.filter((o) => o !== occ); if (!v.occs.length) nodes.delete(occ.id); else if (v.def === occ) { v.def = null; v.label = null; } }
    }
    // A subgraph id used as a node is the subgraph itself (links to/from a whole group).
    for (const grp of groups) {
      const v = nodes.get(grp.id);
      if (v && !v.def) nodes.delete(grp.id);
    }
    for (const grp of groups) grp.members = grp.members.filter((x) => nodes.has(x) || groupById.has(x));

    // diagram title from front matter
    const fm = stmts.find((s) => s.kind === 'frontmatter');
    if (fm) { const tm = /^[ \t]*title:[ \t]*(.+)$/m.exec(text.slice(fm.start, fm.end)); if (tm) title = cleanLabel(tm[1].replace(/^(['"])(.*)\1$/, '$2')); }

    if (!nodes.size && !groups.length) throw new ImportError('No nodes were found in this Mermaid diagram.');
    return { direction, title, nodes: [...nodes.values()], edges, groups, stmts, errors, ignored, text, fence };
  }

  /** `id[title]`, `id["title"]`, `"title"`, `id`, or `a title with spaces`. */
  function parseSubgraphSpec(t, s, e) {
    while (s < e && isSpace(t[s])) s++;
    const spec = t.slice(s, e);
    if (!spec) return { id: null, title: null, idSpan: null, titleSpan: null, quoted: false };
    const p = new StatementParser(t, s, e);
    const idEnd = p.idAt(s);
    let b = idEnd;
    while (b < e && (t[b] === ' ' || t[b] === '\t')) b++;
    if (idEnd > s && t[b] === '[' && t[e - 1] === ']') {
      const inner = t.slice(b + 1, e - 1);
      return { id: t.slice(s, idEnd), title: cleanLabel(inner), titleSpan: [b + 1, e - 1], quoted: /^\s*"/.test(inner), form: 'bracket' };
    }
    if (spec[0] === '"' && spec[spec.length - 1] === '"' && spec.length > 1) {
      // Mermaid uses a quoted title without spaces as the subgraph's id too
      let inner = spec.slice(1, -1).trim();
      if (inner.length > 1 && inner[0] === '`' && inner[inner.length - 1] === '`') inner = inner.slice(1, -1);
      const id = inner && !/\s/.test(inner) && inner.length <= 64 ? inner : null;
      return { id, title: cleanLabel(spec), titleSpan: [s, e], quoted: true, form: 'quoted' };
    }
    if (idEnd === e) return { id: spec, title: spec, titleSpan: null, quoted: false, form: 'id', idSpan: [s, e] };
    return { id: null, title: cleanLabel(spec), titleSpan: [s, e], quoted: false, form: 'text' };
  }

  /** Node ids or link indexes a style/class/click/linkStyle line refers to. */
  function refsOf(kw, src) {
    const tok = firstToken(src, kw.length);
    if (!tok) return [];
    if (kw === 'style' || kw === 'click') return [tok.text];
    if (kw === 'class' || kw === 'linkStyle') return tok.text.split(',').map((x) => x.trim()).filter(Boolean);
    return [];
  }
  /** The first whitespace-separated word after position `from`. */
  function firstToken(src, from) {
    let a = from;
    while (a < src.length && isSpace(src[a])) a++;
    let b = a;
    while (b < src.length && !isSpace(src[b])) b++;
    return b > a ? { text: src.slice(a, b), start: a, end: b } : null;
  }

  /* ================= graph → document ================= */
  const representable = (n) => n.type !== 'image';
  const isContainer = (n) => !!FD.shapeDef(n.type).container;
  const pairKey = (a, b) => a + '\u0000' + b;

  /**
   * opts.base   the diagram on the canvas: existing shapes keep geometry and style
   * opts.prev   parse of the code the user started editing from: only what was removed from
   *             it is removed from the canvas
   * opts.title  title for a brand-new diagram
   * Returns { doc, warnings, removed: { nodes, edges }, kept: { nodes, edges } }.
   */
  function toDoc(g, opts = {}) {
    const store = FD.store;
    const base = opts.base || null;
    const prev = opts.prev || null;
    const warnings = [];
    const baseNodes = base ? base.nodes : [];
    const baseById = new Map(baseNodes.map((n) => [n.id, n]));
    const byMid = new Map();
    for (const n of baseNodes) if (representable(n) && typeof n.mid === 'string' && !byMid.has(n.mid)) byMid.set(n.mid, n);
    if (opts.idMap) for (const [mid, id] of opts.idMap) if (!byMid.has(mid) && baseById.has(id)) byMid.set(mid, baseById.get(id));
    const prevV = prev ? new Map(prev.nodes.map((v) => [v.id, v])) : null;
    const prevG = prev ? new Set(prev.groups.map((x) => x.id)) : null;

    const used = new Set();
    const nodeByMid = new Map();
    const out = []; // [newNode, baseNode|null]

    for (const v of g.nodes) {
      const old = byMid.get(v.id);
      const ok = old && !isContainer(old) && !used.has(old.id) ? old : null;
      const label = v.label !== null ? v.label : v.id;
      const pv = prevV && prevV.get(v.id);
      let keepType = false;
      if (ok) keepType = pv ? pv.syntax === v.syntax : !v.syntax || syntaxFor(ok.type) === v.syntax || typeForSyntax(v.syntax) === ok.type;
      let node;
      if (ok && keepType) {
        node = FD.clone(ok);
        if (node.text !== label) { node.text = label; growToFit(node); }
        node._pos = { x: ok.x, y: ok.y };
      } else {
        node = store.makeNode(v.type || 'process', 0, 0, { text: label });
        FD.fitNodeToText(node);
        if (ok) { node.id = ok.id; node.style = Object.assign({}, node.style, FD.safeCopy(ok.style)); node._pos = { x: ok.x, y: ok.y }; }
        else node._pos = null;
      }
      if (ok) used.add(ok.id);
      node.mid = v.id;
      nodeByMid.set(v.id, node);
      out.push([node, ok]);
    }

    const containers = [];
    for (const grp of g.groups) {
      const old = byMid.get(grp.id);
      const ok = old && isContainer(old) && !used.has(old.id) ? old : null;
      const c = ok ? FD.clone(ok) : store.makeNode('container', 0, 0, { text: grp.title });
      c.text = grp.title;
      c.mid = grp.id;
      c._grp = grp;
      c._pos = ok ? { x: ok.x, y: ok.y } : null;
      if (ok) used.add(ok.id);
      nodeByMid.set(grp.id, c);
      containers.push(c);
      out.push([c, ok]);
    }
    for (const c of containers) c._members = c._grp.members.map((id) => nodeByMid.get(id)).filter(Boolean);

    // Shapes on the canvas that the code doesn't mention.
    let removedNodes = 0;
    const keptNodes = [];
    for (const b of baseNodes) {
      if (used.has(b.id)) continue;
      const fromCode = typeof b.mid === 'string' && (prev ? (isContainer(b) ? prevG.has(b.mid) : prevV.has(b.mid)) : true);
      if (representable(b) && fromCode) { removedNodes++; continue; }
      keptNodes.push(b); // a picture, or a shape added on the canvas meanwhile: Mermaid can't drop it
    }
    const alive = new Map();
    for (const [n] of out) alive.set(n.id, n);
    for (const b of keptNodes) alive.set(b.id, b);

    // Connectors.
    const midOfBase = (id) => { const n = baseById.get(id); return n && representable(n) && typeof n.mid === 'string' ? n.mid : null; };
    const baseEdgesByPair = new Map();
    for (const e of base ? base.edges : []) {
      const a = e.source.node && midOfBase(e.source.node), b = e.target.node && midOfBase(e.target.node);
      if (!a || !b) continue;
      const k = pairKey(a, b);
      if (!baseEdgesByPair.has(k)) baseEdgesByPair.set(k, []);
      baseEdgesByPair.get(k).push(e);
    }
    const usedEdges = new Set();
    const edges = [];
    const newCount = new Map();
    for (const pe of g.edges) {
      if (pe.invisible) continue;
      const s = nodeByMid.get(pe.from), t = nodeByMid.get(pe.to);
      if (!s || !t) continue;
      const k = pairKey(pe.from, pe.to);
      newCount.set(k, (newCount.get(k) || 0) + 1);
      const cands = (baseEdgesByPair.get(k) || []).filter((e) => !usedEdges.has(e.id));
      const old = (pe.mid && cands.find((e) => e.mid === pe.mid)) || cands[0];
      let edge;
      if (old) {
        usedEdges.add(old.id);
        edge = FD.clone(old);
        edge.source = Object.assign({}, old.source, { node: s.id });
        edge.target = Object.assign({}, old.target, { node: t.id });
        edge.label = pe.label;
        const st = edge.style;
        if (ARROWISH(st.endArrow) !== ARROWISH(pe.endArrow)) st.endArrow = pe.endArrow;
        if (ARROWISH(st.startArrow) !== ARROWISH(pe.startArrow)) st.startArrow = pe.startArrow;
        if ((st.dash !== 'solid') !== (pe.dash !== 'solid')) st.dash = pe.dash;
        if ((st.strokeWidth >= 2.5) !== (pe.width > 1)) st.strokeWidth = pe.width > 1 ? 2.5 : 1.5;
      } else {
        edge = store.makeEdge({ node: s.id }, { node: t.id }, { label: pe.label, style: { dash: pe.dash, endArrow: pe.endArrow, startArrow: pe.startArrow } });
        if (pe.width > 1) edge.style.strokeWidth = 2.5;
      }
      if (pe.mid) edge.mid = pe.mid; else delete edge.mid;
      edges.push({ edge, s, t });
    }
    const prevCount = new Map();
    if (prev) for (const pe of prev.edges) if (!pe.invisible) { const k = pairKey(pe.from, pe.to); prevCount.set(k, (prevCount.get(k) || 0) + 1); }
    let removedEdges = 0;
    const dropBudget = new Map();
    const keptEdges = [];
    for (const e of base ? base.edges : []) {
      if (usedEdges.has(e.id)) continue;
      const sId = e.source.node, tId = e.target.node;
      const inCode = sId && tId && midOfBase(sId) && midOfBase(tId);
      if ((sId && !alive.has(sId)) || (tId && !alive.has(tId))) {
        if (inCode) { removedEdges++; continue; }
        // a connector Mermaid can't express loses the shape it hung from: keep it, with that end left where it was
        keptEdges.push(detach(e, alive, baseById));
        continue;
      }
      const a = sId && midOfBase(sId), b = tId && midOfBase(tId);
      if (a && b && alive.get(sId).mid === a && alive.get(tId).mid === b && nodeByMid.has(a) && nodeByMid.has(b)) {
        const k = pairKey(a, b);
        if (!dropBudget.has(k)) dropBudget.set(k, prev ? Math.max(0, (prevCount.get(k) || 0) - (newCount.get(k) || 0)) : Infinity);
        if (dropBudget.get(k) > 0) { dropBudget.set(k, dropBudget.get(k) - 1); removedEdges++; continue; }
      }
      keptEdges.push(e);
    }

    // Layout for new shapes.
    const plain = out.map(([n]) => n).filter((n) => !containers.includes(n));
    const known = plain.filter((n) => n._pos).length;
    if (base && known && known >= plain.length / 2) FD.placeNearNeighbours(plain, edges, g.direction);
    else if (base) for (const n of plain) n._pos = null;
    const fresh = new Set(plain.filter((n) => !n._pos));
    const laidOut = FD.layoutGraph(plain, edges, g.direction);
    FD.assignPorts(edges.filter((e) => fresh.has(e.s) || fresh.has(e.t)), g.direction);
    const newContainers = containers.filter((c) => !c._pos || c._members.some((m) => fresh.has(m)));
    FD.fitContainers(newContainers);
    if (newContainers.length && laidOut) { FD.clearContainers(newContainers, plain.filter((n) => fresh.has(n)), g.direction); FD.fitContainers(newContainers); }

    if (laidOut && !base) warnings.push('Mermaid has no positions, so the diagram was laid out automatically — drag shapes to polish it.');
    if (g.ignored.click) warnings.push(`${g.ignored.click} "click" line(s) were kept in the code but never run.`);
    if (g.errors.length) warnings.push(`Line${g.errors.length > 1 ? 's' : ''} ${g.errors.slice(0, 5).join(', ')}${g.errors.length > 5 ? '…' : ''} couldn't be understood and ${g.errors.length > 1 ? 'were' : 'was'} skipped.`);
    const keptPictures = keptNodes.filter((n) => !representable(n)).length;

    // Order: keep the canvas order (z-order) for existing shapes; new containers at the back.
    const strip = (n) => { const c = Object.assign({}, n); delete c._pos; delete c._members; delete c._grp; return c; };
    const newById = new Map(out.map(([n]) => [n.id, n]));
    const ordered = [];
    for (const b of baseNodes) {
      if (newById.has(b.id)) { ordered.push(newById.get(b.id)); newById.delete(b.id); }
      else if (keptNodes.includes(b)) ordered.push(b);
    }
    const added = [...newById.values()];
    const addedContainers = added.filter((n) => containers.includes(n)).sort((a, b) => b.w * b.h - a.w * a.h);
    const nodes = [...addedContainers, ...ordered, ...added.filter((n) => !containers.includes(n))].map(strip);

    const raw = {
      version: FD.SCHEMA_VERSION,
      title: base ? base.title : opts.title || g.title || 'Mermaid diagram',
      settings: base ? base.settings : undefined,
      nodes,
      edges: [...keptEdges, ...edges.map((e) => e.edge)],
    };
    const res = FD.sanitizeDoc(raw, { trusted: !!base });
    return {
      doc: res.doc, warnings: warnings.concat(res.warnings),
      removed: { nodes: removedNodes, edges: removedEdges },
      kept: { pictures: keptPictures, edges: keptEdges.length },
    };
  }
  function detach(e, alive, baseById) {
    const c = FD.clone(e);
    for (const end of ['source', 'target']) {
      const id = c[end].node;
      if (!id || alive.has(id)) continue;
      const n = baseById.get(id);
      const p = c[end].port && Object.hasOwn(FD.PORTS, c[end].port) ? FD.portPoint(n, c[end].port) : { x: n.x + n.w / 2, y: n.y + n.h / 2 };
      c[end] = { x: Math.round(p.x), y: Math.round(p.y) };
    }
    return c;
  }
  const ARROWISH = (a) => (a === 'circle' || a === 'cross' || a === 'none' ? a : 'arrow');

  /** Grow (never shrink) a shape whose label changed so the new text fits. */
  function growToFit(node) {
    const w = node.w, h = node.h;
    FD.fitNodeToText(node);
    node.w = Math.max(w, node.w);
    node.h = Math.max(h, node.h);
  }

  /* ================= document → Mermaid ================= */
  const RESERVED_ID = /^(?:end|subgraph|graph|flowchart|style|class|classDef|click|linkStyle|direction|default)$/; // keywords are case-sensitive: `End` is a fine id
  const VALID_MID = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_]|[-.](?=[\p{L}\p{N}_])){0,63}$/u;
  const validMid = (m) => typeof m === 'string' && VALID_MID.test(m) && !RESERVED_ID.test(m) && !/^[xo]-/.test(m);

  function genId(text, taken) {
    let base = String(text || '').split('\n')[0].replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).slice(0, 3)
      .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join('');
    if (!base || !/^[\p{L}_]/u.test(base)) base = 'n' + base;
    base = base.slice(0, 24);
    if (RESERVED_ID.test(base) || /^[xo]$/.test(base)) base += '_';
    let id = base, k = 2;
    while (taken.has(id)) id = base + k++;
    return id;
  }

  /** Mermaid for a node's shape + label, e.g. `{"Ready?"}` or `@{ shape: doc, label: "Spec" }`. */
  function fmtShape(type, label, quoted) {
    const syn = syntaxFor(type);
    if (syn[0] === '@') return `@{ shape: ${syn.slice(1)}, label: "${escapeLabel(label || ' ')}" }`;
    for (const [open, closers] of BRACKETS) for (const [close] of closers) if (open + close === syn) return open + fmtLabel(label, quoted || open === '>') + close;
    return `[${fmtLabel(label, quoted)}]`;
  }
  function fmtDecl(mid, node) {
    if (node.type === 'process' && node.text === mid && SAFE.test(mid)) return mid;
    return mid + fmtShape(node.type, node.text, false);
  }
  /** Mermaid link token for a connector style (len: extra length of the original token). */
  function fmtToken(st, len = 1) {
    const head = markFor(st.startArrow, true), tail = markFor(st.endArrow, false);
    const thick = st.strokeWidth >= 2.5, dotted = st.dash !== 'solid';
    const extra = Math.max(0, (len || 1) - 1);
    if (dotted) return head + '-' + '.'.repeat(1 + extra) + '-' + tail;
    if (thick) return head + '==' + '='.repeat(extra) + (tail || '=');
    return head + '--' + '-'.repeat(extra) + (tail || '-');
  }
  const fmtEdgeLabel = (t, quoted) => `|${!quoted && !needsQuotes(t) && !t.includes('|') ? t : `"${escapeLabel(t)}"`}|`;
  const fmtEdge = (a, st, label, b) => `${a} ${fmtToken(st)}${label ? fmtEdgeLabel(label) : ''} ${b}`;

  /** Link style of a parsed link, comparable with a connector's. */
  const linkSem = (L) => ({ dotted: L.stroke === 'dotted', thick: L.stroke === 'thick', head: L.head ? (L.head === '<' ? 'arrow' : ARROW_OF[L.head]) : 'none', tail: L.tail ? ARROW_OF[L.tail] : 'none' });
  const edgeSem = (st) => ({ dotted: st.dash !== 'solid', thick: st.strokeWidth >= 2.5, head: ARROWISH(st.startArrow), tail: ARROWISH(st.endArrow) });
  const sameSem = (a, b) => a.dotted === b.dotted && a.thick === b.thick && a.head === b.head && a.tail === b.tail;

  let cache = { text: null, g: null };
  const parseCached = (text) => {
    if (cache.text !== text) cache = { text, g: parse(text) };
    return cache.g;
  };

  /**
   * The diagram as Mermaid, by editing `source` (the code it last came from) as little as
   * possible. Returns { code, mids: Map(nodeId → Mermaid id), notShown: { pictures, edges } }.
   */
  function sync(source, doc) {
    const reps = doc.nodes.filter(representable);
    let P = null;
    if (source && source.trim()) { try { P = parseCached(source); } catch (e) { P = null; } }

    // Mermaid ids: keep the ones the shapes already have, invent readable ones for new shapes.
    const taken = new Set();
    if (P) { for (const v of P.nodes) taken.add(v.id); for (const grp of P.groups) taken.add(grp.id); for (const e of P.edges) if (e.mid) taken.add(e.mid); }
    const mids = new Map();
    const claimed = new Set();
    const groupIds = new Set(P ? P.groups.map((x) => x.id) : []);
    const usable = (n) => validMid(n.mid) || (isContainer(n) && groupIds.has(n.mid));
    for (const n of reps) if (usable(n) && !claimed.has(n.mid)) { mids.set(n.id, n.mid); claimed.add(n.mid); taken.add(n.mid); }
    for (const n of reps) if (!mids.has(n.id)) { const id = genId(n.text, taken); mids.set(n.id, id); taken.add(id); }
    const byMid = new Map(reps.map((n) => [mids.get(n.id), n]));
    const repIds = new Set(reps.map((n) => n.id));
    const dEdges = [];
    let looseEdges = 0;
    for (const e of doc.edges) {
      if (e.source.node && e.target.node && repIds.has(e.source.node) && repIds.has(e.target.node)) dEdges.push({ e, from: mids.get(e.source.node), to: mids.get(e.target.node) });
      else looseEdges++;
    }
    const notShown = { pictures: doc.nodes.length - reps.length, edges: looseEdges };

    // Which container each shape sits in (innermost whose box holds the shape's centre).
    const containers = reps.filter(isContainer);
    const parentOf = new Map();
    const inside = (n, c) => { const b = FD.nodeBounds(n), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return n !== c && cx > c.x && cx < c.x + c.w && cy > c.y && cy < c.y + c.h; };
    for (const n of reps) {
      const owners = containers.filter((c) => inside(n, c) && (!isContainer(n) || c.w * c.h > n.w * n.h));
      if (owners.length) parentOf.set(n, owners.sort((a, b) => a.w * a.h - b.w * b.h)[0]);
    }

    const code = P ? patch(P, { reps, mids, byMid, dEdges, parentOf, containers }) : fresh({ reps, mids, dEdges, parentOf, containers, doc });
    return { code, mids, notShown };
  }

  function fresh({ reps, mids, dEdges, parentOf, containers }) {
    let dx = 0, dy = 0;
    const byId = new Map(reps.map((n) => [n.id, n]));
    for (const { e } of dEdges) {
      const s = byId.get(e.source.node), t = byId.get(e.target.node);
      dx += Math.abs(t.x + t.w / 2 - s.x - s.w / 2); dy += Math.abs(t.y + t.h / 2 - s.y - s.h / 2);
    }
    const lines = [`flowchart ${dx > dy * 1.3 ? 'LR' : 'TD'}`];
    const shapes = reps.filter((n) => !isContainer(n)).sort((a, b) => a.y - b.y || a.x - b.x);
    const emit = (owner, indent) => {
      for (const c of containers.filter((x) => parentOf.get(x) === owner)) {
        lines.push(`${indent}subgraph ${mids.get(c.id)}[${fmtLabel(c.text || 'Group')}]`);
        emit(c, indent + '  ');
        lines.push(`${indent}end`);
      }
      for (const n of shapes.filter((x) => parentOf.get(x) === owner)) lines.push(indent + fmtDecl(mids.get(n.id), n));
    };
    emit(undefined, '  ');
    for (const { e, from, to } of dEdges) lines.push('  ' + fmtEdge(from, e.style, e.label, to));
    return lines.join('\n') + '\n';
  }

  /** Edit the parsed source P so it describes the diagram. */
  function patch(P, D) {
    const t = P.text;
    const edits = [];
    const edit = (start, end, text) => edits.push({ start, end, text });
    const alive = (id) => D.byMid.has(id);
    const aliveVertex = (id) => alive(id) && !isContainer(D.byMid.get(id));
    const lineStartOf = (pos) => t.lastIndexOf('\n', pos - 1) + 1;
    const indentOf = (pos) => { const ls = lineStartOf(pos); const pre = t.slice(ls, pos); return /^[ \t]*$/.test(pre) ? pre : null; };
    /** Remove a statement; the whole line when nothing else is on it. */
    const removeStmt = (st) => {
      const ls = lineStartOf(st.start);
      let le = lineEnd(t, st.end);
      const before = t.slice(ls, st.start), after = t.slice(st.end, le);
      if (/^[ \t]*$/.test(before) && /^[ \t;]*$/.test(after)) edit(ls, Math.min(t.length, le + 1), '');
      else { let e = st.end; while (e < t.length && (t[e] === ' ' || t[e] === '\t')) e++; if (t[e] === ';') e++; edit(st.start, e, ''); }
    };

    // ---- match connectors to links ----
    const byPair = new Map();
    for (const d of D.dEdges) { const k = pairKey(d.from, d.to); if (!byPair.has(k)) byPair.set(k, []); byPair.get(k).push(d); }
    const matched = new Map(); // P edge → D edge
    const usedD = new Set();
    for (const pe of P.edges) {
      if (pe.invisible) continue;
      const cands = (byPair.get(pairKey(pe.from, pe.to)) || []).filter((d) => !usedD.has(d));
      const d = (pe.mid && cands.find((x) => x.e.mid === pe.mid)) || cands.find((x) => !x.e.mid || x.e.mid === pe.mid) || cands[0];
      if (d) { usedD.add(d); matched.set(pe, d); }
    }
    const survives = (pe) => (pe.invisible ? alive(pe.from) && alive(pe.to) : matched.has(pe));
    const edgesOfStmt = new Map();
    for (const pe of P.edges) { if (!edgesOfStmt.has(pe.stmt)) edgesOfStmt.set(pe.stmt, []); edgesOfStmt.get(pe.stmt).push(pe); }

    // ---- node label / shape changes ----
    const vertexById = new Map(P.nodes.map((v) => [v.id, v]));
    const vertexPatch = (occ) => {
      const v = vertexById.get(occ.id);
      const n = D.byMid.get(occ.id);
      if (!v || !n || isContainer(n)) return null;
      const label = v.label !== null ? v.label : v.id;
      const labelChanged = n.text !== label;
      const typeChanged = typeForSyntax(v.syntax) !== n.type && syntaxFor(n.type) !== (v.syntax || '[]');
      if (!labelChanged && !typeChanged) return null;
      if (v.def === occ && occ.shape) {
        if (!typeChanged) return { start: occ.shape.labelStart, end: occ.shape.labelEnd, text: fmtLabel(n.text, occ.shape.quoted || occ.shape.open === '>') };
        return { start: occ.shape.start, end: occ.shape.end, text: fmtShape(n.type, n.text, occ.shape.quoted) };
      }
      if (v.def === occ && occ.meta) {
        const syn = syntaxFor(n.type);
        if (typeChanged && syn[0] !== '@') return { start: occ.meta.start, end: occ.meta.end, text: fmtShape(n.type, n.text, true) };
        const pairs = occ.meta.pairs.slice();
        const setPair = (key, value) => { const p = pairs.find((x) => x.key === key); if (p) p.value = value; else pairs.push({ key, value }); };
        if (typeChanged) setPair('shape', syn.slice(1));
        if (labelChanged) setPair('label', `"${escapeLabel(n.text || ' ')}"`);
        return { start: occ.meta.start, end: occ.meta.end, text: `@{ ${pairs.map((p) => `${p.key}: ${p.value}`).join(', ')} }` };
      }
      if (!v.def && v.occs[0] === occ) return { start: occ.idEnd, end: occ.idEnd, text: fmtShape(n.type, n.text, false) };
      return null;
    };
    const occText = (occ) => {
      const p = vertexPatch(occ);
      if (!p) return t.slice(occ.start, occ.end);
      return t.slice(occ.start, p.start) + p.text + t.slice(p.end, occ.end);
    };

    // ---- link label / style changes ----
    const linkPatch = (L, d) => {
      const st = d.e.style, label = d.e.label || '';
      const styleSame = sameSem(linkSem(L), edgeSem(st));
      if (styleSame && label === L.label) return null;
      if (styleSame && L.labelForm === 'pipe' && label) return { start: L.labelStart, end: L.labelEnd, text: fmtEdgeLabel(label, L.quoted).slice(1, -1) };
      if (styleSame && L.labelForm === 'inline' && label) return { start: L.labelStart, end: L.labelEnd, text: L.quoted || needsQuotes(label) ? `"${escapeLabel(label)}"` : label };
      return { start: L.tokStart, end: L.end, text: fmtToken(st, L.len) + (label ? fmtEdgeLabel(label, L.quoted) : '') };
    };
    const linkText = (L, d) => {
      const p = d ? linkPatch(L, d) : null;
      if (!p) return t.slice(L.start, L.end);
      return t.slice(L.start, p.start) + p.text + t.slice(p.end, L.end);
    };

    // ---- statements ----
    const deletedGroups = new Set();
    const emittedDefs = new Set();
    P.stmts.forEach((st, si) => {
      if (st.kind === 'graph') {
        const pes = edgesOfStmt.get(si) || [];
        const occs = st.groups.flat();
        const intactLinks = st.links.map((L, li) => {
          const list = pes.filter((pe) => pe.link === li);
          if (!list.every(survives)) return false;
          if (st.groups[li].some((o) => !alive(o.id)) || st.groups[li + 1].some((o) => !alive(o.id))) return false;
          // every pair sharing this link must want the same change
          const texts = new Set(list.filter((pe) => !pe.invisible).map((pe) => linkText(L, matched.get(pe))));
          return texts.size <= 1;
        });
        const allIntact = intactLinks.every(Boolean) && occs.every((o) => alive(o.id));
        if (allIntact) {
          for (const o of occs) { const p = vertexPatch(o); if (p) edit(p.start, p.end, p.text); if (o.shape || o.meta) emittedDefs.add(o); }
          st.links.forEach((L, li) => {
            const pe = pes.find((x) => x.link === li && !x.invisible);
            const p = pe ? linkPatch(L, matched.get(pe)) : null;
            if (p) edit(p.start, p.end, p.text);
          });
          return;
        }
        // Rebuild: keep intact runs verbatim, write surviving single links out, drop the rest.
        const pieces = [];
        const used = new Set();
        const sliceRun = (a, b) => {
          let s = '';
          for (let gi = a; gi <= b; gi++) {
            if (gi > a) {
              const L = st.links[gi - 1];
              const pe = pes.find((x) => x.link === gi - 1 && !x.invisible);
              s += t.slice(st.groups[gi - 1][st.groups[gi - 1].length - 1].end, L.start) + linkText(L, pe && matched.get(pe)) + t.slice(L.end, st.groups[gi][0].start);
            }
            const grp = st.groups[gi];
            grp.forEach((o, oi) => { if (oi) s += t.slice(grp[oi - 1].end, o.start); s += occText(o); used.add(o); });
          }
          return s;
        };
        let runStart = 0;
        for (let li = 0; li <= st.links.length; li++) {
          if (li < st.links.length && intactLinks[li]) continue;
          if (li > runStart) pieces.push({ at: st.groups[runStart][0].start, text: sliceRun(runStart, li) });
          if (li < st.links.length) {
            const L = st.links[li];
            for (const pe of pes.filter((x) => x.link === li && survives(x))) {
              const a = st.groups[li].find((o) => o.id === pe.from), b = st.groups[li + 1].find((o) => o.id === pe.to);
              const first = (o) => { if (used.has(o)) return o.id; used.add(o); return occText(o); };
              pieces.push({ at: a.start, text: `${first(a)} ${linkText(L, matched.get(pe)).trim()} ${first(b)}` });
            }
          }
          runStart = li + 1;
        }
        // shapes declared here that survive but were left out: keep their declaration
        for (const o of occs) {
          if (used.has(o) || !aliveVertex(o.id)) continue;
          const v = vertexById.get(o.id);
          const elsewhere = v.occs.some((x) => x !== o && !occs.includes(x));
          if (v.def === o || !elsewhere) { pieces.push({ at: o.start, text: occText(o) }); used.add(o); }
        }
        if (!pieces.length) { removeStmt(st); return; }
        const ind = indentOf(st.start);
        pieces.sort((x, y) => x.at - y.at);
        edit(st.start, st.end, pieces.map((x) => x.text).join(ind !== null ? '\n' + ind : '; '));
        return;
      }
      if (st.kind === 'subgraph') {
        const grp = st.group;
        if (!grp) return;
        const c = D.byMid.get(grp.id);
        if (!c || !isContainer(c)) {
          deletedGroups.add(grp.id);
          removeStmt(st);
          if (grp.endStmt >= 0) removeStmt(P.stmts[grp.endStmt]);
          return;
        }
        if ((c.text || '') !== grp.title) {
          if (st.form === 'bracket' || st.form === 'quoted' || st.form === 'text') {
            const [a, b] = st.titleSpan;
            const txt = st.form === 'bracket' ? fmtLabel(c.text, st.quoted) : st.form === 'quoted' ? `"${escapeLabel(c.text)}"` : fmtLabel(c.text, false);
            edit(a, b, st.form === 'text' && needsQuotes(c.text) ? `"${escapeLabel(c.text)}"` : txt);
          } else if (st.form === 'id') {
            edit(st.idSpan[1], st.idSpan[1], `[${fmtLabel(c.text, false)}]`);
          }
        }
        return;
      }
      if (st.kind === 'other' && (st.keyword === 'style' || st.keyword === 'click' || st.keyword === 'class') && st.refs.length) {
        const keep = st.refs.filter((id) => alive(id) || !vertexById.has(id) && !P.groups.some((x) => x.id === id));
        if (!keep.length) removeStmt(st);
        else if (keep.length < st.refs.length && st.keyword === 'class') {
          const tok = firstToken(t.slice(st.start, st.end), 'class'.length);
          if (tok) edit(st.start + tok.start, st.start + tok.end, keep.join(','));
        }
        return;
      }
      if (st.kind === 'edgemeta') {
        const pe = P.edges.find((x) => x.mid === st.ref);
        if (pe ? !survives(pe) : !alive(st.ref)) removeStmt(st);
      }
    });

    // ---- additions ----
    const existing = new Set([...P.nodes.map((v) => v.id), ...P.groups.map((x) => x.id)]);
    const isNew = (n) => !existing.has(D.mids.get(n.id));
    const unit = (() => {
      const st = P.stmts.find((s) => s.kind === 'graph' || s.kind === 'subgraph');
      const ind = st ? indentOf(st.start) : null;
      return ind && ind.length ? ind : '  ';
    })();
    // inside existing subgraphs: new shapes go just before that subgraph's `end`
    const groupEnd = new Map(P.groups.filter((x) => !deletedGroups.has(x.id) && x.endStmt >= 0).map((x) => [x.id, P.stmts[x.endStmt]]));
    const insideNew = [];
    const topLines = [];
    const declared = new Set();
    const newContainers = D.containers.filter(isNew);
    const emitContainer = (c, indent, out) => {
      declared.add(c);
      out.push(`${indent}subgraph ${D.mids.get(c.id)}[${fmtLabel(c.text || 'Group')}]`);
      for (const k of D.containers.filter((x) => D.parentOf.get(x) === c && isNew(x))) emitContainer(k, indent + unit, out);
      for (const n of D.reps.filter((x) => D.parentOf.get(x) === c && !isContainer(x))) {
        declared.add(n);
        out.push(indent + unit + (isNew(n) ? fmtDecl(D.mids.get(n.id), n) : D.mids.get(n.id)));
      }
      out.push(`${indent}end`);
    };
    for (const c of newContainers) {
      const owner = D.parentOf.get(c);
      if (owner && !isNew(owner)) {
        if (!groupEnd.has(D.mids.get(owner.id))) continue;
        const lines = [];
        const endSt = groupEnd.get(D.mids.get(owner.id));
        emitContainer(c, (indentOf(endSt.start) || '') + unit, lines);
        insideNew.push({ at: lineStartOf(endSt.start), text: lines.join('\n') + '\n' });
      } else if (!owner) emitContainer(c, unit, topLines);
    }
    for (const n of D.reps) {
      if (isContainer(n) || !isNew(n) || declared.has(n)) continue;
      const owner = D.parentOf.get(n);
      const endSt = owner && !isNew(owner) && groupEnd.get(D.mids.get(owner.id));
      if (endSt) insideNew.push({ at: lineStartOf(endSt.start), text: (indentOf(endSt.start) || '') + unit + fmtDecl(D.mids.get(n.id), n) + '\n' });
      else topLines.push(unit + fmtDecl(D.mids.get(n.id), n));
    }
    for (const d of D.dEdges) if (!usedD.has(d)) topLines.push(unit + fmtEdge(d.from, d.e.style, d.e.label, d.to));
    for (const x of insideNew) edit(x.at, x.at, x.text);
    if (topLines.length) {
      // after the last top-level node/link/subgraph statement (before trailing style lines)
      let at = null;
      let depth = 0;
      P.stmts.forEach((st) => {
        if (st.kind === 'subgraph') depth++;
        if (st.kind === 'end') { depth = Math.max(0, depth - 1); if (!depth) at = st.end; }
        if ((st.kind === 'graph' || st.kind === 'header' || st.kind === 'error') && depth === 0) at = st.end;
      });
      if (at === null) at = 0;
      at = lineEnd(t, at);
      const prefix = at > 0 && at === t.length && t[at - 1] !== '\n' ? '\n' : at < t.length ? '\n' : '';
      edit(at, at, prefix + topLines.join('\n') + (at < t.length ? '' : '\n'));
    }

    let out = apply(t, edits);
    out = renumberLinkStyles(P, out, survives);
    return P.fence.before + out + P.fence.after;
  }

  function apply(text, edits) {
    edits.sort((a, b) => b.start - a.start || b.end - a.end);
    let out = text;
    let limit = Infinity;
    for (const e of edits) {
      if (e.end > limit) continue; // overlapping edit: keep the first (outer) one
      out = out.slice(0, e.start) + e.text + out.slice(e.end);
      limit = e.start;
    }
    return out;
  }

  /** linkStyle refers to links by position: follow links that moved, drop ones that are gone. */
  function renumberLinkStyles(P, text, survives) {
    const ls = P.stmts.filter((s) => s.kind === 'other' && s.keyword === 'linkStyle');
    if (!ls.length) return text;
    let N;
    try { N = parse(text); } catch (e) { return text; }
    const seen = new Map();
    const keyed = (list) => list.map((e) => { const k = pairKey(e.from, e.to); const i = seen.get(k) || 0; seen.set(k, i + 1); return k + '\u0000' + i; });
    const oldKeys = keyed(P.edges); seen.clear();
    const newKeys = keyed(N.edges);
    const newIndex = new Map(newKeys.map((k, i) => [k, i]));
    const map = P.edges.map((pe, i) => (survives(pe) && newIndex.has(oldKeys[i]) ? newIndex.get(oldKeys[i]) : -1));
    const edits = [];
    for (const st of N.stmts.filter((s) => s.kind === 'other' && s.keyword === 'linkStyle')) {
      const src = text.slice(st.start, st.end);
      const tok = firstToken(src, 'linkStyle'.length);
      if (!tok || !/^\d+(,\d+)*$/.test(tok.text)) continue; // `default` or malformed: leave alone
      const nums = tok.text.split(',').map((x) => +x).map((i) => (i < map.length ? map[i] : -1)).filter((i) => i >= 0);
      if (!nums.length) { const ls2 = text.lastIndexOf('\n', st.start - 1) + 1; edits.push({ start: ls2, end: Math.min(text.length, lineEnd(text, st.end) + 1), text: '' }); }
      else edits.push({ start: st.start + tok.start, end: st.start + tok.end, text: nums.join(',') });
    }
    return apply(text, edits);
  }

  const stringify = (doc) => {
    const r = sync('', doc);
    const back = new Map([...r.mids].map(([id, mid]) => [mid, id]));
    return { code: r.code, idMap: back };
  };

  FD.mermaid = {
    looksLike: (text) => {
      const s = String(text || '').slice(0, 65536);
      if (/```[ \t]*mermaid/i.test(s.slice(0, 4096))) return true;
      const body = unfence(s).text;
      const at = skipPreamble(body);
      return /^(flowchart-elk|flowchart|graph)(?:[ \t]+(TB|TD|BT|LR|RL))?[ \t]*(?:;|\r?\n|$)/i.test(body.slice(at, at + 40));
    },
    isOtherDiagram: (text) => { const body = unfence(String(text || '').slice(0, 65536)).text; const at = skipPreamble(body); return OTHER_DIAGRAM.test(body.slice(at, at + 64)); },
    parse, toDoc, sync, stringify, tokenFor, syntaxFor, typeForSyntax, cleanLabel, validMid,
  };
})();
