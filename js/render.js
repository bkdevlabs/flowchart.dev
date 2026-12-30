/* flowchart.dev — SVG rendering of nodes and connectors.
 * The same functions draw the live canvas and every export, so exports always
 * match what is on screen. Output uses presentation attributes only (no CSS
 * classes) so exported SVG is self-contained.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const n = FD.n;

  FD.DEFAULT_STYLE = {
    fill: '#ffffff', stroke: '#334155', strokeWidth: 1.5, dash: 'solid', opacity: 1, shadow: false,
    fontSize: 13, fontColor: '#1e293b', bold: false, italic: false, underline: false,
    align: 'center', valign: 'middle',
  };
  FD.DEFAULT_EDGE_STYLE = {
    stroke: '#475569', strokeWidth: 1.5, dash: 'solid', route: 'orthogonal', rounded: true,
    startArrow: 'none', endArrow: 'arrow', fontSize: 12, fontColor: '#1e293b', opacity: 1,
  };

  FD.ARROWS = [
    { id: 'none', label: 'None' }, { id: 'arrow', label: 'Arrow' }, { id: 'open', label: 'Open' },
    { id: 'triangle', label: 'Hollow' }, { id: 'diamond', label: 'Diamond' },
    { id: 'diamondOpen', label: 'Hollow diamond' }, { id: 'circle', label: 'Circle' }, { id: 'cross', label: 'Cross' },
  ];

  const dashArray = (dash, sw) =>
    dash === 'dashed' ? `${n(sw * 4)} ${n(sw * 3)}` : dash === 'dotted' ? `${n(sw)} ${n(sw * 2)}` : '';

  const strokeAttrs = (st) => {
    if (!st.stroke || st.stroke === 'none') return 'stroke="none"';
    const da = dashArray(st.dash, st.strokeWidth);
    return `stroke="${st.stroke}" stroke-width="${st.strokeWidth}" stroke-linejoin="round"${da ? ` stroke-dasharray="${da}"` : ''}`;
  };

  /* ---------------- nodes ---------------- */
  FD.shapeDef = (type) => (FD.has(FD.SHAPES, type) && FD.SHAPES[type]) || FD.SHAPES.rect;

  /** The box in node-local coordinates that the label is laid out in. */
  /* ---------- rotation ---------- */
  FD.rotation = (node) => ((((node && node.rotation) || 0) % 360) + 360) % 360;
  const rotVec = (v, deg) => {
    if (!deg) return { x: v.x, y: v.y };
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
  };
  FD.rotVec = rotVec;
  /** World point -> node-local point (origin at the node's unrotated top-left). */
  FD.toLocal = (node, p) => {
    const cx = node.x + node.w / 2, cy = node.y + node.h / 2;
    const d = rotVec({ x: p.x - cx, y: p.y - cy }, -FD.rotation(node));
    return { x: d.x + node.w / 2, y: d.y + node.h / 2 };
  };
  /** Node-local point -> world point. */
  FD.toWorldPt = (node, lp) => {
    const d = rotVec({ x: lp.x - node.w / 2, y: lp.y - node.h / 2 }, FD.rotation(node));
    return { x: node.x + node.w / 2 + d.x, y: node.y + node.h / 2 + d.y };
  };
  /** Axis-aligned box around the (possibly rotated) shape outline. */
  FD.nodeAABB = (node) => {
    if (!FD.rotation(node)) return { x: node.x, y: node.y, w: node.w, h: node.h };
    const pts = [[0, 0], [node.w, 0], [node.w, node.h], [0, node.h]].map(([x, y]) => FD.toWorldPt(node, { x, y }));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  /** Icon labels stay upright below the rotated icon; this is how far down to push them. */
  const labelDrop = (node) => (FD.rotation(node) ? (FD.nodeAABB(node).h - node.h) / 2 : 0);

  /** The box in node-local coordinates that the label is laid out in. */
  FD.textBox = (node) => {
    const def = FD.shapeDef(node.type);
    const { w, h } = node;
    if (def.pos === 'below') return { x: -50, y: h + 4 + labelDrop(node), w: w + 100, h: 0, valign: 'top' };
    if (def.textBox) return def.textBox(w, h);
    return { x: 6, y: 4, w: w - 12, h: h - 8 };
  };

  function layoutText(text, box, st, rotate) {
    const fs = st.fontSize;
    const lh = fs * 1.25;
    const bw = rotate ? box.h : box.w;
    const bh = rotate ? box.w : box.h;
    const lines = FD.wrapText(text, Math.max(10, bw), fs, st.bold, st.italic);
    const total = lines.length * lh;
    const valign = box.valign || st.valign;
    // local frame: origin at box top-left (unrotated) or centred frame (rotated)
    const ox = rotate ? box.x + box.w / 2 - bw / 2 : box.x;
    const oy = rotate ? box.y + box.h / 2 - bh / 2 : box.y;
    const top = valign === 'top' ? oy : valign === 'bottom' ? oy + bh - total : oy + (bh - total) / 2;
    const x = st.align === 'left' ? ox : st.align === 'right' ? ox + bw : ox + bw / 2;
    return { lines, lh, top, x, total, bw, bh, ox, oy };
  }

  function renderText(text, box, st, rotate) {
    if (!text) return '';
    const L = layoutText(text, box, st, rotate);
    const anchor = st.align === 'left' ? 'start' : st.align === 'right' ? 'end' : 'middle';
    let attrs = `font-family="${FD.FONT}" font-size="${st.fontSize}" fill="${st.fontColor}" text-anchor="${anchor}"`;
    if (st.bold) attrs += ' font-weight="bold"';
    if (st.italic) attrs += ' font-style="italic"';
    if (st.underline) attrs += ' text-decoration="underline"';
    if (rotate) attrs += ` transform="rotate(-90 ${n(box.x + box.w / 2)} ${n(box.y + box.h / 2)})"`;
    let out = `<text ${attrs} xml:space="preserve">`;
    L.lines.forEach((line, i) => {
      const y = L.top + i * L.lh + L.lh / 2 + st.fontSize * 0.35;
      out += `<tspan x="${n(L.x)}" y="${n(y)}">${FD.esc(line) || ' '}</tspan>`;
    });
    return out + '</text>';
  }

  FD.renderNode = (node, opts = {}) => {
    const def = FD.shapeDef(node.type);
    const st = node.style;
    const parts = def.parts(node.w, node.h);
    const sa = strokeAttrs(st);
    const rot = FD.rotation(node);
    const rotAttr = rot ? ` transform="rotate(${n(rot)} ${n(node.w / 2)} ${n(node.h / 2)})"` : '';
    let out = `<g data-node="${node.id}" transform="translate(${n(node.x)},${n(node.y)})"${st.opacity < 1 ? ` opacity="${st.opacity}"` : ''}>`;
    out += `<g${rotAttr}>`;
    if (!opts.export) out += `<rect x="0" y="0" width="${n(node.w)}" height="${n(node.h)}" fill="transparent"/>`;
    out += st.shadow ? '<g filter="url(#fd-shadow)">' : '<g>';
    if (def.id === 'image' && st.src) {
      // src is validated as a base64 raster data URI by the sanitizer
      out += `<image href="${st.src}" x="0" y="0" width="${n(node.w)}" height="${n(node.h)}" preserveAspectRatio="none"/>`;
      if (st.stroke !== 'none') out += `<rect x="0" y="0" width="${n(node.w)}" height="${n(node.h)}" fill="none" ${sa}/>`;
    }
    for (const p of parts) {
      let fill;
      if (p.fill === 'none') fill = 'fill="none"';
      else if (p.fill === 'shade') fill = `fill="${st.stroke === 'none' ? '#000000' : st.stroke}" fill-opacity="0.1"`;
      else if (p.fill === 'stroke') fill = `fill="${st.stroke === 'none' ? '#334155' : st.stroke}"`;
      else fill = `fill="${st.fill}"`;
      out += `<path d="${p.d}" ${fill} ${p.fill === 'stroke' ? 'stroke="none"' : sa}/>`;
    }
    out += '</g>';
    const text = opts.hideTextOf !== node.id ? renderText(node.text, FD.textBox(node), st, def.rotateText) : '';
    // labels under icons stay upright; all other text turns with its shape
    if (def.pos === 'below') out += '</g>' + text;
    else out += text + '</g>';
    return out + '</g>';
  };

  /** Bounds of a node including a label drawn below it. */
  FD.nodeBounds = (node) => {
    const def = FD.shapeDef(node.type);
    const b = FD.nodeAABB(node);
    if (def.pos === 'below' && node.text) {
      const box = FD.textBox(node);
      const L = layoutText(node.text, box, node.style, false);
      let maxW = 0;
      for (const l of L.lines) maxW = Math.max(maxW, FD.measure(l, node.style.fontSize, node.style.bold, node.style.italic));
      const cx = node.x + node.w / 2;
      const left = Math.min(b.x, cx - maxW / 2);
      const right = Math.max(b.x + b.w, cx + maxW / 2);
      const bottom = node.y + box.y + L.total;
      return { x: left, y: b.y, w: right - left, h: Math.max(b.y + b.h, bottom) - b.y };
    }
    return b;
  };

  /* ---------------- connector geometry ---------------- */
  const PORTS = FD.dict({
    n: { fx: 0.5, fy: 0, dx: 0, dy: -1 },
    e: { fx: 1, fy: 0.5, dx: 1, dy: 0 },
    s: { fx: 0.5, fy: 1, dx: 0, dy: 1 },
    w: { fx: 0, fy: 0.5, dx: -1, dy: 0 },
  });
  FD.PORTS = PORTS;

  FD.portPoint = (node, port) => {
    const p = PORTS[port];
    const w = FD.toWorldPt(node, { x: node.w * p.fx, y: node.h * p.fy });
    // routing works on axis directions: use the closest axis to the rotated normal
    const d = rotVec({ x: p.dx, y: p.dy }, FD.rotation(node));
    const dir = Math.abs(d.x) >= Math.abs(d.y) ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) };
    return { x: w.x, y: w.y, dir };
  };

  const center = (node) => ({ x: node.x + node.w / 2, y: node.y + node.h / 2 });

  FD.sideToward = (node, t) => {
    const lt = FD.toLocal(node, t);
    const dx = lt.x - node.w / 2, dy = lt.y - node.h / 2;
    if (Math.abs(dx) * node.h > Math.abs(dy) * node.w) return dx > 0 ? 'e' : 'w';
    return dy > 0 ? 's' : 'n';
  };

  const ROUNDISH = new Set(['ellipse', 'circle', 'usecase', 'connectorCircle', 'or', 'summing', 'initialState', 'finalState', 'interface', 'internet', 'router', 'loadBalancer']);
  const DIAMONDS = new Set(['decision', 'diamond', 'sort']);

  /** Where the line from the node centre toward t crosses the outline. */
  function perimeterPoint(node, t) {
    const lt = FD.toLocal(node, t);
    let dx = lt.x - node.w / 2, dy = lt.y - node.h / 2;
    if (!dx && !dy) return center(node);
    const a = node.w / 2, b = node.h / 2;
    let k;
    if (ROUNDISH.has(node.type)) k = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b));
    else if (DIAMONDS.has(node.type)) k = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
    else k = Math.min(dx ? a / Math.abs(dx) : Infinity, dy ? b / Math.abs(dy) : Infinity);
    return FD.toWorldPt(node, { x: a + dx * k, y: b + dy * k });
  }

  const dominantDir = (from, to) => {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (Math.abs(dx) >= Math.abs(dy)) return { x: dx >= 0 ? 1 : -1, y: 0 };
    return { x: 0, y: dy >= 0 ? 1 : -1 };
  };

  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      const last = out[out.length - 1];
      if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
      out.push({ x: p.x, y: p.y });
    }
    for (let i = out.length - 2; i > 0; i--) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5)) out.splice(i, 1);
    }
    return out;
  }

  function orthRoute(p1, d1, p2, d2, s1, s2) {
    const a = { x: p1.x + d1.x * s1, y: p1.y + d1.y * s1 };
    const b = { x: p2.x + d2.x * s2, y: p2.y + d2.y * s2 };
    const pts = [p1, a];
    const h1 = d1.x !== 0, h2 = d2.x !== 0;
    if (h1 && h2) {
      if (d1.x === -d2.x && (b.x - a.x) * d1.x >= 0) {
        const mx = (a.x + b.x) / 2; pts.push({ x: mx, y: a.y }, { x: mx, y: b.y });
      } else if (d1.x === d2.x) {
        const x = d1.x > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x); pts.push({ x, y: a.y }, { x, y: b.y });
      } else {
        const my = (a.y + b.y) / 2; pts.push({ x: a.x, y: my }, { x: b.x, y: my });
      }
    } else if (!h1 && !h2) {
      if (d1.y === -d2.y && (b.y - a.y) * d1.y >= 0) {
        const my = (a.y + b.y) / 2; pts.push({ x: a.x, y: my }, { x: b.x, y: my });
      } else if (d1.y === d2.y) {
        const y = d1.y > 0 ? Math.max(a.y, b.y) : Math.min(a.y, b.y); pts.push({ x: a.x, y }, { x: b.x, y });
      } else {
        const mx = (a.x + b.x) / 2; pts.push({ x: mx, y: a.y }, { x: mx, y: b.y });
      }
    } else if (h1) {
      if ((b.x - a.x) * d1.x >= 0 && (a.y - b.y) * d2.y >= 0) pts.push({ x: b.x, y: a.y });
      else pts.push({ x: a.x, y: b.y });
    } else {
      if ((b.y - a.y) * d1.y >= 0 && (a.x - b.x) * d2.x >= 0) pts.push({ x: a.x, y: b.y });
      else pts.push({ x: b.x, y: a.y });
    }
    pts.push(b, p2);
    return simplify(pts);
  }

  /** Resolve an edge to concrete points. Returns null when an end is missing. */
  FD.edgeGeometry = (edge, nodeMap) => {
    const st = edge.style;
    const route = st.route;
    const sNode = edge.source.node ? nodeMap.get(edge.source.node) : null;
    const tNode = edge.target.node ? nodeMap.get(edge.target.node) : null;
    if ((edge.source.node && !sNode) || (edge.target.node && !tNode)) return null;

    const ref = (node, end) => (node ? center(node) : { x: end.x, y: end.y });
    const sRef = ref(sNode, edge.source), tRef = ref(tNode, edge.target);
    const selfLoop = sNode && sNode === tNode;

    function resolve(node, end, otherRef, isSource) {
      if (!node) return { p: { x: end.x, y: end.y }, dir: null, free: true };
      let port = end.port;
      if (selfLoop && !port) port = isSource ? 'e' : 'n';
      if (port) { const pp = FD.portPoint(node, port); return { p: pp, dir: pp.dir }; }
      if (route === 'straight') return { p: perimeterPoint(node, otherRef), dir: null };
      const side = FD.sideToward(node, otherRef);
      const pp = FD.portPoint(node, side);
      return { p: pp, dir: pp.dir };
    }
    const A = resolve(sNode, edge.source, tRef, true);
    const B = resolve(tNode, edge.target, A.dir ? A.p : sRef, false);
    // when the source is floating, aim it at the resolved target point for better results
    if (sNode && !edge.source.port && route !== 'straight' && !selfLoop) {
      const side = FD.sideToward(sNode, B.p);
      const pp = FD.portPoint(sNode, side); A.p = pp; A.dir = pp.dir;
    }
    if (sNode && !edge.source.port && route === 'straight') A.p = perimeterPoint(sNode, B.p);

    // Straighten facing ends: a floating end on a rectangular side slides along
    // that side to line up with the other end instead of producing a small jog.
    if (route !== 'straight' && sNode && tNode && !selfLoop && !FD.rotation(sNode) && !FD.rotation(tNode) && A.dir && B.dir && A.dir.x === -B.dir.x && A.dir.y === -B.dir.y) {
      const axis = A.dir.x ? 'y' : 'x', size = axis === 'y' ? 'h' : 'w';
      const slides = (node, end) => !end.port && !ROUNDISH.has(node.type) && !DIAMONDS.has(node.type);
      const range = (node) => [node[axis] + Math.min(12, node[size] / 4), node[axis] + node[size] - Math.min(12, node[size] / 4)];
      const sFree = slides(sNode, edge.source), tFree = slides(tNode, edge.target);
      const [a1, a2] = range(sNode), [b1, b2] = range(tNode);
      if (sFree && tFree) {
        const lo = Math.max(a1, b1), hi = Math.min(a2, b2);
        if (hi >= lo) { const m = (lo + hi) / 2; A.p = Object.assign({}, A.p, { [axis]: m }); B.p = Object.assign({}, B.p, { [axis]: m }); }
      } else if (tFree && A.p[axis] >= b1 && A.p[axis] <= b2) B.p = Object.assign({}, B.p, { [axis]: A.p[axis] });
      else if (sFree && B.p[axis] >= a1 && B.p[axis] <= a2) A.p = Object.assign({}, A.p, { [axis]: B.p[axis] });
    }

    const p1 = A.p, p2 = B.p;
    if (route === 'straight') return { kind: 'line', points: [p1, p2] };

    const d1 = A.dir || dominantDir(p1, p2);
    const d2 = B.dir || dominantDir(p2, p1);
    if (route === 'curved') {
      const k = Math.max(30, Math.min(FD.dist(p1, p2) * 0.45, 160));
      const c1 = { x: p1.x + d1.x * k, y: p1.y + d1.y * k };
      const c2 = { x: p2.x + d2.x * k, y: p2.y + d2.y * k };
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24, u = 1 - t;
        pts.push({
          x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x,
          y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y,
        });
      }
      return { kind: 'curve', p1, c1, c2, p2, points: pts };
    }
    const stub = 18;
    return { kind: 'line', points: orthRoute(p1, d1, p2, d2, A.free ? 0 : stub, B.free ? 0 : stub) };
  };

  /* ---------------- connector drawing ---------------- */
  function arrowHead(type, tip, u, sw, color) {
    // u: unit vector pointing in the direction of travel (toward the tip)
    if (!type || type === 'none') return { svg: '', inset: 0 };
    const size = 7 + sw * 2.2;
    const px = -u.y, py = u.x; // perpendicular
    const at = (back, side) => `${n(tip.x - u.x * back + px * side)},${n(tip.y - u.y * back + py * side)}`;
    const tipS = `${n(tip.x)},${n(tip.y)}`;
    const sw2 = `stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"`;
    switch (type) {
      case 'arrow':
        return { svg: `<path d="M${tipS}L${at(size, size * 0.45)}L${at(size * 0.78, 0)}L${at(size, -size * 0.45)}Z" fill="${color}" ${sw2}/>`, inset: size * 0.7 };
      case 'open':
        return { svg: `<path d="M${at(size, size * 0.5)}L${tipS}L${at(size, -size * 0.5)}" fill="none" ${sw2} stroke-linecap="round"/>`, inset: sw * 0.6 };
      case 'triangle':
        return { svg: `<path d="M${tipS}L${at(size * 1.1, size * 0.55)}L${at(size * 1.1, -size * 0.55)}Z" fill="#ffffff" ${sw2}/>`, inset: size * 1.1 };
      case 'diamond':
      case 'diamondOpen': {
        const len = size * 1.5;
        return { svg: `<path d="M${tipS}L${at(len / 2, size * 0.42)}L${at(len, 0)}L${at(len / 2, -size * 0.42)}Z" fill="${type === 'diamond' ? color : '#ffffff'}" ${sw2}/>`, inset: len };
      }
      case 'cross': {
        const c = size * 0.42;
        const mid = (side, back) => at(back, side);
        return { svg: `<path d="M${mid(c, size * 0.5 + c)}L${mid(-c, size * 0.5 - c)}M${mid(-c, size * 0.5 + c)}L${mid(c, size * 0.5 - c)}" fill="none" ${sw2} stroke-linecap="round"/>`, inset: 0 };
      }
      case 'circle': {
        const r = size * 0.38;
        return { svg: `<circle cx="${n(tip.x - u.x * r)}" cy="${n(tip.y - u.y * r)}" r="${n(r)}" fill="${color}" ${sw2}/>`, inset: r * 2 };
      }
    }
    return { svg: '', inset: 0 };
  }

  const unit = (from, to) => {
    const d = FD.dist(from, to) || 1;
    return { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  };

  function roundedPath(pts, r) {
    if (pts.length < 3 || !r) return 'M' + pts.map((p) => `${n(p.x)},${n(p.y)}`).join('L');
    let d = `M${n(pts[0].x)},${n(pts[0].y)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const rr = Math.min(r, FD.dist(a, b) / 2, FD.dist(b, c) / 2);
      const u1 = unit(b, a), u2 = unit(b, c);
      d += `L${n(b.x + u1.x * rr)},${n(b.y + u1.y * rr)}Q${n(b.x)},${n(b.y)} ${n(b.x + u2.x * rr)},${n(b.y + u2.y * rr)}`;
    }
    const last = pts[pts.length - 1];
    return d + `L${n(last.x)},${n(last.y)}`;
  }

  FD.edgeLabelPoint = (geom) => FD.polylineMid(geom.points);

  FD.edgeLabelBox = (edge, geom) => {
    if (!edge.label) return null;
    const st = edge.style;
    const lines = FD.wrapText(edge.label, 180, st.fontSize, st.bold, st.italic);
    let w = 0;
    for (const l of lines) w = Math.max(w, FD.measure(l, st.fontSize, st.bold, st.italic));
    const lh = st.fontSize * 1.25;
    const h = lines.length * lh;
    const m = FD.edgeLabelPoint(geom);
    return { x: m.x - w / 2 - 4, y: m.y - h / 2 - 2, w: w + 8, h: h + 4, lines, lh, cx: m.x, cy: m.y };
  };

  FD.renderEdge = (edge, geom, opts = {}) => {
    const st = edge.style;
    const color = st.stroke;
    const sw = st.strokeWidth;
    let pathD;
    let heads = '';
    const pts = geom.points.map((p) => ({ x: p.x, y: p.y }));

    if (geom.kind === 'curve') {
      let { p1, c1, c2, p2 } = geom;
      const uEnd = unit(c2, p2), uStart = unit(c1, p1);
      const hs = arrowHead(st.startArrow, p1, uStart, sw, color);
      const he = arrowHead(st.endArrow, p2, uEnd, sw, color);
      heads = hs.svg + he.svg;
      p1 = { x: p1.x - uStart.x * hs.inset, y: p1.y - uStart.y * hs.inset };
      p2 = { x: p2.x - uEnd.x * he.inset, y: p2.y - uEnd.y * he.inset };
      pathD = `M${n(p1.x)},${n(p1.y)}C${n(c1.x)},${n(c1.y)} ${n(c2.x)},${n(c2.y)} ${n(p2.x)},${n(p2.y)}`;
    } else {
      const last = pts.length - 1;
      const uEnd = unit(pts[last - 1], pts[last]);
      const uStart = unit(pts[1], pts[0]);
      const hs = arrowHead(st.startArrow, pts[0], uStart, sw, color);
      const he = arrowHead(st.endArrow, pts[last], uEnd, sw, color);
      heads = hs.svg + he.svg;
      const segE = FD.dist(pts[last - 1], pts[last]);
      const segS = FD.dist(pts[0], pts[1]);
      if (he.inset && segE > he.inset) pts[last] = { x: pts[last].x - uEnd.x * he.inset, y: pts[last].y - uEnd.y * he.inset };
      if (hs.inset && segS > hs.inset) pts[0] = { x: pts[0].x - uStart.x * hs.inset, y: pts[0].y - uStart.y * hs.inset };
      pathD = roundedPath(pts, st.rounded && st.route === 'orthogonal' ? 8 : 0);
    }

    const da = dashArray(st.dash, sw);
    let out = `<g data-edge="${edge.id}"${st.opacity < 1 ? ` opacity="${st.opacity}"` : ''}>`;
    if (!opts.export) {
      const hitD = geom.kind === 'curve' ? pathD : 'M' + geom.points.map((p) => `${n(p.x)},${n(p.y)}`).join('L');
      out += `<path d="${hitD}" fill="none" stroke="transparent" stroke-width="14" stroke-linejoin="round"/>`;
    }
    out += `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"${da ? ` stroke-dasharray="${da}"` : ''}/>`;
    out += heads;
    if (edge.label && opts.hideTextOf !== edge.id) {
      const box = FD.edgeLabelBox(edge, geom);
      out += `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="3" fill="${opts.labelBg || '#ffffff'}"/>`;
      let attrs = `font-family="${FD.FONT}" font-size="${st.fontSize}" fill="${st.fontColor}" text-anchor="middle"`;
      if (st.bold) attrs += ' font-weight="bold"';
      if (st.italic) attrs += ' font-style="italic"';
      out += `<text ${attrs} xml:space="preserve">`;
      box.lines.forEach((line, i) => {
        const y = box.y + 2 + i * box.lh + box.lh / 2 + st.fontSize * 0.35;
        out += `<tspan x="${n(box.cx)}" y="${n(y)}">${FD.esc(line) || ' '}</tspan>`;
      });
      out += '</text>';
    }
    return out + '</g>';
  };

  FD.SHADOW_DEF = '<filter id="fd-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.18"/></filter>';

  /** Render a whole diagram (or a subset) to an SVG fragment. */
  FD.renderDiagram = (doc, opts = {}) => {
    const nodeMap = opts.nodeMap || new Map(doc.nodes.map((nd) => [nd.id, nd]));
    let out = '';
    for (const nd of doc.nodes) out += FD.renderNode(nd, opts);
    for (const e of doc.edges) {
      const g = FD.edgeGeometry(e, nodeMap);
      if (g) out += FD.renderEdge(e, g, opts);
    }
    return out;
  };

  /** Throws if the diagram can't be drawn (checked before anything outside is opened). */
  FD.checkRenderable = (doc) => {
    const out = FD.renderDiagram(doc);
    const b = FD.diagramBounds(doc);
    if (typeof out !== 'string' || (doc.nodes.length && ![b.x, b.y, b.w, b.h].every(Number.isFinite))) throw new Error('Diagram could not be drawn');
    return true;
  };

  /** Bounding box of everything in the diagram (or a subset). */
  FD.diagramBounds = (doc, nodeMap) => {
    nodeMap = nodeMap || new Map(doc.nodes.map((nd) => [nd.id, nd]));
    const rects = doc.nodes.map(FD.nodeBounds);
    for (const e of doc.edges) {
      const g = FD.edgeGeometry(e, nodeMap);
      if (!g) continue;
      for (const p of g.points) rects.push({ x: p.x - 8, y: p.y - 8, w: 16, h: 16 });
      const lb = FD.edgeLabelBox(e, g);
      if (lb) rects.push(lb);
    }
    return FD.rectUnion(rects);
  };
})();
