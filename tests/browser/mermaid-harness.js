'use strict';
/**
 * Loads the real Mermaid (dev dependency) and flowchart.dev's own scripts into one blank page,
 * so both parsers can be compared on the same text.
 */
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..', '..');
const APP_SCRIPTS = ['util', 'png', 'icons', 'shapes', 'render', 'sanitize', 'model', 'layout', 'mermaid'];
const MERMAID = path.join(ROOT, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
const hasMermaid = fs.existsSync(MERMAID);

async function page(browser) {
  const p = await browser.newPage();
  await p.setContent('<!doctype html><html><body></body></html>');
  await p.addScriptTag({ path: MERMAID });
  for (const f of APP_SCRIPTS) await p.addScriptTag({ path: path.join(ROOT, 'js', f + '.js') });
  await p.evaluate(() => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    // Mermaid keeps entities as internal placeholders and markdown markers for its renderer;
    // flowchart.dev decodes them to plain text. Compare the text a reader would see.
    const decode = (s) => String(s || '').replace(/ﬂ°°(\d+)¶ß/g, (m, d) => String.fromCodePoint(+d))
      .replace(/ﬂ°(\w+)¶ß/g, (m, nm) => ({ quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' })[nm] || m);
    const strip = (s) => decode(s).replace(/\*\*|\*/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\bfa[kbrs]?:fa-[\w-]+\s*/g, '').replace(/\s+/g, ' ').trim();
    const TYPE = { arrow_point: ['none', 'arrow'], arrow_open: ['none', 'none'], arrow_cross: ['none', 'cross'], arrow_circle: ['none', 'circle'],
      double_arrow_point: ['arrow', 'arrow'], double_arrow_cross: ['cross', 'cross'], double_arrow_circle: ['circle', 'circle'] };
    /** Real Mermaid → normalised graph (or { error }). */
    window.realGraph = async (text) => {
      let d;
      try { d = await mermaid.mermaidAPI.getDiagramFromText(text); } catch (e) { return { error: String(e.message || e).split('\n')[0] }; }
      const db = d.db;
      const v = db.getVertices();
      const verts = [...(v instanceof Map ? v.values() : Object.values(v))];
      const subIds = new Set(db.getSubGraphs().map((x) => x.id));
      return {
        // a subgraph id used in a link also shows up as a vertex in Mermaid; flowchart.dev links the group itself
        nodes: verts.filter((x) => !(subIds.has(x.id) && x.text === x.id)).map((x) => ({ id: x.id, label: strip(x.text) })).sort((a, b) => a.id.localeCompare(b.id)),
        edges: db.getEdges().map((e) => ({ from: e.start, to: e.end, label: strip(e.text), stroke: e.stroke, arrows: TYPE[e.type] || [e.type, e.type], id: /^L_/.test(e.id) ? null : e.id || null })),
        groups: db.getSubGraphs().map((s) => ({ id: s.id, title: strip(s.title), members: [...s.nodes].sort() })).sort((a, b) => a.id.localeCompare(b.id)),
      };
    };
    /** flowchart.dev's parser → the same shape. */
    window.ourGraph = (text) => {
      let g;
      try { g = FD.mermaid.parse(text); } catch (e) { return { error: e.message }; }
      const stroke = (e) => e.stroke;
      return {
        nodes: g.nodes.map((x) => ({ id: x.id, label: strip(x.label !== null ? x.label : x.id) })).sort((a, b) => a.id.localeCompare(b.id)),
        edges: g.edges.map((e) => ({ from: e.from, to: e.to, label: strip(e.label), stroke: stroke(e), arrows: [e.startArrow, e.endArrow], id: e.mid || null })),
        groups: g.groups.map((s) => ({ id: s.id, title: strip(s.title), members: [...s.members].sort() })).sort((a, b) => a.id.localeCompare(b.id)),
        errors: g.errors,
      };
    };
  });
  return p;
}

module.exports = { page, hasMermaid };
