/* flowchart.dev — shape library, organised by category.
 *
 * Every shape is drawn from a list of path "parts" in local coordinates (0..w, 0..h).
 * A part's `fill` may be omitted (uses the node fill), 'none', 'shade' (a light
 * overlay of the stroke colour) or 'stroke' (solid stroke colour, for dots/details).
 */
(function () {
  'use strict';
  const FD = window.FD;
  const n = FD.n;

  /* ---------- path helpers ---------- */
  const R = (x, y, w, h, r = 0) => {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (!r) return `M${n(x)},${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
    return `M${n(x + r)},${n(y)}H${n(x + w - r)}A${n(r)},${n(r)} 0 0 1 ${n(x + w)},${n(y + r)}` +
      `V${n(y + h - r)}A${n(r)},${n(r)} 0 0 1 ${n(x + w - r)},${n(y + h)}H${n(x + r)}` +
      `A${n(r)},${n(r)} 0 0 1 ${n(x)},${n(y + h - r)}V${n(y + r)}A${n(r)},${n(r)} 0 0 1 ${n(x + r)},${n(y)}Z`;
  };
  const E = (cx, cy, rx, ry) =>
    `M${n(cx - rx)},${n(cy)}A${n(rx)},${n(ry)} 0 1 0 ${n(cx + rx)},${n(cy)}A${n(rx)},${n(ry)} 0 1 0 ${n(cx - rx)},${n(cy)}Z`;
  const P = (pts, close = true) => 'M' + pts.map((p) => `${n(p[0])},${n(p[1])}`).join('L') + (close ? 'Z' : '');
  const L = (x1, y1, x2, y2) => `M${n(x1)},${n(y1)}L${n(x2)},${n(y2)}`;
  /** Scale a path written in unit coordinates (pairs "x,y" only — no arcs). */
  const U = (d, w, h) => d.replace(/(-?\d*\.?\d+),(-?\d*\.?\d+)/g, (m, a, b) => `${n(a * w)},${n(b * h)}`);

  const star = (w, h, points, inner) => {
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? inner : 1;
      const a = -Math.PI / 2 + (i * Math.PI) / points;
      pts.push([w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2]);
    }
    return P(pts);
  };

  const cylinder = (x, y, w, h, ry) =>
    [
      { d: `M${n(x)},${n(y + ry)}L${n(x)},${n(y + h - ry)}A${n(w / 2)},${n(ry)} 0 0 0 ${n(x + w)},${n(y + h - ry)}L${n(x + w)},${n(y + ry)}A${n(w / 2)},${n(ry)} 0 0 0 ${n(x)},${n(y + ry)}Z` },
      { d: E(x + w / 2, y + ry, w / 2, ry) },
    ];

  const docPath = (x, y, w, h) =>
    `M${n(x)},${n(y)}H${n(x + w)}V${n(y + h * 0.85)}Q${n(x + w * 0.75)},${n(y + h * 0.7)} ${n(x + w * 0.5)},${n(y + h * 0.85)}T${n(x)},${n(y + h * 0.85)}Z`;

  const cloudD = 'M0.25,0.95C0.05,0.95 0,0.66 0.17,0.56C0.1,0.28 0.38,0.12 0.5,0.3C0.58,0.02 0.9,0.05 0.86,0.36C1.02,0.4 1.02,0.78 0.84,0.82C0.86,0.95 0.78,0.97 0.72,0.95Z';

  const blockArrow = (w, h, dir) => {
    let pts = [[0, 0.3], [0.62, 0.3], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.7], [0, 0.7]];
    if (dir === 'left') pts = pts.map(([x, y]) => [1 - x, y]);
    if (dir === 'down') pts = pts.map(([x, y]) => [y, x]);
    if (dir === 'up') pts = pts.map(([x, y]) => [y, 1 - x]);
    return P(pts.map(([x, y]) => [x * w, y * h]));
  };

  /* ---------- default styles ---------- */
  const ICON = { pos: 'below', aspect: true, w: 56, h: 56 };
  const noBox = { fill: 'none', stroke: 'none' };

  /* ---------- categories ---------- */
  FD.CATEGORIES = [
    { id: 'general', label: 'General' },
    { id: 'flowchart', label: 'Flowchart' },
    { id: 'arrows', label: 'Block Arrows' },
    { id: 'containers', label: 'Containers & Lanes' },
    { id: 'uml', label: 'UML & Software' },
    { id: 'network', label: 'Network & Cloud' },
  ];

  const S = [
    /* ===== General ===== */
    { id: 'text', cat: 'general', label: 'Text', w: 100, h: 30, text: 'Text', style: noBox,
      parts: () => [] },
    { id: 'rect', cat: 'general', label: 'Rectangle', w: 120, h: 60,
      parts: (w, h) => [{ d: R(0, 0, w, h) }] },
    { id: 'rounded', cat: 'general', label: 'Rounded Rectangle', w: 120, h: 60,
      parts: (w, h) => [{ d: R(0, 0, w, h, Math.min(10, h / 4)) }] },
    { id: 'ellipse', cat: 'general', label: 'Ellipse', w: 120, h: 70,
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }],
      textBox: (w, h) => ({ x: w * 0.15, y: h * 0.15, w: w * 0.7, h: h * 0.7 }) },
    { id: 'circle', cat: 'general', label: 'Circle', w: 80, h: 80, aspect: true,
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }],
      textBox: (w, h) => ({ x: w * 0.15, y: h * 0.15, w: w * 0.7, h: h * 0.7 }) },
    { id: 'square', cat: 'general', label: 'Square', w: 80, h: 80, aspect: true,
      parts: (w, h) => [{ d: R(0, 0, w, h) }] },
    { id: 'diamond', cat: 'general', label: 'Diamond', w: 100, h: 100,
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) }],
      textBox: (w, h) => ({ x: w / 4, y: h / 4, w: w / 2, h: h / 2 }) },
    { id: 'triangle', cat: 'general', label: 'Triangle', w: 90, h: 80,
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h], [0, h]]) }],
      textBox: (w, h) => ({ x: w * 0.2, y: h * 0.45, w: w * 0.6, h: h * 0.5 }) },
    { id: 'hexagon', cat: 'general', label: 'Hexagon', w: 120, h: 70,
      parts: (w, h) => { const s = Math.min(w * 0.25, h / 2); return [{ d: P([[s, 0], [w - s, 0], [w, h / 2], [w - s, h], [s, h], [0, h / 2]]) }]; } },
    { id: 'parallelogram', cat: 'general', label: 'Parallelogram', w: 120, h: 60,
      parts: (w, h) => { const s = Math.min(w * 0.2, 24); return [{ d: P([[s, 0], [w, 0], [w - s, h], [0, h]]) }]; } },
    { id: 'trapezoid', cat: 'general', label: 'Trapezoid', w: 120, h: 60,
      parts: (w, h) => { const s = Math.min(w * 0.2, 24); return [{ d: P([[s, 0], [w - s, 0], [w, h], [0, h]]) }]; } },
    { id: 'pentagon', cat: 'general', label: 'Pentagon', w: 90, h: 86,
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h * 0.38], [w * 0.81, h], [w * 0.19, h], [0, h * 0.38]]) }],
      textBox: (w, h) => ({ x: w * 0.18, y: h * 0.3, w: w * 0.64, h: h * 0.62 }) },
    { id: 'octagon', cat: 'general', label: 'Octagon', w: 90, h: 90,
      parts: (w, h) => { const s = Math.min(w, h) * 0.29; return [{ d: P([[s, 0], [w - s, 0], [w, s], [w, h - s], [w - s, h], [s, h], [0, h - s], [0, s]]) }]; } },
    { id: 'star', cat: 'general', label: 'Star', w: 90, h: 86, aspect: true,
      parts: (w, h) => [{ d: star(w, h, 5, 0.45) }],
      textBox: (w, h) => ({ x: w * 0.3, y: h * 0.35, w: w * 0.4, h: h * 0.35 }) },
    { id: 'cylinder', cat: 'general', label: 'Cylinder', w: 80, h: 100,
      parts: (w, h) => cylinder(0, 0, w, h, Math.min(h * 0.15, 14)),
      textBox: (w, h) => ({ x: 4, y: Math.min(h * 0.15, 14) * 2, w: w - 8, h: h - Math.min(h * 0.15, 14) * 3 }) },
    { id: 'cloud', cat: 'general', label: 'Cloud', w: 130, h: 80,
      parts: (w, h) => [{ d: U(cloudD, w, h) }],
      textBox: (w, h) => ({ x: w * 0.2, y: h * 0.35, w: w * 0.6, h: h * 0.5 }) },
    { id: 'note', cat: 'general', label: 'Note', w: 110, h: 80, style: { fill: '#fff9db' },
      parts: (w, h) => { const f = Math.min(16, w / 3, h / 3); return [{ d: P([[0, 0], [w - f, 0], [w, f], [w, h], [0, h]]) }, { d: P([[w - f, 0], [w - f, f], [w, f]]), fill: 'shade' }]; } },
    { id: 'callout', cat: 'general', label: 'Callout', w: 120, h: 80,
      parts: (w, h) => [{ d: P([[0, 0], [w, 0], [w, h * 0.75], [w * 0.45, h * 0.75], [w * 0.22, h], [w * 0.25, h * 0.75], [0, h * 0.75]]) }],
      textBox: (w, h) => ({ x: 4, y: 4, w: w - 8, h: h * 0.75 - 8 }) },
    { id: 'cube', cat: 'general', label: 'Cube', w: 100, h: 90,
      parts: (w, h) => { const d = Math.min(w, h) * 0.2; return [
        { d: P([[0, d], [w - d, d], [w - d, h], [0, h]]) },
        { d: P([[0, d], [d, 0], [w, 0], [w - d, d]]) }, { d: P([[0, d], [d, 0], [w, 0], [w - d, d]]), fill: 'shade' },
        { d: P([[w - d, d], [w, 0], [w, h - d], [w - d, h]]) }, { d: P([[w - d, d], [w, 0], [w, h - d], [w - d, h]]), fill: 'shade' },
      ]; },
      textBox: (w, h) => { const d = Math.min(w, h) * 0.2; return { x: 4, y: d + 4, w: w - d - 8, h: h - d - 8 }; } },
    { id: 'plus', cat: 'general', label: 'Cross', w: 70, h: 70, aspect: true,
      parts: (w, h) => [{ d: P([[w * 0.35, 0], [w * 0.65, 0], [w * 0.65, h * 0.35], [w, h * 0.35], [w, h * 0.65], [w * 0.65, h * 0.65], [w * 0.65, h], [w * 0.35, h], [w * 0.35, h * 0.65], [0, h * 0.65], [0, h * 0.35], [w * 0.35, h * 0.35]]) }] },

    /* ===== Flowchart ===== */
    { id: 'terminator', cat: 'flowchart', label: 'Start / End', w: 120, h: 50, text: 'Start',
      parts: (w, h) => [{ d: R(0, 0, w, h, h / 2) }] },
    { id: 'process', cat: 'flowchart', label: 'Process', w: 120, h: 60, text: 'Process',
      parts: (w, h) => [{ d: R(0, 0, w, h) }] },
    { id: 'decision', cat: 'flowchart', label: 'Decision', w: 120, h: 90, text: 'Decision?',
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) }],
      textBox: (w, h) => ({ x: w / 4, y: h / 4, w: w / 2, h: h / 2 }) },
    { id: 'data', cat: 'flowchart', label: 'Data (I/O)', w: 120, h: 60, text: 'Input / Output',
      parts: (w, h) => { const s = Math.min(w * 0.2, 24); return [{ d: P([[s, 0], [w, 0], [w - s, h], [0, h]]) }]; },
      textBox: (w, h) => { const s = Math.min(w * 0.2, 24); return { x: s, y: 4, w: w - 2 * s, h: h - 8 }; } },
    { id: 'predefined', cat: 'flowchart', label: 'Predefined Process', w: 130, h: 60, text: 'Subroutine',
      parts: (w, h) => { const s = Math.min(w * 0.1, 14); return [{ d: R(0, 0, w, h) }, { d: L(s, 0, s, h) + L(w - s, 0, w - s, h), fill: 'none' }]; },
      textBox: (w, h) => { const s = Math.min(w * 0.1, 14); return { x: s + 4, y: 4, w: w - 2 * s - 8, h: h - 8 }; } },
    { id: 'document', cat: 'flowchart', label: 'Document', w: 120, h: 70, text: 'Document',
      parts: (w, h) => [{ d: docPath(0, 0, w, h) }],
      textBox: (w, h) => ({ x: 4, y: 4, w: w - 8, h: h * 0.78 - 8 }) },
    { id: 'multidoc', cat: 'flowchart', label: 'Multiple Documents', w: 120, h: 76, text: 'Documents',
      parts: (w, h) => { const o = Math.min(8, w * 0.06); return [
        { d: docPath(o * 2, 0, w - o * 2, h - o * 2) }, { d: docPath(o, o, w - o * 2, h - o * 2) }, { d: docPath(0, o * 2, w - o * 2, h - o * 2) }]; },
      textBox: (w, h) => { const o = Math.min(8, w * 0.06); return { x: 4, y: o * 2 + 4, w: w - o * 2 - 8, h: (h - o * 2) * 0.78 - 8 }; } },
    { id: 'manualInput', cat: 'flowchart', label: 'Manual Input', w: 120, h: 60, text: 'Manual input',
      parts: (w, h) => [{ d: P([[0, h * 0.3], [w, 0], [w, h], [0, h]]) }],
      textBox: (w, h) => ({ x: 4, y: h * 0.25, w: w - 8, h: h * 0.75 - 4 }) },
    { id: 'manualOp', cat: 'flowchart', label: 'Manual Operation', w: 120, h: 60, text: 'Manual operation',
      parts: (w, h) => [{ d: P([[0, 0], [w, 0], [w * 0.8, h], [w * 0.2, h]]) }],
      textBox: (w, h) => ({ x: w * 0.15, y: 4, w: w * 0.7, h: h - 8 }) },
    { id: 'preparation', cat: 'flowchart', label: 'Preparation', w: 120, h: 60, text: 'Preparation',
      parts: (w, h) => { const s = Math.min(w * 0.2, h / 2); return [{ d: P([[s, 0], [w - s, 0], [w, h / 2], [w - s, h], [s, h], [0, h / 2]]) }]; } },
    { id: 'database', cat: 'flowchart', label: 'Database', w: 80, h: 90, text: 'Database',
      parts: (w, h) => cylinder(0, 0, w, h, Math.min(h * 0.15, 14)),
      textBox: (w, h) => ({ x: 4, y: Math.min(h * 0.15, 14) * 2, w: w - 8, h: h - Math.min(h * 0.15, 14) * 3 }) },
    { id: 'storedData', cat: 'flowchart', label: 'Stored Data', w: 120, h: 60, text: 'Stored data',
      parts: (w, h) => [{ d: U('M0.15,0L1,0Q0.85,0.5 1,1L0.15,1Q0,0.5 0.15,0Z', w, h) }],
      textBox: (w, h) => ({ x: w * 0.12, y: 4, w: w * 0.74, h: h - 8 }) },
    { id: 'internalStorage', cat: 'flowchart', label: 'Internal Storage', w: 100, h: 80, text: 'Storage',
      parts: (w, h) => { const s = Math.min(14, w * 0.15), t = Math.min(14, h * 0.2); return [{ d: R(0, 0, w, h) }, { d: L(s, 0, s, h) + L(0, t, w, t), fill: 'none' }]; },
      textBox: (w, h) => ({ x: Math.min(14, w * 0.15) + 4, y: Math.min(14, h * 0.2) + 4, w: w - Math.min(14, w * 0.15) - 8, h: h - Math.min(14, h * 0.2) - 8 }) },
    { id: 'delay', cat: 'flowchart', label: 'Delay', w: 110, h: 60, text: 'Delay',
      parts: (w, h) => [{ d: U('M0,0L0.62,0C1.04,0 1.04,1 0.62,1L0,1Z', w, h) }],
      textBox: (w, h) => ({ x: 4, y: 4, w: w * 0.8, h: h - 8 }) },
    { id: 'display', cat: 'flowchart', label: 'Display', w: 120, h: 60, text: 'Display',
      parts: (w, h) => [{ d: U('M0.18,0L0.82,0C1.04,0 1.04,1 0.82,1L0.18,1L0,0.5Z', w, h) }],
      textBox: (w, h) => ({ x: w * 0.16, y: 4, w: w * 0.7, h: h - 8 }) },
    { id: 'connectorCircle', cat: 'flowchart', label: 'On-page Reference', w: 50, h: 50, aspect: true, text: 'A',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }] },
    { id: 'offPage', cat: 'flowchart', label: 'Off-page Reference', w: 70, h: 70, text: '1',
      parts: (w, h) => [{ d: P([[0, 0], [w, 0], [w, h * 0.65], [w / 2, h], [0, h * 0.65]]) }],
      textBox: (w, h) => ({ x: 4, y: 4, w: w - 8, h: h * 0.62 }) },
    { id: 'merge', cat: 'flowchart', label: 'Merge', w: 80, h: 70,
      parts: (w, h) => [{ d: P([[0, 0], [w, 0], [w / 2, h]]) }],
      textBox: (w, h) => ({ x: w * 0.2, y: 4, w: w * 0.6, h: h * 0.45 }) },
    { id: 'extract', cat: 'flowchart', label: 'Extract', w: 80, h: 70,
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h], [0, h]]) }],
      textBox: (w, h) => ({ x: w * 0.2, y: h * 0.5, w: w * 0.6, h: h * 0.45 }) },
    { id: 'collate', cat: 'flowchart', label: 'Collate', w: 70, h: 80,
      parts: (w, h) => [{ d: P([[0, 0], [w, 0], [0, h], [w, h]]) }], text: '' },
    { id: 'sort', cat: 'flowchart', label: 'Sort', w: 80, h: 80,
      parts: (w, h) => [{ d: P([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) }, { d: L(0, h / 2, w, h / 2), fill: 'none' }], text: '' },
    { id: 'or', cat: 'flowchart', label: 'Or', w: 50, h: 50, aspect: true, text: '',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }, { d: L(w / 2, 0, w / 2, h) + L(0, h / 2, w, h / 2), fill: 'none' }] },
    { id: 'summing', cat: 'flowchart', label: 'Summing Junction', w: 50, h: 50, aspect: true, text: '',
      parts: (w, h) => { const k = 0.1464; return [{ d: E(w / 2, h / 2, w / 2, h / 2) }, { d: L(w * k, h * k, w * (1 - k), h * (1 - k)) + L(w * (1 - k), h * k, w * k, h * (1 - k)), fill: 'none' }]; } },
    { id: 'card', cat: 'flowchart', label: 'Card', w: 110, h: 70, text: 'Card',
      parts: (w, h) => [{ d: P([[Math.min(w * 0.2, 20), 0], [w, 0], [w, h], [0, h], [0, Math.min(h * 0.3, 20)]]) }] },
    { id: 'loopLimit', cat: 'flowchart', label: 'Loop Limit', w: 120, h: 60, text: 'Loop',
      parts: (w, h) => { const s = Math.min(w * 0.15, 18), t = Math.min(h * 0.3, 18); return [{ d: P([[s, 0], [w - s, 0], [w, t], [w, h], [0, h], [0, t]]) }]; } },

    /* ===== Block arrows ===== */
    { id: 'arrowRight', cat: 'arrows', label: 'Arrow Right', w: 120, h: 60, parts: (w, h) => [{ d: blockArrow(w, h, 'right') }], textBox: (w, h) => ({ x: 4, y: h * 0.3, w: w * 0.62, h: h * 0.4 }) },
    { id: 'arrowLeft', cat: 'arrows', label: 'Arrow Left', w: 120, h: 60, parts: (w, h) => [{ d: blockArrow(w, h, 'left') }], textBox: (w, h) => ({ x: w * 0.38, y: h * 0.3, w: w * 0.6, h: h * 0.4 }) },
    { id: 'arrowUp', cat: 'arrows', label: 'Arrow Up', w: 60, h: 120, parts: (w, h) => [{ d: blockArrow(w, h, 'up') }], textBox: (w, h) => ({ x: w * 0.3, y: h * 0.38, w: w * 0.4, h: h * 0.6 }) },
    { id: 'arrowDown', cat: 'arrows', label: 'Arrow Down', w: 60, h: 120, parts: (w, h) => [{ d: blockArrow(w, h, 'down') }], textBox: (w, h) => ({ x: w * 0.3, y: 4, w: w * 0.4, h: h * 0.6 }) },
    { id: 'arrowDouble', cat: 'arrows', label: 'Double Arrow', w: 140, h: 60,
      parts: (w, h) => [{ d: P([[0, h / 2], [w * 0.25, 0], [w * 0.25, h * 0.3], [w * 0.75, h * 0.3], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.75, h * 0.7], [w * 0.25, h * 0.7], [w * 0.25, h]]) }],
      textBox: (w, h) => ({ x: w * 0.25, y: h * 0.3, w: w * 0.5, h: h * 0.4 }) },
    { id: 'chevron', cat: 'arrows', label: 'Chevron', w: 120, h: 60,
      parts: (w, h) => { const s = Math.min(w * 0.25, h / 2); return [{ d: P([[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h], [s, h / 2]]) }]; },
      textBox: (w, h) => { const s = Math.min(w * 0.25, h / 2); return { x: s, y: 4, w: w - 2 * s, h: h - 8 }; } },
    { id: 'step', cat: 'arrows', label: 'Step', w: 120, h: 60,
      parts: (w, h) => { const s = Math.min(w * 0.25, h / 2); return [{ d: P([[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h]]) }]; },
      textBox: (w, h) => ({ x: 4, y: 4, w: w - Math.min(w * 0.25, h / 2) - 4, h: h - 8 }) },
    { id: 'notched', cat: 'arrows', label: 'Notched Arrow', w: 120, h: 60,
      parts: (w, h) => [{ d: P([[0, h * 0.3], [w * 0.62, h * 0.3], [w * 0.62, 0], [w, h / 2], [w * 0.62, h], [w * 0.62, h * 0.7], [0, h * 0.7], [w * 0.12, h / 2]]) }],
      textBox: (w, h) => ({ x: w * 0.12, y: h * 0.3, w: w * 0.5, h: h * 0.4 }) },

    /* ===== Containers ===== */
    { id: 'container', cat: 'containers', label: 'Container', w: 260, h: 180, container: true, text: 'Group',
      style: { fill: 'none', dash: 'dashed', valign: 'top', align: 'left' },
      parts: (w, h) => [{ d: R(0, 0, w, h, 8) }],
      textBox: (w, h) => ({ x: 10, y: 6, w: w - 20, h: 24 }) },
    { id: 'frame', cat: 'containers', label: 'Frame', w: 260, h: 180, container: true, text: 'Frame',
      style: { fill: '#f8fafc', valign: 'top', align: 'left', bold: true },
      parts: (w, h) => [{ d: R(0, 0, w, h, 4) }],
      textBox: (w, h) => ({ x: 10, y: 8, w: w - 20, h: 24 }) },
    { id: 'laneV', cat: 'containers', label: 'Vertical Lane', w: 200, h: 320, container: true, text: 'Lane',
      style: { fill: '#ffffff', bold: true },
      parts: (w, h) => { const t = Math.min(32, h / 3); return [{ d: R(0, 0, w, h) }, { d: R(0, 0, w, t), fill: 'shade' }, { d: L(0, t, w, t), fill: 'none' }]; },
      textBox: (w, h) => ({ x: 6, y: 0, w: w - 12, h: Math.min(32, h / 3) }) },
    { id: 'laneH', cat: 'containers', label: 'Horizontal Lane', w: 420, h: 160, container: true, text: 'Lane',
      style: { fill: '#ffffff', bold: true }, rotateText: true,
      parts: (w, h) => { const t = Math.min(32, w / 3); return [{ d: R(0, 0, w, h) }, { d: R(0, 0, t, h), fill: 'shade' }, { d: L(t, 0, t, h), fill: 'none' }]; },
      textBox: (w, h) => ({ x: 0, y: 6, w: Math.min(32, w / 3), h: h - 12 }) },

    /* ===== UML & Software ===== */
    { id: 'actor', cat: 'uml', label: 'Actor', w: 40, h: 80, pos: 'below', text: 'Actor', aspect: true,
      parts: (w, h) => [
        { d: E(w / 2, h * 0.12, h * 0.11, h * 0.11) },
        { d: L(w / 2, h * 0.23, w / 2, h * 0.62) + L(0, h * 0.35, w, h * 0.35) + L(w / 2, h * 0.62, 0, h) + L(w / 2, h * 0.62, w, h), fill: 'none' },
      ] },
    { id: 'class', cat: 'uml', label: 'Class', w: 160, h: 110, text: 'ClassName', style: { bold: true },
      parts: (w, h) => { const t = Math.min(28, h / 3); const m = t + (h - t) * 0.45; return [{ d: R(0, 0, w, h) }, { d: L(0, t, w, t) + L(0, m, w, m), fill: 'none' }]; },
      textBox: (w, h) => ({ x: 4, y: 0, w: w - 8, h: Math.min(28, h / 3) }) },
    { id: 'entity', cat: 'uml', label: 'Entity (ER)', w: 160, h: 120, text: 'Entity', style: { bold: true },
      parts: (w, h) => { const t = Math.min(30, h / 3); return [{ d: R(0, 0, w, h, 4) }, { d: R(0, 0, w, t, 4), fill: 'shade' }, { d: L(0, t, w, t), fill: 'none' }]; },
      textBox: (w, h) => ({ x: 4, y: 0, w: w - 8, h: Math.min(30, h / 3) }) },
    { id: 'component', cat: 'uml', label: 'Component', w: 140, h: 70, text: 'Component',
      parts: (w, h) => [{ d: R(10, 0, w - 10, h) }, { d: R(0, h * 0.2, 20, h * 0.18) }, { d: R(0, h * 0.6, 20, h * 0.18) }],
      textBox: (w, h) => ({ x: 24, y: 4, w: w - 28, h: h - 8 }) },
    { id: 'package', cat: 'uml', label: 'Package', w: 140, h: 90, text: 'package',
      parts: (w, h) => { const t = Math.min(18, h / 4); return [{ d: P([[0, 0], [w * 0.4, 0], [w * 0.4, t], [w, t], [w, h], [0, h]]) }, { d: L(0, t, w * 0.4, t), fill: 'none' }]; },
      textBox: (w, h) => ({ x: 4, y: Math.min(18, h / 4) + 4, w: w - 8, h: h - Math.min(18, h / 4) - 8 }) },
    { id: 'usecase', cat: 'uml', label: 'Use Case', w: 130, h: 64, text: 'Use case',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }],
      textBox: (w, h) => ({ x: w * 0.12, y: h * 0.12, w: w * 0.76, h: h * 0.76 }) },
    { id: 'state', cat: 'uml', label: 'State', w: 120, h: 56, text: 'State',
      parts: (w, h) => [{ d: R(0, 0, w, h, Math.min(16, h / 2)) }] },
    { id: 'initialState', cat: 'uml', label: 'Initial State', w: 30, h: 30, aspect: true, text: '',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2), fill: 'stroke' }] },
    { id: 'finalState', cat: 'uml', label: 'Final State', w: 32, h: 32, aspect: true, text: '',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }, { d: E(w / 2, h / 2, w * 0.3, h * 0.3), fill: 'stroke' }] },
    { id: 'interface', cat: 'uml', label: 'Interface', w: 30, h: 30, aspect: true, pos: 'below', text: 'Interface',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) }] },
    { id: 'browser', cat: 'uml', label: 'Browser Window', w: 180, h: 120, text: '',
      parts: (w, h) => [{ d: R(0, 0, w, h, 6) }, { d: L(0, 20, w, 20), fill: 'none' },
        { d: E(10, 10, 3, 3) + E(20, 10, 3, 3) + E(30, 10, 3, 3), fill: 'stroke' }],
      textBox: (w, h) => ({ x: 4, y: 24, w: w - 8, h: h - 28 }) },

    /* ===== Network & Cloud icons ===== */
    { id: 'user', cat: 'network', label: 'User', ...ICON, text: 'User',
      parts: (w, h) => [{ d: E(w / 2, h * 0.3, w * 0.2, h * 0.2) }, { d: U('M0.1,1C0.1,0.6 0.9,0.6 0.9,1Z', w, h) }] },
    { id: 'users', cat: 'network', label: 'Users', ...ICON, text: 'Users',
      parts: (w, h) => [
        { d: E(w * 0.66, h * 0.28, w * 0.15, h * 0.15) }, { d: U('M0.4,0.86C0.4,0.52 0.98,0.52 0.98,0.86Z', w, h) },
        { d: E(w * 0.36, h * 0.38, w * 0.17, h * 0.17) }, { d: U('M0.02,1C0.02,0.62 0.7,0.62 0.7,1Z', w, h) }] },
    { id: 'server', cat: 'network', label: 'Server', ...ICON, text: 'Server',
      parts: (w, h) => {
        const parts = [];
        for (let i = 0; i < 3; i++) {
          const y = h * (0.04 + i * 0.32);
          parts.push({ d: R(w * 0.08, y, w * 0.84, h * 0.28, 3) });
          parts.push({ d: E(w * 0.22, y + h * 0.14, w * 0.04, h * 0.04), fill: 'stroke' });
          parts.push({ d: L(w * 0.5, y + h * 0.14, w * 0.8, y + h * 0.14), fill: 'none' });
        }
        return parts;
      } },
    { id: 'desktop', cat: 'network', label: 'Desktop', ...ICON, text: 'Desktop',
      parts: (w, h) => [{ d: R(0, h * 0.06, w, h * 0.62, 3) }, { d: R(w * 0.06, h * 0.12, w * 0.88, h * 0.5), fill: 'shade' },
        { d: P([[w * 0.4, h * 0.68], [w * 0.6, h * 0.68], [w * 0.64, h * 0.88], [w * 0.36, h * 0.88]]) }, { d: L(w * 0.25, h * 0.9, w * 0.75, h * 0.9), fill: 'none' }] },
    { id: 'laptop', cat: 'network', label: 'Laptop', ...ICON, text: 'Laptop',
      parts: (w, h) => [{ d: R(w * 0.12, h * 0.15, w * 0.76, h * 0.52, 3) }, { d: R(w * 0.18, h * 0.21, w * 0.64, h * 0.4), fill: 'shade' },
        { d: P([[w * 0.12, h * 0.67], [w * 0.88, h * 0.67], [w, h * 0.82], [0, h * 0.82]]) }] },
    { id: 'mobile', cat: 'network', label: 'Mobile', ...ICON, text: 'Mobile',
      parts: (w, h) => [{ d: R(w * 0.27, 0, w * 0.46, h, 6) }, { d: R(w * 0.31, h * 0.1, w * 0.38, h * 0.72), fill: 'shade' }, { d: E(w / 2, h * 0.9, w * 0.04, h * 0.04), fill: 'stroke' }] },
    { id: 'db', cat: 'network', label: 'Database', ...ICON, text: 'Database',
      parts: (w, h) => { const ry = h * 0.13, x = w * 0.12, cw = w * 0.76; return [...cylinder(x, 0, cw, h, ry),
        { d: `M${n(x)},${n(h * 0.42)}A${n(cw / 2)},${n(ry)} 0 0 0 ${n(x + cw)},${n(h * 0.42)}M${n(x)},${n(h * 0.62)}A${n(cw / 2)},${n(ry)} 0 0 0 ${n(x + cw)},${n(h * 0.62)}`, fill: 'none' }]; } },
    { id: 'cloudIcon', cat: 'network', label: 'Cloud', ...ICON, w: 70, h: 46, text: 'Cloud',
      parts: (w, h) => [{ d: U(cloudD, w, h) }] },
    { id: 'internet', cat: 'network', label: 'Internet', ...ICON, text: 'Internet',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) },
        { d: E(w / 2, h / 2, w * 0.2, h / 2) + L(0, h / 2, w, h / 2) + `M${n(w * 0.08)},${n(h * 0.25)}H${n(w * 0.92)}M${n(w * 0.08)},${n(h * 0.75)}H${n(w * 0.92)}`, fill: 'none' }] },
    { id: 'firewall', cat: 'network', label: 'Firewall', ...ICON, text: 'Firewall', style: { fill: '#fde2e1' },
      parts: (w, h) => { const rows = 4, rh = (h * 0.84) / rows, y0 = h * 0.08; let d = '';
        for (let i = 1; i < rows; i++) d += L(0, y0 + rh * i, w, y0 + rh * i);
        for (let i = 0; i < rows; i++) { const off = i % 2 ? 0.25 : 0.5; d += L(w * off, y0 + rh * i, w * off, y0 + rh * (i + 1)); if (i % 2) d += L(w * 0.75, y0 + rh * i, w * 0.75, y0 + rh * (i + 1)); }
        return [{ d: R(0, y0, w, h * 0.84, 2) }, { d, fill: 'none' }]; } },
    { id: 'router', cat: 'network', label: 'Router', ...ICON, text: 'Router',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) },
        { d: L(w * 0.2, h / 2, w * 0.8, h / 2) + L(w / 2, h * 0.2, w / 2, h * 0.8) +
          P([[w * 0.7, h * 0.42], [w * 0.8, h / 2], [w * 0.7, h * 0.58]], false) + P([[w * 0.3, h * 0.42], [w * 0.2, h / 2], [w * 0.3, h * 0.58]], false) +
          P([[w * 0.42, h * 0.3], [w / 2, h * 0.2], [w * 0.58, h * 0.3]], false) + P([[w * 0.42, h * 0.7], [w / 2, h * 0.8], [w * 0.58, h * 0.7]], false), fill: 'none' }] },
    { id: 'switch', cat: 'network', label: 'Switch', ...ICON, text: 'Switch',
      parts: (w, h) => [{ d: R(0, h * 0.2, w, h * 0.6, 4) },
        { d: L(w * 0.2, h * 0.4, w * 0.8, h * 0.4) + P([[w * 0.7, h * 0.33], [w * 0.8, h * 0.4], [w * 0.7, h * 0.47]], false) +
          L(w * 0.2, h * 0.6, w * 0.8, h * 0.6) + P([[w * 0.3, h * 0.53], [w * 0.2, h * 0.6], [w * 0.3, h * 0.67]], false), fill: 'none' }] },
    { id: 'loadBalancer', cat: 'network', label: 'Load Balancer', ...ICON, text: 'Load balancer',
      parts: (w, h) => [{ d: E(w / 2, h / 2, w / 2, h / 2) },
        { d: L(w * 0.2, h / 2, w * 0.45, h / 2) + L(w * 0.45, h / 2, w * 0.75, h * 0.28) + L(w * 0.45, h / 2, w * 0.8, h / 2) + L(w * 0.45, h / 2, w * 0.75, h * 0.72), fill: 'none' },
        { d: E(w * 0.75, h * 0.28, w * 0.05, h * 0.05) + E(w * 0.8, h / 2, w * 0.05, h * 0.05) + E(w * 0.75, h * 0.72, w * 0.05, h * 0.05), fill: 'stroke' }] },
    { id: 'storage', cat: 'network', label: 'Storage', ...ICON, text: 'Storage',
      parts: (w, h) => [{ d: R(0, h * 0.15, w, h * 0.7, 5) }, { d: L(0, h * 0.6, w, h * 0.6), fill: 'none' }, { d: E(w * 0.82, h * 0.72, w * 0.05, h * 0.05), fill: 'stroke' }] },
    { id: 'gear', cat: 'network', label: 'Service / API', ...ICON, text: 'Service',
      parts: (w, h) => [{ d: star(w, h, 10, 0.78) }, { d: E(w / 2, h / 2, w * 0.18, h * 0.18), fill: 'none' }] },
    { id: 'lambda', cat: 'network', label: 'Function', ...ICON, text: 'Function', style: { fill: '#fff1db' },
      parts: (w, h) => [{ d: R(0, 0, w, h, 8) }, { d: U('M0.3,0.22L0.44,0.22L0.74,0.8M0.53,0.42L0.3,0.8', w, h), fill: 'none' }] },
    { id: 'queue', cat: 'network', label: 'Queue', ...ICON, w: 70, h: 40, aspect: false, text: 'Queue',
      parts: (w, h) => [{ d: R(0, 0, w, h, 4) }, { d: L(w * 0.25, 0, w * 0.25, h) + L(w * 0.5, 0, w * 0.5, h) + L(w * 0.75, 0, w * 0.75, h), fill: 'none' }] },
    { id: 'lock', cat: 'network', label: 'Security', ...ICON, text: 'Security',
      parts: (w, h) => [{ d: `M${n(w * 0.25)},${n(h * 0.45)}V${n(h * 0.3)}A${n(w * 0.25)},${n(h * 0.25)} 0 0 1 ${n(w * 0.75)},${n(h * 0.3)}V${n(h * 0.45)}`, fill: 'none' },
        { d: R(w * 0.12, h * 0.45, w * 0.76, h * 0.55, 4) }, { d: E(w / 2, h * 0.68, w * 0.06, h * 0.06), fill: 'stroke' }] },
    { id: 'shield', cat: 'network', label: 'Shield', ...ICON, text: 'Protection',
      parts: (w, h) => [{ d: U('M0.5,0L0.92,0.15L0.92,0.5C0.92,0.78 0.7,0.93 0.5,1C0.3,0.93 0.08,0.78 0.08,0.5L0.08,0.15Z', w, h) },
        { d: U('M0.32,0.5L0.45,0.64L0.7,0.38', w, h), fill: 'none' }] },
    { id: 'mail', cat: 'network', label: 'Email', ...ICON, text: 'Email',
      parts: (w, h) => [{ d: R(0, h * 0.18, w, h * 0.64, 3) }, { d: P([[0, h * 0.18], [w / 2, h * 0.55], [w, h * 0.18]], false), fill: 'none' }] },
    { id: 'file', cat: 'network', label: 'File', ...ICON, text: 'File',
      parts: (w, h) => { const f = w * 0.25; return [{ d: P([[w * 0.15, 0], [w * 0.85 - f, 0], [w * 0.85, f], [w * 0.85, h], [w * 0.15, h]]) }, { d: P([[w * 0.85 - f, 0], [w * 0.85 - f, f], [w * 0.85, f]]), fill: 'shade' },
        { d: L(w * 0.28, h * 0.45, w * 0.72, h * 0.45) + L(w * 0.28, h * 0.6, w * 0.72, h * 0.6) + L(w * 0.28, h * 0.75, w * 0.6, h * 0.75), fill: 'none' }]; } },
    { id: 'containerIcon', cat: 'network', label: 'Container', ...ICON, text: 'Container',
      parts: (w, h) => [{ d: U('M0.5,0.05L0.95,0.27L0.95,0.73L0.5,0.95L0.05,0.73L0.05,0.27Z', w, h) }, { d: U('M0.05,0.27L0.5,0.49L0.95,0.27M0.5,0.49L0.5,0.95', w, h), fill: 'none' }] },
    { id: 'printer', cat: 'network', label: 'Printer', ...ICON, text: 'Printer',
      parts: (w, h) => [{ d: R(w * 0.22, 0.04 * h, w * 0.56, h * 0.3) }, { d: R(0, h * 0.3, w, h * 0.42, 4) }, { d: R(w * 0.22, h * 0.56, w * 0.56, h * 0.4) },
        { d: L(w * 0.32, h * 0.72, w * 0.68, h * 0.72) + L(w * 0.32, h * 0.84, w * 0.68, h * 0.84), fill: 'none' }] },
  ];

  // Pictures come from Import → "Insert as picture"; they are not offered in the library.
  S.push({ id: 'image', cat: 'general', label: 'Picture', w: 200, h: 150, pos: 'below', aspect: true, hidden: true, text: '',
    style: { fill: 'none', stroke: 'none' }, parts: () => [] });

  FD.SHAPES = Object.create(null);
  for (const s of S) FD.SHAPES[s.id] = s;
})();
