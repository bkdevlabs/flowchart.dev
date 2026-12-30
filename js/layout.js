/* flowchart.dev — automatic layout for diagrams that arrive without positions
 * (graph JSON, Mermaid, the code drawer). A small layered ("Sugiyama-lite") layout:
 * break cycles, rank by longest path, one barycentre ordering pass, then place.
 */
(function () {
  'use strict';
  const FD = window.FD;

  /** Give a freshly made node a size that fits its label. */
  FD.fitNodeToText = (node) => {
    const def = FD.shapeDef(node.type);
    const label = node.text || '';
    if (def.pos || def.aspect || def.container || !label) return node;
    const fs = node.style.fontSize || 13;
    const longest = Math.max(...label.split('\n').map((l) => FD.measure(l, fs)));
    const wide = node.type === 'decision' ? 1.6 : 1;
    node.w = Math.round(FD.clamp(longest * wide + 36, def.w, 260));
    const lines = FD.wrapText(label, FD.textBox(node).w, fs).length;
    node.h = Math.max(def.h, Math.round(lines * fs * 1.25 * (node.type === 'decision' ? 1.7 : 1) + 24));
    return node;
  };

  /**
   * Place nodes without a `_pos`. Nodes with `_pos` keep it. `edges` are { s, t } node refs.
   * dir: 'TB' | 'BT' | 'LR' | 'RL'. Returns true when it placed anything.
   */
  FD.layoutGraph = (nodes, edges, dir = 'TB') => {
    const fixed = nodes.filter((n) => n._pos);
    for (const n of fixed) { n.x = n._pos.x; n.y = n._pos.y; }
    const free = nodes.filter((n) => !n._pos);
    if (!free.length) return false;
    const horizontal = dir === 'LR' || dir === 'RL';
    const idx = new Map(free.map((n, i) => [n, i]));
    const out = free.map(() => []);
    const indeg = free.map(() => 0);
    // drop back edges (iterative DFS) so cycles don't break ranking
    const adj = free.map(() => []);
    for (const e of edges) if (idx.has(e.s) && idx.has(e.t) && e.s !== e.t) adj[idx.get(e.s)].push(idx.get(e.t));
    const state = free.map(() => 0);
    for (let r = 0; r < free.length; r++) {
      if (state[r]) continue;
      const stack = [[r, 0]];
      state[r] = 1;
      while (stack.length) {
        const top = stack[stack.length - 1];
        const [u, i] = top;
        if (i < adj[u].length) {
          top[1]++;
          const v = adj[u][i];
          if (state[v] === 0) { state[v] = 1; stack.push([v, 0]); out[u].push(v); indeg[v]++; }
          else if (state[v] === 2) { out[u].push(v); indeg[v]++; }
          // state 1 = back edge: ignored for ranking
        } else { state[u] = 2; stack.pop(); }
      }
    }
    const rank = free.map(() => 0);
    const q = [];
    indeg.forEach((d, i) => { if (!d) q.push(i); });
    const deg = indeg.slice();
    while (q.length) {
      const u = q.shift();
      for (const v of out[u]) { rank[v] = Math.max(rank[v], rank[u] + 1); if (--deg[v] === 0) q.push(v); }
    }
    const rows = [];
    free.forEach((n, i) => { (rows[rank[i]] = rows[rank[i]] || []).push(i); });
    const order = new Map();
    const avg = (list, fallback) => (list && list.length ? list.reduce((s, v) => s + v, 0) / list.length : fallback);
    // one barycentre pass keeps connected nodes roughly in line
    rows.forEach((row, r) => {
      if (!row) return;
      if (r > 0) {
        const parents = new Map();
        for (const [u, vs] of out.entries()) for (const v of vs) if (rank[u] === r - 1) (parents.get(v) || parents.set(v, []).get(v)).push(order.get(u));
        row.sort((a, b) => avg(parents.get(a), order.get(a) || 0) - avg(parents.get(b), order.get(b) || 0));
      }
      row.forEach((i, k) => order.set(i, k));
    });

    // main axis = rank direction; cross axis = position inside a rank
    const GAP_CROSS = horizontal ? 40 : 60, GAP_MAIN = horizontal ? 90 : 70;
    const mainSize = (n) => (horizontal ? FD.nodeBounds(n).w : FD.nodeBounds(n).h);
    const crossSize = (n) => (horizontal ? n.h : n.w);
    let main = 0;
    if (fixed.length) {
      const b = FD.rectUnion(fixed.map((n) => FD.nodeBounds(n)));
      main = (horizontal ? b.x + b.w : b.y + b.h) + 100;
    }
    const placed = [];
    for (const row of rows) {
      if (!row) continue;
      const ns = row.map((i) => free[i]);
      const span = ns.reduce((s, n) => s + crossSize(n), 0) + GAP_CROSS * (ns.length - 1);
      const depth = Math.max(...ns.map(mainSize));
      let cross = -span / 2;
      for (const n of ns) {
        const m = main + (depth - (horizontal ? n.w : n.h)) / 2;
        if (horizontal) { n.x = Math.round(m); n.y = Math.round(cross); } else { n.x = Math.round(cross); n.y = Math.round(m); }
        cross += crossSize(n) + GAP_CROSS;
        placed.push(n);
      }
      main += depth + GAP_MAIN;
    }
    if (dir === 'BT' || dir === 'RL') {
      // mirror the freshly placed nodes along the main axis
      const b = FD.rectUnion(placed);
      for (const n of placed) {
        if (dir === 'BT') n.y = Math.round(b.y + b.y + b.h - n.y - n.h);
        else n.x = Math.round(b.x + b.x + b.w - n.x - n.w);
      }
    }
    return true;
  };

  /**
   * Put new nodes next to an already-placed neighbour (used when a diagram is edited as
   * code, so adding one line doesn't move everything). Mutates `_pos` of nodes it places.
   */
  FD.placeNearNeighbours = (nodes, edges, dir = 'TB') => {
    const horizontal = dir === 'LR' || dir === 'RL';
    const sign = dir === 'BT' || dir === 'RL' ? -1 : 1;
    const boxes = () => nodes.filter((n) => n._pos).map((n) => ({ x: n._pos.x, y: n._pos.y, w: n.w, h: n.h }));
    const hits = (r, list) => list.some((b) => r.x < b.x + b.w + 20 && r.x + r.w + 20 > b.x && r.y < b.y + b.h + 20 && r.y + r.h + 20 > b.y);
    let progress = true;
    while (progress) {
      progress = false;
      for (const n of nodes) {
        if (n._pos) continue;
        const e = edges.find((e) => (e.t === n && e.s._pos) || (e.s === n && e.t._pos));
        if (!e) continue;
        const nb = e.t === n ? e.s : e.t;
        const dirSign = e.t === n ? sign : -sign;
        const list = boxes();
        let x, y;
        if (horizontal) { x = dirSign > 0 ? nb._pos.x + nb.w + 80 : nb._pos.x - n.w - 80; y = nb._pos.y + (nb.h - n.h) / 2; }
        else { x = nb._pos.x + (nb.w - n.w) / 2; y = dirSign > 0 ? nb._pos.y + nb.h + 70 : nb._pos.y - n.h - 70; }
        // slide along the cross axis until the spot is free
        for (let k = 1; k < 60 && hits({ x, y, w: n.w, h: n.h }, list); k++) {
          const step = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (horizontal ? n.h + 30 : n.w + 40);
          if (horizontal) y = nb._pos.y + (nb.h - n.h) / 2 + step; else x = nb._pos.x + (nb.w - n.w) / 2 + step;
        }
        n._pos = { x: Math.round(x), y: Math.round(y) };
        progress = true;
      }
    }
  };

  /**
   * After a layered layout, attach forward connectors to the facing sides (bottom → top for
   * top-to-bottom, right → left for left-to-right) so trees read cleanly. `list` holds
   * { edge, s, t } where edge.source / edge.target are the stored ends.
   */
  FD.assignPorts = (list, dir = 'TB') => {
    const [out, inn] = { TB: ['s', 'n'], BT: ['n', 's'], LR: ['e', 'w'], RL: ['w', 'e'] }[dir] || ['s', 'n'];
    const horizontal = dir === 'LR' || dir === 'RL';
    const rev = dir === 'BT' || dir === 'RL';
    for (const { edge, s, t } of list) {
      if (!edge || s === t) continue;
      const a = FD.nodeBounds(s), b = FD.nodeBounds(t);
      const forward = horizontal ? (rev ? b.x + b.w < a.x : b.x > a.x + a.w) : (rev ? b.y + b.h < a.y : b.y > a.y + a.h);
      if (!forward) continue;
      edge.source.port = out;
      edge.target.port = inn;
    }
  };

  /** Move shapes that aren't in a container out of its box (along the cross axis). */
  FD.clearContainers = (containers, nodes, dir = 'TB') => {
    const horizontal = dir === 'LR' || dir === 'RL';
    const inside = (c, n) => c._members.includes(n) || c._members.some((m) => m._members && inside(m, n));
    for (const c of containers) {
      for (const n of nodes) {
        if (n === c || inside(c, n) || (n._members && inside(n, c))) continue;
        const b = FD.nodeBounds(n);
        if (b.x >= c.x + c.w || b.x + b.w <= c.x || b.y >= c.y + c.h || b.y + b.h <= c.y) continue;
        if (horizontal) {
          const down = b.y + b.h / 2 > c.y + c.h / 2;
          n.y = Math.round(down ? c.y + c.h + 30 + (n.y - b.y) : c.y - 30 - b.h + (n.y - b.y));
        } else {
          const right = b.x + b.w / 2 > c.x + c.w / 2;
          n.x = Math.round(right ? c.x + c.w + 40 + (n.x - b.x) : c.x - 40 - b.w + (n.x - b.x));
        }
      }
    }
  };

  /** Size containers (nodes with `_members`) around their members, innermost first. */
  /**
   * Lay out a whole diagram, containers included: each container's contents are laid out
   * inside it, then the container moves as one block among its siblings, so nothing is
   * pulled out of the group it was in. `edges` are { s, t } pairs of nodes.
   */
  FD.layoutNested = (all, edges, dir = 'TB') => {
    const isBox = (n) => !!FD.shapeDef(n.type).container;
    const boxes = all.filter(isBox);
    const owner = new Map();
    for (const n of all) {
      const b = FD.nodeBounds(n), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      let best = null;
      for (const c of boxes) {
        if (c === n || cx <= c.x || cx >= c.x + c.w || cy <= c.y || cy >= c.y + c.h) continue;
        if (isBox(n) && c.w * c.h <= n.w * n.h) continue;
        if (!best || c.w * c.h < best.w * best.h) best = c;
      }
      owner.set(n, best);
    }
    const kidsOf = new Map([[null, []]]);
    for (const c of boxes) kidsOf.set(c, []);
    for (const n of all) kidsOf.get(owner.get(n)).push(n);
    const moveTree = (n, dx, dy) => {
      n.x = Math.round(n.x + dx); n.y = Math.round(n.y + dy);
      if (kidsOf.has(n)) for (const k of kidsOf.get(n)) moveTree(k, dx, dy);
    };
    const block = (c) => {
      const kids = kidsOf.get(c);
      for (const k of kids) if (isBox(k)) block(k);
      if (!kids.length) return;
      const rep = (n) => { while (n && owner.get(n) !== c) n = owner.get(n); return n; };
      const proxy = new Map(kids.map((k) => [k, { x: 0, y: 0, w: k.w, h: k.h, _pos: null }]));
      const list = [], seen = new Set();
      for (const e of edges) {
        const a = rep(e.s), b = rep(e.t);
        if (!a || !b || a === b) continue;
        const key = all.indexOf(a) + ':' + all.indexOf(b);
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ s: proxy.get(a), t: proxy.get(b) });
      }
      FD.layoutGraph([...proxy.values()], list, dir);
      for (const [k, p] of proxy) moveTree(k, p.x - k.x, p.y - k.y);
      if (c) {
        const b = FD.rectUnion(kids.map((k) => FD.nodeBounds(k)));
        const pad = 24, head = c.text ? 30 : 0;
        // the container itself is not part of its subtree's move; place it around its contents
        c.x = Math.round(b.x - pad); c.y = Math.round(b.y - pad - head);
        c.w = Math.round(b.w + pad * 2); c.h = Math.round(b.h + pad * 2 + head);
      }
    };
    block(null);
    return owner;
  };

  FD.fitContainers = (containers) => {
    const depth = (c) => { let d = 0; for (const m of c._members) if (m._members) d = Math.max(d, depth(m) + 1); return d; };
    const sorted = containers.slice().sort((a, b) => depth(a) - depth(b));
    for (const c of sorted) {
      const inner = c._members.filter((m) => isFinite(m.x));
      if (!inner.length) { c.x = c.x || 0; c.y = c.y || 0; continue; }
      const b = FD.rectUnion(inner.map((m) => FD.nodeBounds(m)));
      const pad = 24, head = c.text ? 30 : 0;
      c.x = Math.round(b.x - pad); c.y = Math.round(b.y - pad - head);
      c.w = Math.round(b.w + pad * 2); c.h = Math.round(b.h + pad * 2 + head);
    }
  };
})();
