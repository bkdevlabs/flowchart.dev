/* flowchart.dev — diagram model, undo history and persistence */
(function () {
  'use strict';
  const FD = window.FD;
  const STORAGE_KEY = 'flowchartdev.diagram.v2';
  const MAX_HISTORY = 100;

  const store = (FD.store = {
    doc: null,
    listeners: new Set(),
    undoStack: [],
    redoStack: [],
    lastSnapshot: null,
    edgeDefaults: { route: 'orthogonal', endArrow: 'arrow' },
  });

  const blankDoc = () => ({
    version: 2,
    title: 'Untitled diagram',
    nodes: [],
    edges: [],
    settings: { grid: true, snap: true, background: '#ffffff' },
  });

  /* ---------- events ---------- */
  store.on = (fn) => store.listeners.add(fn);
  store.emit = (reason) => store.listeners.forEach((fn) => fn(reason));

  /* ---------- lookup ---------- */
  store.node = (id) => store.doc.nodes.find((n) => n.id === id);
  store.edge = (id) => store.doc.edges.find((e) => e.id === id);
  store.item = (id) => store.node(id) || store.edge(id);
  store.nodeMap = () => new Map(store.doc.nodes.map((n) => [n.id, n]));

  /* ---------- creation ---------- */
  store.makeNode = (type, x, y, extra = {}) => {
    const def = FD.shapeDef(type);
    const w = extra.w || def.w, h = extra.h || def.h;
    return {
      id: FD.uid(),
      type: def.id,
      x: Math.round(x), y: Math.round(y), w, h,
      text: extra.text !== undefined ? extra.text : def.text !== undefined ? def.text : '',
      style: Object.assign({}, FD.DEFAULT_STYLE, def.style || {}, extra.style || {}),
    };
  };

  store.addNode = (node) => {
    // containers go to the back so the shapes dropped onto them stay visible
    if (FD.shapeDef(node.type).container) store.doc.nodes.unshift(node);
    else store.doc.nodes.push(node);
    return node;
  };

  store.makeEdge = (source, target, extra = {}) => ({
    id: FD.uid(),
    source, target,
    label: extra.label || '',
    style: Object.assign({}, FD.DEFAULT_EDGE_STYLE, store.edgeDefaults, extra.style || {}),
  });

  store.addEdge = (edge) => { store.doc.edges.push(edge); return edge; };

  /** Remove items by id; edges attached to removed nodes are removed too. */
  store.remove = (ids) => {
    const set = new Set(ids);
    store.doc.nodes = store.doc.nodes.filter((n) => !set.has(n.id));
    const alive = new Set(store.doc.nodes.map((n) => n.id));
    store.doc.edges = store.doc.edges.filter(
      (e) => !set.has(e.id) && (!e.source.node || alive.has(e.source.node)) && (!e.target.node || alive.has(e.target.node))
    );
  };

  /* ---------- history ---------- */
  const snapshot = () => JSON.stringify({ nodes: store.doc.nodes, edges: store.doc.edges });

  /** Record the current state as an undo step (no-op if nothing changed). */
  store.commit = () => {
    const snap = snapshot();
    if (snap === store.lastSnapshot) return;
    if (store.lastSnapshot !== null) {
      store.undoStack.push(store.lastSnapshot);
      if (store.undoStack.length > MAX_HISTORY) store.undoStack.shift();
    }
    store.redoStack = [];
    store.lastSnapshot = snap;
    store.save();
    store.emit('commit');
  };

  const restore = (snap) => {
    const data = JSON.parse(snap);
    store.doc.nodes = data.nodes;
    store.doc.edges = data.edges;
    store.lastSnapshot = snap;
    store.save();
    store.emit('history');
  };

  store.undo = () => {
    // discard uncommitted edits first
    if (snapshot() !== store.lastSnapshot) { restore(store.lastSnapshot); return; }
    if (!store.undoStack.length) return;
    store.redoStack.push(store.lastSnapshot);
    restore(store.undoStack.pop());
  };
  store.redo = () => {
    if (!store.redoStack.length) return;
    store.undoStack.push(store.lastSnapshot);
    restore(store.redoStack.pop());
  };
  store.canUndo = () => store.undoStack.length > 0;
  store.canRedo = () => store.redoStack.length > 0;

  /* ---------- persistence ---------- */
  store.save = FD.debounce(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store.doc)); } catch (e) { /* storage full or disabled */ }
  }, 300);

  const normalize = (raw) => {
    const doc = blankDoc();
    if (!raw || typeof raw !== 'object') return doc;
    if (typeof raw.title === 'string') doc.title = raw.title;
    Object.assign(doc.settings, raw.settings || {});
    doc.nodes = (Array.isArray(raw.nodes) ? raw.nodes : [])
      .filter((n) => n && typeof n === 'object' && isFinite(n.x) && isFinite(n.y))
      .map((n) => {
        const def = FD.shapeDef(n.type);
        return {
          id: String(n.id || FD.uid()), type: def.id,
          x: +n.x, y: +n.y, w: Math.max(10, +n.w || def.w), h: Math.max(10, +n.h || def.h),
          text: typeof n.text === 'string' ? n.text : '',
          style: Object.assign({}, FD.DEFAULT_STYLE, def.style || {}, n.style || {}),
        };
      });
    const ids = new Set(doc.nodes.map((n) => n.id));
    const end = (e) => {
      if (e && e.node && ids.has(String(e.node))) return { node: String(e.node), port: FD.PORTS[e.port] ? e.port : null };
      if (e && isFinite(e.x) && isFinite(e.y)) return { x: +e.x, y: +e.y };
      return null;
    };
    doc.edges = (Array.isArray(raw.edges) ? raw.edges : [])
      .map((e) => e && ({
        id: String(e.id || FD.uid()), source: end(e.source), target: end(e.target),
        label: typeof e.label === 'string' ? e.label : '',
        style: Object.assign({}, FD.DEFAULT_EDGE_STYLE, e.style || {}),
      }))
      .filter((e) => e && e.source && e.target);
    return doc;
  };

  /** Replace the whole document (open file / new / restore). */
  store.load = (raw, { keepHistory = false } = {}) => {
    store.doc = normalize(raw);
    if (!keepHistory) { store.undoStack = []; store.redoStack = []; }
    store.lastSnapshot = snapshot();
    store.save();
    store.emit('load');
  };

  store.newDoc = () => store.load(blankDoc());

  store.exportJSON = () => JSON.stringify(store.doc, null, 2);

  store.restore = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) { store.load(JSON.parse(saved)); return true; }
    } catch (e) { /* corrupt storage: fall through to sample */ }
    return false;
  };

  /** A small starter diagram shown on the very first visit. */
  store.sample = () => {
    const mk = (type, x, y, text, style) => store.makeNode(type, x, y, { text, style });
    const start = mk('terminator', 200, 40, 'Start', { fill: '#dcfce7', stroke: '#16a34a' });
    const input = mk('data', 200, 140, 'Read request');
    const check = mk('decision', 200, 240, 'Is it valid?', { fill: '#fef9c3', stroke: '#ca8a04' });
    const proc = mk('process', 200, 380, 'Process request');
    const err = mk('process', 400, 255, 'Show error', { fill: '#fee2e2', stroke: '#dc2626' });
    const end = mk('terminator', 200, 490, 'End', { fill: '#dcfce7', stroke: '#16a34a' });
    const doc = blankDoc();
    doc.title = 'My first flowchart';
    doc.nodes = [start, input, check, proc, err, end];
    const e = (a, b, label, sp, tp) => store.makeEdge({ node: a.id, port: sp || null }, { node: b.id, port: tp || null }, { label });
    doc.edges = [
      e(start, input), e(input, check), e(check, proc, 'Yes', 's', 'n'), e(check, err, 'No', 'e', 'w'),
      e(err, input, '', 'n', 'e'), e(proc, end),
    ];
    store.load(doc);
  };
})();
