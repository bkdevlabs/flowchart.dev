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
  // The Mermaid source is part of a step: undo puts back the code that matched the shapes.
  const snapshot = () => JSON.stringify({ nodes: store.doc.nodes, edges: store.doc.edges, mermaid: store.doc.mermaid || '' });

  /** Record the current state as an undo step (no-op if nothing changed). */
  store.commit = () => {
    const L = FD.LIMITS;
    if (store.doc.nodes.length > L.nodes || store.doc.edges.length > L.edges) {
      // Refuse the change rather than save something that can't be opened again.
      if (store.lastSnapshot !== null) restore(store.lastSnapshot, false);
      FD.toast && FD.toast(`Diagrams can have at most ${L.nodes.toLocaleString()} shapes and ${L.edges.toLocaleString()} connectors — that change was undone.`, { error: true, ms: 6000 });
      return false;
    }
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

  const restore = (snap, persist = true) => {
    const data = JSON.parse(snap);
    store.doc.nodes = data.nodes;
    store.doc.edges = data.edges;
    if (data.mermaid) store.doc.mermaid = data.mermaid; else delete store.doc.mermaid;
    store.lastSnapshot = snap;
    if (persist) store.save();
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

  /**
   * Bookkeeping that belongs to the current step rather than being a step of its own
   * (e.g. remembering the Mermaid ids the code drawer gave new shapes). Saved, not undoable.
   */
  store.amend = (fn) => {
    const wasClean = snapshot() === store.lastSnapshot;
    fn(store.doc);
    if (wasClean) store.lastSnapshot = snapshot();
    store.save();
  };
  store.canUndo = () => store.undoStack.length > 0;
  store.canRedo = () => store.redoStack.length > 0;

  /* ---------- persistence ----------
   * Autosave goes to IndexedDB (hundreds of MB available, so pictures don't break it).
   * Every saved copy is a record { json, savedAt, tab }:
   *  - localStorage holds a copy only when IndexedDB fails, or as an emergency copy written
   *    synchronously when the page is closed with a save still pending. On load the newest
   *    record wins, whichever store it is in.
   *  - Tabs tell each other about saves (BroadcastChannel). A tab that isn't being used
   *    picks up the other tab's version, and a focused tab checks for one before it saves,
   *    so two tabs never silently overwrite each other.
   *  - A saved copy that can't be opened is kept under a backup key, never overwritten.
   */
  const IDB_NAME = 'flowchartdev', IDB_STORE = 'docs', IDB_KEY = 'current', BACKUP_KEY = 'backup';
  const LS_KEY = 'flowchartdev.autosave';
  const TAB = FD.uid();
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
    dbPromise.catch(() => { dbPromise = null; });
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
    del: (key) => idb('readwrite', (os) => os.delete(key)),
  };

  /** Normalise a stored value (current record, or a bare JSON string from older versions). */
  const asRecord = (v, from) => {
    if (typeof v === 'string') return v ? { json: v, savedAt: 0, tab: null, from } : null;
    if (v && typeof v === 'object' && typeof v.json === 'string') {
      return { json: v.json, savedAt: Number.isFinite(+v.savedAt) ? +v.savedAt : 0, tab: typeof v.tab === 'string' ? v.tab : null, from };
    }
    return null;
  };
  const readIDB = async () => { try { return asRecord(await FD.storage.get(IDB_KEY), 'idb'); } catch (e) { return null; } };
  const readLS = () => {
    try {
      const s = localStorage.getItem(LS_KEY);
      if (s) return asRecord(FD.parseJSON(s), 'ls');
      return asRecord(localStorage.getItem(STORAGE_KEY), 'legacy');
    } catch (e) { return null; }
  };
  const clearLS = (upTo) => {
    try {
      const r = readLS();
      if (r && r.from === 'ls' && r.savedAt <= upTo) localStorage.removeItem(LS_KEY);
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* ignore */ }
  };
  /** The newest saved copy in either store. */
  store.latestSaved = async () => {
    const a = await readIDB(), b = readLS();
    if (!a || !b) return a || b;
    return b.savedAt > a.savedAt ? b : a;
  };

  store.saveState = 'saved';
  const saveListeners = new Set();
  store.onSave = (fn) => saveListeners.add(fn);
  const setSaveState = (state, detail) => { store.saveState = state; saveListeners.forEach((fn) => fn(state, detail)); };
  const remoteListeners = new Set();
  /** Called when another tab's newer version replaced this tab's diagram. */
  store.onRemote = (fn) => remoteListeners.add(fn);

  let base = 0;        // savedAt of the saved version this tab's diagram is built on
  let changeSeq = 0;   // bumps on every change
  let savedSeq = 0;    // changeSeq covered by the last successful write
  let writing = null;  // the write in flight (writes never overlap)
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('flowchartdev') : null;
  const pending = () => changeSeq !== savedSeq;
  const record = () => ({ json: JSON.stringify(store.doc), savedAt: Math.max(Date.now(), base + 1), tab: TAB });

  async function writeOnce() {
    const seq = changeSeq;
    const cur = await readIDB();
    if (cur && cur.tab && cur.tab !== TAB && cur.savedAt > base) {
      // Another tab saved since this tab last synced: keep that copy rather than lose it.
      try { await FD.storage.set(BACKUP_KEY, { json: cur.json, savedAt: cur.savedAt, tab: cur.tab }); } catch (e) { /* ignore */ }
      remoteListeners.forEach((fn) => fn('conflict'));
    }
    const rec = record();
    try {
      await FD.storage.set(IDB_KEY, rec);
      clearLS(rec.savedAt);
    } catch (e) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(rec));
      } catch (e2) {
        const quota = /quota/i.test(String((e && e.name) || '') + String((e2 && e2.name) || ''));
        setSaveState('error', quota ? 'Browser storage is full — save a .json file to keep your work.' : 'Auto-save is unavailable in this browser — save a .json file to keep your work.');
        return;
      }
    }
    base = rec.savedAt;
    savedSeq = seq;
    if (channel) channel.postMessage({ type: 'saved', tab: TAB, savedAt: rec.savedAt });
    if (!pending()) setSaveState('saved');
  }
  const writeNow = () => {
    if (!writing) {
      writing = (async () => {
        try { do { await writeOnce(); } while (pending() && store.saveState !== 'error'); } finally { writing = null; }
      })();
    }
    return writing;
  };
  const saveSoon = FD.debounce(writeNow, 250);
  store.save = () => { changeSeq++; setSaveState('saving'); saveSoon(); };
  store.flush = () => writeNow();

  /** Synchronous last-chance copy when the page goes away with changes not yet written. */
  const emergencySave = () => {
    if (!pending()) return;
    try { localStorage.setItem(LS_KEY, JSON.stringify(record())); } catch (e) { /* too big for localStorage */ }
    writeNow();
  };
  window.addEventListener('pagehide', emergencySave);
  window.addEventListener('beforeunload', emergencySave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') emergencySave(); });
  window.addEventListener('blur', () => { if (pending()) writeNow(); });

  /* ---------- other tabs ---------- */
  /** Take over another tab's newer saved version (undoable). */
  async function syncFromOtherTabs() {
    if (pending() || store.dirty()) return false;
    const rec = await store.latestSaved();
    if (!rec || rec.savedAt <= base || rec.tab === TAB) return false;
    if (pending() || store.dirty()) return false;
    let doc;
    try { doc = FD.sanitizeDoc(FD.parseJSON(rec.json), { strict: false, trusted: true }).doc; } catch (e) { return false; }
    if (store.lastSnapshot !== null) {
      store.undoStack.push(store.lastSnapshot);
      if (store.undoStack.length > MAX_HISTORY) store.undoStack.shift();
    }
    store.redoStack = [];
    store.doc = doc;
    store.lastSnapshot = snapshot();
    base = rec.savedAt;
    store.emit('load');
    remoteListeners.forEach((fn) => fn('synced'));
    return true;
  }
  store.syncFromOtherTabs = syncFromOtherTabs;
  if (channel) {
    channel.onmessage = (ev) => {
      const m = ev.data;
      if (!m || m.type !== 'saved' || m.tab === TAB || !(m.savedAt > base)) return;
      // Mirror right away unless this tab is the one being edited; then it syncs on next focus.
      if (!document.hasFocus() || !pending()) syncFromOtherTabs();
    };
  }
  window.addEventListener('focus', () => syncFromOtherTabs());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncFromOtherTabs(); });

  // every document that enters the editor goes through the strict sanitizer
  const normalize = (raw, trusted) => FD.sanitizeDoc(raw, { strict: false, trusted }).doc;

  /** Replace the whole document (open file / new / restore). Throws ImportError for non-diagrams. */
  store.load = (raw, { keepHistory = false, persist = true, trusted = false } = {}) => {
    const doc = normalize(raw, trusted);
    store.doc = doc;
    if (!keepHistory) { store.undoStack = []; store.redoStack = []; }
    store.lastSnapshot = snapshot();
    if (persist) store.save();
    store.emit('load');
  };

  store.newDoc = (opts) => store.load(blankDoc(), opts);
  store.blankDoc = blankDoc;

  /** Replace the diagram with an already-sanitized document as one undo step. */
  store.replaceDoc = (doc) => {
    const prev = { title: store.doc.title, settings: store.doc.settings, nodes: store.doc.nodes, edges: store.doc.edges, mermaid: store.doc.mermaid };
    store.doc.title = doc.title;
    store.doc.settings = doc.settings;
    store.doc.nodes = doc.nodes;
    store.doc.edges = doc.edges;
    if (doc.mermaid) store.doc.mermaid = doc.mermaid; else delete store.doc.mermaid;
    if (store.commit() === false) { Object.assign(store.doc, prev); if (!prev.mermaid) delete store.doc.mermaid; return false; }
    store.emit('load');
    return true;
  };

  store.exportJSON = () => JSON.stringify(store.doc, null, 2);

  /**
   * Load the autosaved diagram. Resolves 'restored', 'empty', or 'failed' (the saved copy
   * couldn't be opened: it is kept as a backup, and nothing is written until the next change).
   */
  store.restore = async () => {
    const rec = await store.latestSaved();
    if (!rec) return 'empty';
    try {
      const raw = FD.parseJSON(rec.json);
      FD.checkRenderable(FD.sanitizeDoc(raw, { strict: false, trusted: true }).doc);
      store.load(raw, { persist: false, trusted: true });
    } catch (e) {
      try { await FD.storage.set(BACKUP_KEY, { json: rec.json, savedAt: rec.savedAt, tab: rec.tab }); } catch (e2) {
        try { localStorage.setItem(LS_KEY + '.backup', rec.json); } catch (e3) { /* ignore */ }
      }
      store.newDoc({ persist: false });
      base = rec.savedAt;
      return 'failed';
    }
    base = rec.savedAt;
    // move a localStorage copy (fallback, emergency or legacy) into IndexedDB
    if (rec.from !== 'idb') {
      try { await FD.storage.set(IDB_KEY, { json: rec.json, savedAt: rec.savedAt || Date.now(), tab: TAB }); clearLS(rec.savedAt); } catch (e) { /* keep using localStorage */ }
    }
    return 'restored';
  };

  /** The copy kept by restore() or a two-tab conflict, as JSON text (or null). */
  store.backup = async () => {
    try { const r = asRecord(await FD.storage.get(BACKUP_KEY), 'idb'); if (r) return r.json; } catch (e) { /* ignore */ }
    try { return localStorage.getItem(LS_KEY + '.backup'); } catch (e) { return null; }
  };

})();
