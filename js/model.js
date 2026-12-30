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
    version: FD.SCHEMA_VERSION,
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
      x: Math.round(x), y: Math.round(y), w, h, rotation: 0,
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
  store.dirty = () => !!store.doc && snapshot() !== store.lastSnapshot;
  store.canUndo = () => store.undoStack.length > 0;
  store.canRedo = () => store.redoStack.length > 0;

  /* ---------- persistence ----------
   * Autosave goes to IndexedDB (hundreds of MB available, so pictures don't break it).
   * localStorage (~5 MB) is only a fallback when IndexedDB is unavailable, and the old
   * localStorage copy is migrated into IndexedDB on first load.
   */
  const IDB_NAME = 'flowchartdev', IDB_STORE = 'docs', IDB_KEY = 'current';
  let dbPromise = null;
  const openDB = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      let req;
      try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB error'));
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    dbPromise.catch(() => {});
    return dbPromise;
  };
  const idb = (mode, fn) => openDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, mode);
    const req = fn(tx.objectStore(IDB_STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction failed'));
  }));
  FD.storage = {
    get: (key) => idb('readonly', (os) => os.get(key)),
    set: (key, value) => idb('readwrite', (os) => os.put(value, key)),
  };

  store.saveState = 'saved';
  const saveListeners = new Set();
  store.onSave = (fn) => saveListeners.add(fn);
  const setSaveState = (state, detail) => { store.saveState = state; saveListeners.forEach((fn) => fn(state, detail)); };

  let saveSeq = 0;
  const writeNow = async () => {
    const seq = ++saveSeq;
    const json = JSON.stringify(store.doc);
    try {
      await FD.storage.set(IDB_KEY, json);
      if (seq === saveSeq) setSaveState('saved');
    } catch (e) {
      try {
        localStorage.setItem(STORAGE_KEY, json);
        if (seq === saveSeq) setSaveState('saved');
      } catch (e2) {
        const quota = /quota/i.test(String((e && e.name) || '') + String((e2 && e2.name) || ''));
        if (seq === saveSeq) setSaveState('error', quota ? 'Browser storage is full — save a .json file to keep your work.' : 'Auto-save is unavailable in this browser — save a .json file to keep your work.');
      }
    }
  };
  const saveSoon = FD.debounce(writeNow, 300);
  store.save = () => { setSaveState('saving'); saveSoon(); };
  store.flush = () => writeNow();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && store.saveState === 'saving') writeNow(); });

  // every document that enters the editor goes through the strict sanitizer
  const normalize = (raw) => {
    try { return FD.sanitizeDoc(raw, { strict: false }).doc; } catch (e) { return blankDoc(); }
  };

  /** Replace the whole document (open file / new / restore). */
  store.load = (raw, { keepHistory = false, persist = true } = {}) => {
    store.doc = normalize(raw);
    if (!keepHistory) { store.undoStack = []; store.redoStack = []; }
    store.lastSnapshot = snapshot();
    if (persist) store.save();
    store.emit('load');
  };

  store.newDoc = (opts) => store.load(blankDoc(), opts);
  store.blankDoc = blankDoc;

  /** Replace the diagram with an already-sanitized document as one undo step. */
  store.replaceDoc = (doc) => {
    store.doc.title = doc.title;
    store.doc.settings = doc.settings;
    store.doc.nodes = doc.nodes;
    store.doc.edges = doc.edges;
    store.commit();
    store.emit('load');
  };

  store.exportJSON = () => JSON.stringify(store.doc, null, 2);

  /** Load the autosaved diagram. Resolves true when one was found. */
  store.restore = async () => {
    let saved = null;
    try { saved = await FD.storage.get(IDB_KEY); } catch (e) { /* no IndexedDB: try localStorage */ }
    let legacy = null;
    try { legacy = localStorage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    const text = saved || legacy;
    if (!text) return false;
    try { store.load(FD.parseJSON(text)); } catch (e) { return false; } // corrupt storage
    // migrate the old localStorage copy into IndexedDB to free the small quota
    if (!saved && legacy) {
      try { await FD.storage.set(IDB_KEY, legacy); localStorage.removeItem(STORAGE_KEY); } catch (e) { /* keep using localStorage */ }
    }
    return true;
  };

})();
