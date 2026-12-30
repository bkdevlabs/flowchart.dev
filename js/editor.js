/* flowchart.dev — canvas interaction: viewport, selection, moving, resizing,
 * connecting, smart guides, inline text editing, clipboard and arrangement. */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;
  const n = FD.n;

  const ACCENT = '#6366f1';
  const GUIDE = '#ec4899';
  const GRID = 10;
  const ZOOM_MIN = 0.1, ZOOM_MAX = 4;

  const ed = (FD.editor = {
    view: { x: 0, y: 0, zoom: 1 },
    sel: new Set(),
    hover: null,
    drag: null,
    editing: null,
    spaceDown: false,
    pointers: new Map(),
    listeners: new Set(),
    insets: { top: 60, bottom: 72 },
  });

  let svg, content, overlay, underlay, viewport, wrap, editorWrap, editorEl;
  let raf = 0, contentDirty = true;

  /* ================= setup ================= */
  ed.init = () => {
    svg = FD.$('#canvas');
    viewport = FD.$('#viewport');
    content = FD.$('#content');
    overlay = FD.$('#overlay');
    underlay = FD.$('#underlay');
    wrap = FD.$('#canvasWrap');
    editorWrap = FD.$('#textEditorWrap');
    editorEl = FD.$('#textEditor');

    editorEl.contentEditable = 'plaintext-only';
    if (editorEl.contentEditable !== 'plaintext-only') editorEl.contentEditable = 'true';

    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    svg.addEventListener('pointerleave', () => { if (!ed.drag && ed.hover) { ed.hover = null; ed.invalidate(false); } });
    svg.addEventListener('dblclick', (e) => onDouble(e.clientX, e.clientY));
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('contextmenu', onContextMenu);

    editorEl.addEventListener('keydown', onEditorKey);
    editorEl.addEventListener('blur', () => { if (ed.editing) ed.commitText(); });
    editorEl.addEventListener('paste', (e) => {
      if (editorEl.contentEditable === 'true') {
        e.preventDefault();
        document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
      }
    });

    window.addEventListener('resize', () => ed.invalidate(false));
    if (FD.theme) FD.theme.on(() => ed.invalidate(true));
    store.on((reason) => {
      if (reason === 'load' || reason === 'history') {
        for (const id of [...ed.sel]) if (!store.item(id)) ed.sel.delete(id);
        if (ed.editing && !store.item(ed.editing.id)) ed.cancelText();
      }
      ed.invalidate(true);
      ed.emitUI('doc');
    });
  };

  ed.onUI = (fn) => ed.listeners.add(fn);
  ed.emitUI = (what) => ed.listeners.forEach((fn) => fn(what));

  /* ================= render loop ================= */
  ed.invalidate = (contentToo = true) => {
    if (contentToo) contentDirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  };

  function frame() {
    raf = 0;
    const { x, y, zoom } = ed.view;
    viewport.setAttribute('transform', `translate(${n(x)},${n(y)}) scale(${zoom})`);
    const s = store.doc.settings;
    const dark = document.documentElement.dataset.theme === 'dark';
    const page = s.background || '#ffffff';
    // in dark mode the canvas SVG is shown through invert+hue-rotate, so the page colour is converted the same way
    const shown = dark ? FD.darkPage(page) : page;
    wrap.style.backgroundColor = shown;
    if (s.grid) {
      const g = 20 * zoom;
      const dot = FD.isDarkColor(shown) ? 'rgba(255,255,255,.13)' : 'rgba(15,23,42,.17)';
      wrap.style.backgroundImage = g >= 6 ? `radial-gradient(circle, ${dot} 1px, transparent 1.2px)` : 'none';
      wrap.style.backgroundSize = `${g}px ${g}px`;
      wrap.style.backgroundPosition = `${x - g / 2}px ${y - g / 2}px`;
    } else wrap.style.backgroundImage = 'none';

    if (contentDirty) {
      content.innerHTML = FD.renderDiagram(store.doc, { hideTextOf: ed.editing && ed.editing.id, labelBg: dark ? FD.invertHue(shown) : page });
      contentDirty = false;
    }
    const ov = renderOverlay();
    overlay.innerHTML = ov.over;
    underlay.innerHTML = ov.under;
    if (ed.editing) positionEditor();
    wrap.classList.toggle('is-empty', !store.doc.nodes.length && !store.doc.edges.length);
    ed.emitUI('frame');
  }

  /* ================= coordinates ================= */
  ed.toWorld = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    return { x: (cx - r.left - ed.view.x) / ed.view.zoom, y: (cy - r.top - ed.view.y) / ed.view.zoom };
  };
  ed.viewportCenter = () => {
    const r = svg.getBoundingClientRect();
    return ed.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };

  /* ================= selection ================= */
  ed.selectedNodes = () => store.doc.nodes.filter((nd) => ed.sel.has(nd.id));
  ed.selectedEdges = () => store.doc.edges.filter((e) => ed.sel.has(e.id));
  ed.setSelection = (ids) => {
    ed.sel = new Set(ids);
    ed.invalidate(false);
    ed.emitUI('selection');
  };
  ed.selectAll = () => ed.setSelection([...store.doc.nodes.map((x) => x.id), ...store.doc.edges.map((x) => x.id)]);
  ed.clearSelection = () => { if (ed.sel.size) ed.setSelection([]); };

  /* ================= hit testing ================= */
  ed.nodeAt = (p, exclude) => {
    const nodes = store.doc.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const nd = nodes[i];
      if (exclude && exclude.has(nd.id)) continue;
      const lp = FD.toLocal(nd, p);
      if (lp.x >= -2 && lp.y >= -2 && lp.x <= nd.w + 2 && lp.y <= nd.h + 2) return nd;
    }
    return null;
  };

  const nearestPort = (node, p, maxDist) => {
    let best = null, bd = maxDist;
    for (const port of Object.keys(FD.PORTS)) {
      const pp = FD.portPoint(node, port);
      const d = FD.dist(pp, p);
      if (d < bd) { bd = d; best = port; }
    }
    return best;
  };

  /* ================= pointer handling ================= */
  function onDown(e) {
    if (ed.editing) ed.commitText();
    FD.app && FD.app.closePopups();
    ed.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { svg.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }

    if (ed.pointers.size === 2) { startPinch(); return; }
    if (ed.pointers.size > 2) return;

    const p = ed.toWorld(e.clientX, e.clientY);
    const t = e.target;
    const isTouch = e.pointerType === 'touch';

    if (e.button === 1 || (e.button === 0 && ed.spaceDown)) { startPan(e); return; }
    if (e.button === 2) {
      const el = t.closest('[data-node],[data-edge]');
      const id = el && (el.dataset.node || el.dataset.edge);
      if (id && !ed.sel.has(id)) ed.setSelection([id]);
      if (!id) ed.clearSelection();
      return;
    }

    const handle = t.closest('[data-handle]');
    if (handle) {
      const node = ed.selectedNodes()[0];
      if (handle.dataset.handle === 'rot') {
        ed.drag = { type: 'rotate', node, start: p, orig: FD.rotation(node), c: { x: node.x + node.w / 2, y: node.y + node.h / 2 } };
        return;
      }
      ed.drag = { type: 'resize', handle: handle.dataset.handle, node, orig: { x: node.x, y: node.y, w: node.w, h: node.h, r: FD.rotation(node) }, start: p };
      return;
    }
    const endpoint = t.closest('[data-endpoint]');
    if (endpoint) {
      const [id, end] = endpoint.dataset.endpoint.split(':');
      ed.drag = { type: 'reconnect', edge: store.edge(id), end, start: p, cur: p };
      return;
    }
    const port = t.closest('[data-port]');
    if (port) {
      const [id, side] = port.dataset.port.split(':');
      ed.drag = { type: 'connect', from: { node: id, port: side }, start: p, cur: p };
      ed.invalidate(false);
      return;
    }
    const quick = t.closest('[data-quick]');
    if (quick) {
      const [id, side] = quick.dataset.quick.split(':');
      ed.drag = { type: 'quick', node: id, side, start: p, cur: p };
      return;
    }

    const edgeEl = t.closest('[data-edge]');
    const nodeEl = t.closest('[data-node]');
    const id = (edgeEl && edgeEl.dataset.edge) || (nodeEl && nodeEl.dataset.node);
    if (id) {
      const wasSelected = ed.sel.has(id);
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        const s = new Set(ed.sel);
        if (wasSelected) s.delete(id); else s.add(id);
        ed.setSelection(s);
        if (wasSelected) return;
      } else if (!wasSelected) ed.setSelection([id]);
      startMove(p, id, wasSelected && !e.shiftKey);
      return;
    }

    // blank canvas
    if (isTouch) { if (!e.shiftKey) ed.clearSelection(); startPan(e); return; }
    if (!e.shiftKey) ed.clearSelection();
    ed.drag = { type: 'marquee', start: p, cur: p, base: new Set(e.shiftKey ? ed.sel : []) };
  }

  function startPan(e) {
    ed.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: ed.view.x, vy: ed.view.y };
    wrap.classList.add('panning');
  }

  function startPinch() {
    const [a, b] = [...ed.pointers.values()];
    if (ed.drag && ed.drag.type === 'move' && ed.drag.moved) store.commit();
    ed.drag = {
      type: 'pinch',
      d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      z0: ed.view.zoom,
      m0: ed.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2),
    };
  }

  function startMove(p, clickedId, collapseOnClick) {
    const selNodes = ed.selectedNodes();
    const moving = new Map();
    const add = (nd) => { if (!moving.has(nd.id)) moving.set(nd.id, { node: nd, x: nd.x, y: nd.y }); };
    selNodes.forEach(add);
    // shapes sitting inside a selected container travel with it
    for (const c of selNodes) {
      if (!FD.shapeDef(c.type).container) continue;
      const cb = FD.nodeAABB(c);
      for (const nd of store.doc.nodes) if (nd !== c && FD.rectInside(FD.nodeAABB(nd), cb)) add(nd);
    }
    const freeEnds = [];
    for (const e of ed.selectedEdges()) {
      for (const end of ['source', 'target']) if (!e[end].node) freeEnds.push({ ref: e[end], x: e[end].x, y: e[end].y });
    }
    const bbox = FD.rectUnion(selNodes.map(FD.nodeAABB));
    ed.drag = { type: 'move', start: p, moving, freeEnds, bbox, clickedId, collapseOnClick, moved: false, guides: [] };
  }

  function onMove(e) {
    if (ed.pointers.has(e.pointerId)) ed.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = ed.drag;
    const p = ed.toWorld(e.clientX, e.clientY);

    if (!d) { updateHover(e, p); return; }

    switch (d.type) {
      case 'pan':
        ed.view.x = d.vx + (e.clientX - d.sx);
        ed.view.y = d.vy + (e.clientY - d.sy);
        ed.invalidate(false);
        break;
      case 'pinch': {
        if (ed.pointers.size < 2) return;
        const [a, b] = [...ed.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const z = FD.clamp(d.z0 * (dist / d.d0), ZOOM_MIN, ZOOM_MAX);
        const r = svg.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        ed.view.zoom = z;
        ed.view.x = mx - d.m0.x * z;
        ed.view.y = my - d.m0.y * z;
        ed.invalidate(false);
        ed.emitUI('zoom');
        break;
      }
      case 'move': doMove(d, p, e); break;
      case 'resize': doResize(d, p, e); break;
      case 'rotate': doRotate(d, p, e); break;
      case 'quick':
        if (FD.dist(p, d.start) * ed.view.zoom > 6) {
          ed.drag = { type: 'connect', from: { node: d.node, port: d.side }, start: d.start, cur: p };
          ed.invalidate(false);
        }
        break;
      case 'connect':
      case 'reconnect':
        d.cur = p;
        ed.invalidate(false);
        break;
      case 'marquee': {
        d.cur = p;
        const r = rectFrom(d.start, p);
        const ids = new Set(d.base);
        const nodeMap = store.nodeMap();
        for (const nd of store.doc.nodes) if (FD.rectInside(FD.nodeAABB(nd), r)) ids.add(nd.id);
        for (const ed2 of store.doc.edges) {
          const g = FD.edgeGeometry(ed2, nodeMap);
          if (g && g.points.every((pt) => FD.rectContains(r, pt))) ids.add(ed2.id);
        }
        ed.sel = ids;
        ed.invalidate(false);
        break;
      }
    }
  }

  const rectFrom = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  function updateHover(e, p) {
    const t = e.target;
    let id = null;
    const ctl = t.closest && t.closest('[data-port],[data-quick]');
    if (ctl) id = (ctl.dataset.port || ctl.dataset.quick).split(':')[0];
    else {
      const nodeEl = t.closest && t.closest('[data-node]');
      if (nodeEl) id = nodeEl.dataset.node;
      else if (ed.hover) {
        const nd = store.node(ed.hover);
        const pad = 30 / ed.view.zoom;
        if (nd && FD.rectContains({ x: nd.x - pad, y: nd.y - pad, w: nd.w + pad * 2, h: FD.nodeBounds(nd).h + pad * 2 }, p)) id = ed.hover;
      }
    }
    if (e.pointerType === 'touch') id = null;
    if (id !== ed.hover) { ed.hover = id; ed.invalidate(false); }
  }

  function doMove(d, p, e) {
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) * ed.view.zoom < 3) return;
      d.moved = true;
      ed.hover = null;
    }
    d.guides = [];
    if (d.bbox && !e.altKey) {
      const tx = d.bbox.x + dx, ty = d.bbox.y + dy;
      const snapX = findGuide(d, tx, d.bbox.w, 'x');
      const snapY = findGuide(d, ty, d.bbox.h, 'y');
      const snapOn = store.doc.settings.snap;
      if (snapX) dx += snapX.delta; else if (snapOn) dx = FD.snap(tx, GRID) - d.bbox.x;
      if (snapY) dy += snapY.delta; else if (snapOn) dy = FD.snap(ty, GRID) - d.bbox.y;
      // recompute guide extents with the snapped position
      const nb = { x: d.bbox.x + dx, y: d.bbox.y + dy, w: d.bbox.w, h: d.bbox.h };
      if (snapX) d.guides.push({ axis: 'x', at: snapX.at, from: Math.min(nb.y, snapX.other.y), to: Math.max(nb.y + nb.h, snapX.other.y + snapX.other.h) });
      if (snapY) d.guides.push({ axis: 'y', at: snapY.at, from: Math.min(nb.x, snapY.other.x), to: Math.max(nb.x + nb.w, snapY.other.x + snapY.other.w) });
    }
    for (const m of d.moving.values()) { m.node.x = m.x + dx; m.node.y = m.y + dy; }
    for (const f of d.freeEnds) { f.ref.x = f.x + dx; f.ref.y = f.y + dy; }
    ed.invalidate(true);
    ed.emitUI('move');
  }

  /** Find the closest alignment (edge/centre) with another shape on one axis. */
  function findGuide(d, pos, size, axis) {
    const thr = 6 / ed.view.zoom;
    const mine = [pos, pos + size / 2, pos + size];
    let best = null;
    for (const nd of store.doc.nodes) {
      if (d.moving.has(nd.id)) continue;
      const b = FD.nodeAABB(nd);
      const o = axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const diff = o[j] - mine[i];
          if (Math.abs(diff) <= thr && (!best || Math.abs(diff) < Math.abs(best.delta))) {
            best = { delta: diff, at: o[j], other: nd };
          }
        }
      }
    }
    return best;
  }

  function doResize(d, p, e) {
    const node = d.node, o = d.orig, h = d.handle;
    const def = FD.shapeDef(node.type);
    // grid snapping only makes sense for unrotated shapes
    const snapOn = store.doc.settings.snap && !e.altKey && !o.r;
    const sn = (v) => (snapOn ? FD.snap(v, GRID) : v);
    // pointer in the original shape's local frame (origin = original top-left)
    const ref = { x: o.x, y: o.y, w: o.w, h: o.h, rotation: o.r };
    const lp = FD.toLocal(ref, p);
    const px = o.r ? lp.x : sn(p.x) - o.x, py = o.r ? lp.y : sn(p.y) - o.y;
    let x1 = 0, y1 = 0, x2 = o.w, y2 = o.h;
    const MIN = 10;
    if (h.includes('w')) x1 = Math.min(px, x2 - MIN);
    if (h.includes('e')) x2 = Math.max(px, x1 + MIN);
    if (h.includes('n')) y1 = Math.min(py, y2 - MIN);
    if (h.includes('s')) y2 = Math.max(py, y1 + MIN);
    let w = x2 - x1, hh = y2 - y1;
    if (def.aspect || e.shiftKey) {
      const ratio = o.w / o.h;
      if (h.length === 2) {
        const sc = Math.max(w / o.w, hh / o.h);
        w = o.w * sc; hh = o.h * sc;
        if (h.includes('w')) x1 = x2 - w; else x2 = x1 + w;
        if (h.includes('n')) y1 = y2 - hh; else y2 = y1 + hh;
      } else if (h === 'e' || h === 'w') {
        hh = w / ratio; y1 = o.h / 2 - hh / 2;
      } else {
        w = hh * ratio; x1 = o.w / 2 - w / 2;
      }
    }
    w = Math.max(MIN, w); hh = Math.max(MIN, hh);
    // new centre in the local frame -> world, so the opposite side stays put
    const c = FD.toWorldPt(ref, { x: x1 + w / 2, y: y1 + hh / 2 });
    node.x = c.x - w / 2; node.y = c.y - hh / 2; node.w = w; node.h = hh;
    ed.invalidate(true);
    ed.emitUI('move');
  }

  function doRotate(d, p, e) {
    const ang = (q) => (Math.atan2(q.y - d.c.y, q.x - d.c.x) * 180) / Math.PI;
    let a = d.orig + ang(p) - ang(d.start);
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    else {
      const near = Math.round(a / 45) * 45;
      if (Math.abs(a - near) < 4) a = near;
    }
    d.node.rotation = ((Math.round(a) % 360) + 360) % 360;
    d.moved = true;
    ed.invalidate(true);
    ed.emitUI('move');
  }

  /** Rotate the selected shapes by a fixed amount (or to an absolute angle). */
  ed.rotateBy = (deg, absolute) => {
    const nodes = ed.selectedNodes();
    if (!nodes.length) return;
    for (const nd of nodes) nd.rotation = ((((absolute ? deg : FD.rotation(nd) + deg) % 360) + 360) % 360);
    ed.invalidate(true);
    store.commit();
    ed.emitUI('move');
  };

  /** Where a connection being dragged would land. */
  function connectTarget(p, excludeId) {
    const node = ed.nodeAt(p, excludeId ? new Set([excludeId]) : null);
    if (!node) return null;
    return { node: node.id, port: nearestPort(node, p, 14 / ed.view.zoom) };
  }

  function onUp(e) {
    ed.pointers.delete(e.pointerId);
    const d = ed.drag;
    if (!d) return;
    if (d.type === 'pinch') {
      if (ed.pointers.size < 2) ed.drag = null;
      return;
    }
    const p = ed.toWorld(e.clientX, e.clientY);
    ed.drag = null;
    wrap.classList.remove('panning');

    switch (d.type) {
      case 'move':
        if (d.moved) store.commit();
        else if (d.collapseOnClick && ed.sel.size > 1) ed.setSelection([d.clickedId]);
        if (!d.moved && e.pointerType === 'touch') detectDoubleTap(e);
        break;
      case 'resize':
      case 'rotate':
        store.commit();
        break;
      case 'quick':
        quickAdd(d.node, d.side);
        break;
      case 'connect': {
        const moved = FD.dist(p, d.start) * ed.view.zoom > 8;
        if (moved) {
          const tgt = connectTarget(p, d.from.node) || { x: p.x, y: p.y };
          const edge = store.addEdge(store.makeEdge(d.from, tgt));
          store.commit();
          ed.setSelection([edge.id]);
        }
        break;
      }
      case 'reconnect': {
        const other = d.edge[d.end === 'source' ? 'target' : 'source'];
        if (FD.dist(p, d.start) * ed.view.zoom > 3) {
          d.edge[d.end] = connectTarget(p, other.node) || { x: p.x, y: p.y };
          store.commit();
        }
        break;
      }
      case 'marquee':
        ed.emitUI('selection');
        break;
      case 'pan':
        if (e.pointerType === 'touch' && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) detectDoubleTap(e);
        break;
    }
    ed.invalidate(false);
  }

  let lastTap = null;
  function detectDoubleTap(e) {
    const now = Date.now();
    if (lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      lastTap = null;
      onDouble(e.clientX, e.clientY);
    } else lastTap = { t: now, x: e.clientX, y: e.clientY };
  }

  function onDouble(cx, cy) {
    // pointer capture retargets dblclick to the <svg>, so resolve from the point
    const el = document.elementFromPoint(cx, cy);
    const p = ed.toWorld(cx, cy);
    const edgeEl = el && el.closest && el.closest('[data-edge]');
    if (edgeEl) { ed.editText(edgeEl.dataset.edge); return; }
    const node = ed.nodeAt(p);
    if (node) { ed.editText(node.id); return; }
    if (el && el.closest && el.closest('#overlay [data-endpoint], #overlay [data-quick]')) return;
    // double-click on empty canvas drops a text label
    const label = store.makeNode('text', p.x - 50, p.y - 15, { text: '' });
    store.addNode(label);
    ed.setSelection([label.id]);
    ed.invalidate(true);
    ed.editText(label.id);
  }

  function onWheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
      ed.zoomAt(ed.view.zoom * factor, e.clientX, e.clientY);
    } else {
      const k = e.deltaMode === 1 ? 16 : 1;
      ed.view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
      ed.view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
      ed.invalidate(false);
    }
  }

  function onContextMenu(e) {
    e.preventDefault();
    if (FD.app) FD.app.showContextMenu(e.clientX, e.clientY);
  }

  /* ================= quick add (draw.io-style blue arrows) ================= */
  function quickAdd(id, side) {
    const src = store.node(id);
    if (!src) return;
    const gap = 70;
    const b = FD.nodeBounds(src);
    const nd = store.makeNode(src.type, 0, 0, { w: src.w, h: src.h, style: FD.clone(src.style), text: FD.shapeDef(src.type).text || '' });
    nd.rotation = FD.rotation(src);
    const P = FD.PORTS[side];
    const place = (k) => {
      if (P.dx) { nd.x = P.dx > 0 ? b.x + b.w + gap * k + (src.w + gap) * (k - 1) : src.x - gap * k - nd.w - (src.w + gap) * (k - 1); nd.y = src.y + (src.h - nd.h) / 2; }
      else { nd.y = P.dy > 0 ? b.y + b.h + gap * k + (src.h + gap) * (k - 1) : src.y - gap * k - nd.h - (src.h + gap) * (k - 1); nd.x = src.x + (src.w - nd.w) / 2; }
    };
    for (let k = 1; k <= 6; k++) {
      place(k);
      const hit = store.doc.nodes.some((o) => o.id !== src.id && !FD.shapeDef(o.type).container &&
        nd.x < o.x + o.w && nd.x + nd.w > o.x && nd.y < o.y + o.h && nd.y + nd.h > o.y);
      if (!hit) break;
    }
    nd.x = Math.round(nd.x); nd.y = Math.round(nd.y);
    store.addNode(nd);
    const opposite = { n: 's', s: 'n', e: 'w', w: 'e' }[side];
    store.addEdge(store.makeEdge({ node: src.id, port: side }, { node: nd.id, port: opposite }));
    store.commit();
    ed.setSelection([nd.id]);
  }

  /* ================= overlay ================= */
  function renderOverlay() {
    const k = 1 / ed.view.zoom;
    const d = ed.drag;
    let out = '', under = '';
    const nodeMap = store.nodeMap();
    const selNodes = ed.selectedNodes();
    const selEdges = ed.selectedEdges();
    const dragging = d && d.type !== 'pan' && d.type !== 'marquee' && !(d.type === 'move' && !d.moved);

    // selection outlines
    for (const nd of selNodes) {
      const r = FD.rotation(nd);
      out += `<rect x="${n(nd.x)}" y="${n(nd.y)}" width="${n(nd.w)}" height="${n(nd.h)}"${r ? ` transform="rotate(${r} ${n(nd.x + nd.w / 2)} ${n(nd.y + nd.h / 2)})"` : ''} fill="none" stroke="${ACCENT}" stroke-width="${n(1.5 * k)}" stroke-dasharray="${n(4 * k)} ${n(3 * k)}" pointer-events="none"/>`;
    }
    if (selNodes.length > 1) {
      const b = FD.rectUnion(selNodes.map(FD.nodeAABB));
      out += `<rect x="${n(b.x - 4 * k)}" y="${n(b.y - 4 * k)}" width="${n(b.w + 8 * k)}" height="${n(b.h + 8 * k)}" fill="none" stroke="${ACCENT}" stroke-opacity="0.5" stroke-width="${n(k)}" pointer-events="none"/>`;
    }

    // edges: highlight + endpoint handles
    for (const e of selEdges) {
      const g = FD.edgeGeometry(e, nodeMap);
      if (!g) continue;
      const pts = g.points;
      under += `<path d="M${pts.map((p) => `${n(p.x)},${n(p.y)}`).join('L')}" fill="none" stroke="${ACCENT}" stroke-opacity="0.35" stroke-width="${n(e.style.strokeWidth + 5 * k)}" stroke-linejoin="round" pointer-events="none"/>`;
      if (selEdges.length === 1 && !dragging) {
        for (const [end, pt] of [['source', pts[0]], ['target', pts[pts.length - 1]]]) {
          const connected = !!e[end].node;
          out += `<circle data-endpoint="${e.id}:${end}" cx="${n(pt.x)}" cy="${n(pt.y)}" r="${n(6 * k)}" fill="${connected ? ACCENT : '#ffffff'}" stroke="${ACCENT}" stroke-width="${n(1.5 * k)}" style="cursor:move"/>`;
        }
      }
    }

    // resize handles for a single selected shape
    const single = selNodes.length === 1 && selEdges.length === 0 ? selNodes[0] : null;
    if (single && !dragging) {
      const s = 8 * k;
      const H = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
      const tiny = single.w * ed.view.zoom < 30 || single.h * ed.view.zoom < 30;
      const r = FD.rotation(single);
      const CURSORS = ['ns', 'nesw', 'ew', 'nwse'];
      for (const [h, [fx, fy]] of Object.entries(H)) {
        if (tiny && h.length === 1) continue;
        const c = FD.toWorldPt(single, { x: single.w * fx, y: single.h * fy });
        // pick the resize cursor that matches the handle's on-screen direction
        const ang = (Math.atan2(fy - 0.5, fx - 0.5) * 180) / Math.PI + 90 + r;
        const cur = CURSORS[((Math.round(ang / 45) % 4) + 4) % 4];
        out += `<rect data-handle="${h}" x="${n(c.x - s / 2)}" y="${n(c.y - s / 2)}" width="${n(s)}" height="${n(s)}" rx="${n(1.5 * k)}"${r ? ` transform="rotate(${r} ${n(c.x)} ${n(c.y)})"` : ''} fill="#ffffff" stroke="${ACCENT}" stroke-width="${n(1.5 * k)}" style="cursor:${cur}-resize"/>`;
      }
      // rotation handle above the top edge
      const top = FD.toWorldPt(single, { x: single.w, y: 0 });
      const rh = FD.toWorldPt(single, { x: single.w + 14 * k, y: -14 * k });
      out += `<line x1="${n(top.x)}" y1="${n(top.y)}" x2="${n(rh.x)}" y2="${n(rh.y)}" stroke="${ACCENT}" stroke-width="${n(k)}" pointer-events="none"/>`;
      out += `<circle data-handle="rot" cx="${n(rh.x)}" cy="${n(rh.y)}" r="${n(5.5 * k)}" fill="#ffffff" stroke="${ACCENT}" stroke-width="${n(1.5 * k)}" style="cursor:grab"><title>Rotate (Shift: 15° steps)</title></circle>`;
    }
    if (d && d.type === 'rotate') {
      const nd = d.node;
      const lbl = `${FD.rotation(nd)}°`;
      const at = FD.toWorldPt(nd, { x: nd.w + 14 * k, y: -14 * k });
      out += `<line x1="${n(d.c.x)}" y1="${n(d.c.y)}" x2="${n(at.x)}" y2="${n(at.y)}" stroke="${ACCENT}" stroke-width="${n(k)}" stroke-dasharray="${n(3 * k)} ${n(3 * k)}" pointer-events="none"/>`;
      out += `<g pointer-events="none"><rect x="${n(at.x + 10 * k)}" y="${n(at.y - 20 * k)}" width="${n(40 * k)}" height="${n(18 * k)}" rx="${n(4 * k)}" fill="#0f172a"/>` +
        `<text x="${n(at.x + 30 * k)}" y="${n(at.y - 7 * k)}" font-size="${n(11 * k)}" font-family="${FD.FONT}" fill="#ffffff" text-anchor="middle">${lbl}</text></g>`;
    }

    // connection points & quick-connect arrows
    if (!d) {
      const hov = ed.hover && store.node(ed.hover);
      if (hov && hov !== single) out += renderPorts(hov, k);
      const qa = hov || single;
      if (qa && qa.w * ed.view.zoom > 16 && ed.sel.size <= 1) out += renderQuickArrows(qa, k);
    }

    // connection being drawn
    if (d && (d.type === 'connect' || d.type === 'reconnect')) {
      let edge;
      let exclude;
      if (d.type === 'connect') {
        exclude = d.from.node;
        const tgt = connectTarget(d.cur, exclude) || { x: d.cur.x, y: d.cur.y };
        edge = { id: '_tmp', source: d.from, target: tgt, label: '', style: Object.assign({}, FD.DEFAULT_EDGE_STYLE, store.edgeDefaults) };
      } else {
        const other = d.edge[d.end === 'source' ? 'target' : 'source'];
        exclude = other.node;
        const tgt = connectTarget(d.cur, exclude) || { x: d.cur.x, y: d.cur.y };
        edge = Object.assign({}, d.edge, { [d.end]: tgt, label: '' });
      }
      const over = ed.nodeAt(d.cur, exclude ? new Set([exclude]) : null);
      if (over) {
        out += `<rect x="${n(over.x - 3 * k)}" y="${n(over.y - 3 * k)}" width="${n(over.w + 6 * k)}" height="${n(over.h + 6 * k)}" rx="${n(4 * k)}" fill="${ACCENT}" fill-opacity="0.06" stroke="${ACCENT}" stroke-width="${n(2 * k)}" pointer-events="none"/>`;
        out += renderPorts(over, k, true);
      }
      const g = FD.edgeGeometry(edge, nodeMap);
      if (g) out += `<g pointer-events="none" opacity="0.85">${FD.renderEdge(edge, g, { export: true })}</g>`;
    }

    // marquee
    if (d && d.type === 'marquee') {
      const r = rectFrom(d.start, d.cur);
      out += `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${ACCENT}" fill-opacity="0.08" stroke="${ACCENT}" stroke-width="${n(k)}" pointer-events="none"/>`;
    }

    // smart guides
    if (d && d.type === 'move' && d.guides) {
      for (const gd of d.guides) {
        const line = gd.axis === 'x'
          ? `x1="${n(gd.at)}" y1="${n(gd.from - 10 * k)}" x2="${n(gd.at)}" y2="${n(gd.to + 10 * k)}"`
          : `x1="${n(gd.from - 10 * k)}" y1="${n(gd.at)}" x2="${n(gd.to + 10 * k)}" y2="${n(gd.at)}"`;
        out += `<line ${line} stroke="${GUIDE}" stroke-width="${n(k)}" pointer-events="none"/>`;
      }
    }
    return { over: out, under };
  }

  function renderPorts(node, k, passive) {
    let out = '';
    for (const port of Object.keys(FD.PORTS)) {
      const pp = FD.portPoint(node, port);
      out += `<circle ${passive ? 'pointer-events="none"' : `data-port="${node.id}:${port}" style="cursor:crosshair"`} cx="${n(pp.x)}" cy="${n(pp.y)}" r="${n(5 * k)}" fill="#ffffff" stroke="${ACCENT}" stroke-width="${n(1.5 * k)}"/>`;
    }
    return out;
  }

  function renderQuickArrows(node, k) {
    const b = FD.nodeBounds(node);
    const off = 16 * k, s = 7 * k;
    const cx = node.x + node.w / 2, cy = node.y + node.h / 2;
    const pos = {
      n: { x: cx, y: node.y - off, dx: 0, dy: -1 },
      s: { x: cx, y: b.y + b.h + off, dx: 0, dy: 1 },
      e: { x: Math.max(node.x + node.w, b.x + b.w) + off, y: cy, dx: 1, dy: 0 },
      w: { x: Math.min(node.x, b.x) - off, y: cy, dx: -1, dy: 0 },
    };
    let out = '';
    for (const [side, q] of Object.entries(pos)) {
      const tip = { x: q.x + q.dx * s, y: q.y + q.dy * s };
      const px = -q.dy, py = q.dx;
      const a = { x: q.x - q.dx * s * 0.4 + px * s, y: q.y - q.dy * s * 0.4 + py * s };
      const c = { x: q.x - q.dx * s * 0.4 - px * s, y: q.y - q.dy * s * 0.4 - py * s };
      out += `<g data-quick="${node.id}:${side}" class="quick-arrow" style="cursor:pointer">` +
        `<circle cx="${n(q.x)}" cy="${n(q.y)}" r="${n(12 * k)}" fill="transparent"/>` +
        `<path d="M${n(tip.x)},${n(tip.y)}L${n(a.x)},${n(a.y)}L${n(c.x)},${n(c.y)}Z" fill="${ACCENT}" fill-opacity="0.55" stroke="${ACCENT}" stroke-opacity="0.55" stroke-width="${n(k)}" stroke-linejoin="round"/></g>`;
    }
    return out;
  }

  /* ================= zoom ================= */
  ed.zoomAt = (z, cx, cy) => {
    z = FD.clamp(z, ZOOM_MIN, ZOOM_MAX);
    const r = svg.getBoundingClientRect();
    if (cx === undefined) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    const w = ed.toWorld(cx, cy);
    ed.view.zoom = z;
    ed.view.x = cx - r.left - w.x * z;
    ed.view.y = cy - r.top - w.y * z;
    ed.invalidate(false);
    ed.emitUI('zoom');
  };
  ed.zoomIn = () => ed.zoomAt(ed.view.zoom * 1.2);
  ed.zoomOut = () => ed.zoomAt(ed.view.zoom / 1.2);
  ed.zoomReset = () => ed.zoomAt(1);
  ed.fit = (maxZoom = 1) => {
    const b = FD.diagramBounds(store.doc);
    const r = svg.getBoundingClientRect();
    if (!b || !r.width) { ed.view = { x: r.width / 2 || 0, y: r.height / 3 || 0, zoom: 1 }; ed.invalidate(false); ed.emitUI('zoom'); return; }
    // keep clear of the floating chrome (top pills, bottom dock)
    const pad = Math.min(48, r.width * 0.06);
    const top = ed.insets.top, bottom = ed.insets.bottom;
    const availH = Math.max(80, r.height - top - bottom);
    const z = FD.clamp(Math.min((r.width - pad * 2) / b.w, (availH - pad) / b.h, maxZoom), ZOOM_MIN, ZOOM_MAX);
    ed.view.zoom = z;
    ed.view.x = r.width / 2 - (b.x + b.w / 2) * z;
    ed.view.y = top + availH / 2 - (b.y + b.h / 2) * z;
    ed.invalidate(false);
    ed.emitUI('zoom');
  };

  /* ================= inline text editing ================= */
  ed.editText = (id, initial) => {
    const item = store.item(id);
    if (!item) return;
    if (ed.editing) ed.commitText();
    const isNode = !!store.node(id);
    ed.editing = { id, isNode, original: isNode ? item.text : item.label };
    ed.setSelection([id]);
    const st = item.style;
    editorEl.style.fontFamily = FD.FONT;
    editorEl.style.fontSize = st.fontSize + 'px';
    editorEl.style.lineHeight = '1.25';
    editorEl.style.color = st.fontColor;
    editorEl.style.fontWeight = st.bold ? 'bold' : 'normal';
    editorEl.style.fontStyle = st.italic ? 'italic' : 'normal';
    editorEl.style.textAlign = isNode ? st.align : 'center';
    editorWrap.style.alignItems = !isNode ? 'center' : { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[FD.textBox(item).valign || st.valign] || 'center';
    editorEl.textContent = initial !== undefined ? initial : ed.editing.original;
    editorWrap.hidden = false;
    positionEditor();
    ed.invalidate(true);
    editorEl.focus();
    const range = document.createRange();
    range.selectNodeContents(editorEl);
    if (initial !== undefined) range.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
  };

  function positionEditor() {
    const { id, isNode } = ed.editing;
    const z = ed.view.zoom;
    let box, rot = 0, node = null;
    if (isNode) {
      const nd = store.node(id);
      if (!nd) return;
      node = nd;
      if (FD.shapeDef(nd.type).pos !== 'below') rot = FD.rotation(nd);
      const tb = FD.textBox(nd);
      box = { x: nd.x + tb.x, y: nd.y + tb.y, w: tb.w, h: Math.max(tb.h, nd.style.fontSize * 1.6) };
      if (FD.shapeDef(nd.type).rotateText) box = { x: nd.x + tb.x + tb.w / 2 - 80, y: nd.y + tb.y + tb.h / 2 - 15, w: 160, h: 30 };
      if (FD.shapeDef(nd.type).pos === 'below') box.h = nd.style.fontSize * 3;
    } else {
      const e = store.edge(id);
      const g = e && FD.edgeGeometry(e, store.nodeMap());
      if (!g) return;
      const m = FD.edgeLabelPoint(g);
      box = { x: m.x - 90, y: m.y - 16, w: 180, h: 32 };
    }
    if (rot) {
      // rotate the editor around the shape centre: with transform-origin o (in
      // the editor's own pixels), placing it at view + z*centre - o lines it up
      const cx = node.x + node.w / 2, cy = node.y + node.h / 2;
      const ox = cx - box.x, oy = cy - box.y;
      Object.assign(editorWrap.style, {
        left: `${ed.view.x + cx * z - ox}px`, top: `${ed.view.y + cy * z - oy}px`,
        width: `${box.w}px`, minHeight: `${box.h}px`, transformOrigin: `${ox}px ${oy}px`, transform: `scale(${z}) rotate(${rot}deg)`,
      });
      return;
    }
    Object.assign(editorWrap.style, {
      left: `${ed.view.x + box.x * z}px`, top: `${ed.view.y + box.y * z}px`,
      width: `${box.w}px`, minHeight: `${box.h}px`, transformOrigin: '0 0', transform: `scale(${z})`,
    });
  }

  ed.commitText = () => {
    const ctx = ed.editing;
    if (!ctx) return;
    ed.editing = null;
    const text = editorEl.innerText.replace(/\n$/, '');
    editorWrap.hidden = true;
    const item = store.item(ctx.id);
    if (item) {
      if (ctx.isNode) {
        item.text = text;
        if (item.type === 'text' && !text.trim()) { store.remove([item.id]); ed.sel.delete(item.id); }
      } else item.label = text;
      store.commit();
    }
    ed.invalidate(true);
    ed.emitUI('selection');
    svg.focus && svg.focus({ preventScroll: true });
  };

  ed.cancelText = () => {
    const ctx = ed.editing;
    if (!ctx) return;
    ed.editing = null;
    editorWrap.hidden = true;
    const item = store.item(ctx.id);
    if (item && item.type === 'text' && !item.text) { store.remove([item.id]); ed.sel.delete(item.id); store.commit(); }
    ed.invalidate(true);
  };

  function onEditorKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); ed.cancelText(); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ed.commitText(); }
    else if (e.key === 'Tab') { e.preventDefault(); ed.commitText(); }
  }

  /* ================= adding shapes ================= */
  /** Add a shape centred at a world point (or the viewport centre). */
  ed.addShape = (type, at) => {
    const def = FD.shapeDef(type);
    let p = at;
    if (!p) {
      p = ed.viewportCenter();
      // cascade so repeated taps don't stack shapes exactly
      let i = 0;
      while (i < 20 && store.doc.nodes.some((nd) => Math.abs(nd.x + nd.w / 2 - p.x) < 4 && Math.abs(nd.y + nd.h / 2 - p.y) < 4)) { p = { x: p.x + 20, y: p.y + 20 }; i++; }
    }
    let x = p.x - def.w / 2, y = p.y - def.h / 2;
    if (store.doc.settings.snap) { x = FD.snap(x, GRID); y = FD.snap(y, GRID); }
    const nd = store.addNode(store.makeNode(type, x, y));
    store.commit();
    ed.setSelection([nd.id]);
    return nd;
  };

  ed.dropShape = (type, clientX, clientY) => {
    const r = svg.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
    // dropped onto floating chrome (dock, panels): cancel
    const hit = document.elementFromPoint(clientX, clientY);
    if (hit && hit.closest('.chrome, .code-drawer')) return null;
    return ed.addShape(type, ed.toWorld(clientX, clientY));
  };

  /* ================= edit operations ================= */
  ed.deleteSelection = () => {
    if (!ed.sel.size) return;
    store.remove([...ed.sel]);
    ed.sel.clear();
    store.commit();
    ed.emitUI('selection');
  };

  const CLIP_KEY = 'flowchartdev.clipboard';
  let pasteCount = 0;

  function collect() {
    const nodes = ed.selectedNodes();
    const ids = new Set(nodes.map((x) => x.id));
    const nodeMap = store.nodeMap();
    const edges = [];
    for (const e of store.doc.edges) {
      const inSel = ed.sel.has(e.id);
      const internal = e.source.node && e.target.node && ids.has(e.source.node) && ids.has(e.target.node);
      if (!inSel && !internal) continue;
      const c = FD.clone(e);
      // ends attached to shapes that aren't copied become free points
      const g = FD.edgeGeometry(e, nodeMap);
      if (c.source.node && !ids.has(c.source.node)) c.source = { x: g.points[0].x, y: g.points[0].y };
      if (c.target.node && !ids.has(c.target.node)) { const l = g.points[g.points.length - 1]; c.target = { x: l.x, y: l.y }; }
      edges.push(c);
    }
    return { nodes: FD.clone(nodes), edges };
  }

  function insert(clip, offset) {
    const map = new Map();
    const newIds = [];
    for (const nd of clip.nodes) {
      const c = FD.clone(nd);
      c.id = FD.uid(); map.set(nd.id, c.id);
      c.x += offset; c.y += offset;
      store.addNode(c);
      newIds.push(c.id);
    }
    for (const e of clip.edges) {
      const c = FD.clone(e);
      c.id = FD.uid();
      for (const end of ['source', 'target']) {
        if (c[end].node) c[end].node = map.get(c[end].node);
        else { c[end].x += offset; c[end].y += offset; }
      }
      if ((c.source.node === undefined) || (c.target.node === undefined)) continue;
      store.addEdge(c);
      newIds.push(c.id);
    }
    store.commit();
    ed.setSelection(newIds);
  }

  ed.copy = () => {
    if (!ed.sel.size) return false;
    const clip = collect();
    ed.clipboard = clip;
    pasteCount = 0;
    try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch (e) { /* ignore */ }
    return true;
  };
  ed.cut = () => { if (ed.copy()) ed.deleteSelection(); };
  ed.paste = () => {
    let clip = ed.clipboard;
    // the shared clipboard lives in localStorage, so treat it like any other outside data
    try { const s = localStorage.getItem(CLIP_KEY); if (s) clip = FD.sanitizeDoc(FD.parseJSON(s), { strict: false }).doc; } catch (e) { /* ignore */ }
    if (!clip || (!clip.nodes.length && !clip.edges.length)) return;
    pasteCount++;
    insert(clip, 20 * pasteCount);
  };
  ed.duplicate = () => { if (ed.sel.size) insert(collect(), 20); };
  ed.hasClipboard = () => !!(ed.clipboard || localStorage.getItem(CLIP_KEY));

  let nudgeCommit = FD.debounce(() => store.commit(), 400);
  ed.nudge = (dx, dy) => {
    const nodes = ed.selectedNodes();
    if (!nodes.length) return;
    for (const nd of nodes) { nd.x += dx; nd.y += dy; }
    ed.invalidate(true);
    ed.emitUI('move');
    nudgeCommit();
  };

  ed.bringToFront = () => {
    const d = store.doc;
    d.nodes = [...d.nodes.filter((x) => !ed.sel.has(x.id)), ...d.nodes.filter((x) => ed.sel.has(x.id))];
    d.edges = [...d.edges.filter((x) => !ed.sel.has(x.id)), ...d.edges.filter((x) => ed.sel.has(x.id))];
    store.commit();
  };
  ed.sendToBack = () => {
    const d = store.doc;
    d.nodes = [...d.nodes.filter((x) => ed.sel.has(x.id)), ...d.nodes.filter((x) => !ed.sel.has(x.id))];
    d.edges = [...d.edges.filter((x) => ed.sel.has(x.id)), ...d.edges.filter((x) => !ed.sel.has(x.id))];
    store.commit();
  };

  ed.align = (how) => {
    const nodes = ed.selectedNodes();
    if (nodes.length < 2) return;
    const b = FD.rectUnion(nodes);
    for (const nd of nodes) {
      if (how === 'left') nd.x = b.x;
      if (how === 'center') nd.x = b.x + b.w / 2 - nd.w / 2;
      if (how === 'right') nd.x = b.x + b.w - nd.w;
      if (how === 'top') nd.y = b.y;
      if (how === 'middle') nd.y = b.y + b.h / 2 - nd.h / 2;
      if (how === 'bottom') nd.y = b.y + b.h - nd.h;
    }
    store.commit();
  };

  ed.distribute = (axis) => {
    const nodes = ed.selectedNodes();
    if (nodes.length < 3) return;
    const pos = axis === 'h' ? 'x' : 'y', size = axis === 'h' ? 'w' : 'h';
    nodes.sort((a, b) => a[pos] - b[pos]);
    const first = nodes[0], last = nodes[nodes.length - 1];
    const span = last[pos] + last[size] - first[pos];
    const used = nodes.reduce((s, nd) => s + nd[size], 0);
    const gap = (span - used) / (nodes.length - 1);
    let cur = first[pos];
    for (const nd of nodes) { nd[pos] = cur; cur += nd[size] + gap; }
    store.commit();
  };

  /** Apply a style patch to all selected items (nodes and/or edges). */
  ed.applyStyle = (patch, { nodes = true, edges = true, commit = true } = {}) => {
    for (const nd of nodes ? ed.selectedNodes() : []) Object.assign(nd.style, patch);
    for (const e of edges ? ed.selectedEdges() : []) Object.assign(e.style, patch);
    ed.invalidate(true);
    if (commit) store.commit();
  };
})();
