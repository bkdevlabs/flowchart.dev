'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const FD = load();
const node = (id, x, y, w = 120, h = 60, type = 'process') => Object.assign(FD.store.makeNode(type, x, y, { w, h }), { id });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('layered layout ranks nodes along the flow direction without overlaps', () => {
  for (const dir of ['TB', 'BT', 'LR', 'RL']) {
    const ns = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id, 0, 0));
    const [a, b, c, d, e] = ns;
    const edges = [{ s: a, t: b }, { s: a, t: c }, { s: b, t: d }, { s: c, t: d }, { s: d, t: e }, { s: e, t: a } /* cycle */];
    FD.layoutGraph(ns, edges, dir);
    const axis = dir === 'TB' || dir === 'BT' ? 'y' : 'x';
    const sign = dir === 'TB' || dir === 'LR' ? 1 : -1;
    assert.ok(sign * (b[axis] - a[axis]) > 0, `${dir}: b after a`);
    assert.ok(sign * (d[axis] - b[axis]) > 0, `${dir}: d after b`);
    assert.ok(sign * (e[axis] - d[axis]) > 0, `${dir}: e after d`);
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) assert.ok(!overlap(ns[i], ns[j]), `${dir}: ${ns[i].id}/${ns[j].id} overlap`);
  }
});

test('ports point along the flow for forward edges', () => {
  const a = node('a', 0, 0), b = node('b', 0, 200);
  const edge = FD.store.makeEdge({ node: 'a' }, { node: 'b' });
  FD.assignPorts([{ edge, s: a, t: b }], 'TB');
  assert.equal(edge.source.port, 's');
  assert.equal(edge.target.port, 'n');
});

const geom = (nodes, edge) => FD.edgeGeometry(edge, new Map(nodes.map((n) => [n.id, n])));
const isOrthogonal = (pts) => pts.every((p, i) => !i || Math.abs(p.x - pts[i - 1].x) < 0.01 || Math.abs(p.y - pts[i - 1].y) < 0.01);

test('orthogonal routes only use horizontal and vertical segments', () => {
  const a = node('a', 0, 0), b = node('b', 300, 220);
  for (const [sp, tp] of [[null, null], ['e', 'w'], ['s', 'n'], ['e', 'n'], ['n', 'n'], ['w', 'e']]) {
    const e = FD.store.makeEdge({ node: 'a', port: sp || undefined }, { node: 'b', port: tp || undefined });
    e.style.route = 'orthogonal';
    const g = geom([a, b], e);
    assert.ok(isOrthogonal(g.points), `${sp}->${tp}: ${JSON.stringify(g.points)}`);
  }
});

test('connectors start and end on the shape outline', () => {
  const a = node('a', 0, 0), b = node('b', 400, 0);
  const e = FD.store.makeEdge({ node: 'a' }, { node: 'b' });
  const g = geom([a, b], e);
  const first = g.points[0], last = g.points[g.points.length - 1];
  assert.deepEqual([first.x, first.y], [120, 30]); // centre of a's east side
  assert.deepEqual([last.x, last.y], [400, 30]); // centre of b's west side
  assert.equal(g.points.length, 2, 'facing shapes get a straight line');
});

test('straight connectors meet a diamond on its outline', () => {
  const a = node('a', 0, 0, 100, 100, 'decision'), b = node('b', 300, 300);
  const e = FD.store.makeEdge({ node: 'a' }, { node: 'b' });
  e.style.route = 'straight';
  const p = geom([a, b], e).points[0];
  // |dx|/a + |dy|/b = 1 for a point on a diamond centred at (50,50) with half-sizes 50.
  assert.ok(Math.abs(Math.abs(p.x - 50) / 50 + Math.abs(p.y - 50) / 50 - 1) < 1e-6);
});

test('rotation maps points to and from node space', () => {
  const n = node('r', 100, 100, 80, 40);
  n.rotation = 90;
  const w = FD.toWorldPt(n, { x: 80, y: 20 }); // middle of the east side
  assert.ok(Math.abs(w.x - 140) < 1e-9 && Math.abs(w.y - 160) < 1e-9);
  const back = FD.toLocal(n, w);
  assert.ok(Math.abs(back.x - 80) < 1e-9 && Math.abs(back.y - 20) < 1e-9);
  const bb = FD.nodeAABB(n);
  assert.deepEqual([Math.round(bb.w), Math.round(bb.h)], [40, 80]);
});

test('layoutNested keeps shapes inside their containers, and nested containers inside theirs', () => {
  const mk = (type, x, y, text, w, h) => FD.store.makeNode(type, x, y, { text, w, h });
  const outer = mk('container', 0, 0, 'Outer', 600, 500);
  const inner = mk('container', 300, 250, 'Inner', 250, 200);
  const a = mk('process', 40, 60, 'A'), b = mk('process', 40, 160, 'B');
  const c = mk('process', 340, 320, 'C');
  const out = mk('process', 900, 900, 'Out');
  const all = [outer, inner, a, b, c, out];
  const edges = [{ s: a, t: b }, { s: b, t: c }, { s: c, t: out }, { s: out, t: a }];
  FD.layoutNested(all, edges, 'TB');
  const within = (n, box) => { const r = FD.nodeBounds(n); return r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h; };
  for (const n of [a, b, inner]) assert.ok(within(n, outer), `${n.text} stays in Outer`);
  assert.ok(within(c, inner) && within(c, outer), 'C stays in Inner');
  const ob = FD.nodeBounds(out);
  const overlaps = !(ob.x >= outer.x + outer.w || ob.x + ob.w <= outer.x || ob.y >= outer.y + outer.h || ob.y + ob.h <= outer.y);
  assert.ok(!overlaps, 'Out stays outside');
  for (const n of all) assert.ok([n.x, n.y, n.w, n.h].every(Number.isFinite));
});
