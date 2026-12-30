# flowchart.dev

A fast, minimal, drag-and-drop flowchart and diagram builder that runs entirely in the browser — inspired by draw.io and Lucidchart. No sign-up, no server, no build step.

**Live:** https://flowchart.dev

## Features

### Shape library, organised by category
Search or browse ~90 shapes in collapsible groups:

| Category | Examples |
|---|---|
| **General** | Text, rectangle, rounded rectangle, ellipse, circle, diamond, triangle, hexagon, parallelogram, cylinder, cloud, note, callout, cube, star |
| **Flowchart** | Start/End, process, decision, data (I/O), predefined process, document, multi-document, manual input/operation, preparation, database, delay, display, on/off-page references, merge, extract, collate, sort, loop limit |
| **Block Arrows** | Left/right/up/down, double arrow, chevron, step, notched arrow |
| **Containers & Lanes** | Group, frame, vertical and horizontal swimlanes (contents move with the container) |
| **UML & Software** | Actor, class, entity (ER), component, package, use case, states, interface, browser window |
| **Network & Cloud** | User(s), server, desktop, laptop, mobile, database, cloud, internet, firewall, router, switch, load balancer, storage, service/API, function, queue, security, email, file, container, printer |

### Editing
- **Drag & drop** shapes from the library onto the canvas (or click/tap a shape to add it to the centre of the view).
- **Connect** by hovering a shape and dragging from a blue connection point. Drop onto a point to pin the line, or anywhere on a shape to let it pick the best side automatically.
- **Quick add** — click a blue arrow next to a shape to add a connected copy in that direction (like draw.io).
- **Connectors**: straight, elbow (orthogonal, optional rounded corners) or curved; 7 arrowhead styles at either end; labels; drag endpoints to reconnect; reverse direction.
- **Smart alignment guides** and snap-to-grid while moving. Hold <kbd>Alt</kbd> to move freely.
- **Resize** with 8 handles (hold <kbd>Shift</kbd> to keep proportions).
- **Rotate** any shape or icon with the round handle at its top-right corner (snaps to 45°, hold <kbd>Shift</kbd> for 15° steps), with <kbd>Ctrl/⌘ R</kbd> / <kbd>Ctrl/⌘ Shift R</kbd>, or by typing an angle in the format panel. Connectors follow rotated shapes.
- **Inline text editing** — double-click, press <kbd>Enter</kbd>/<kbd>F2</kbd>, or just start typing on a selected shape.
- **Multi-select** with <kbd>Shift</kbd>-click or a selection box; align and distribute.
- **Format panel** with one-click colour presets, fill, line colour/width/dash, opacity, shadow, font size/colour/weight/alignment, position and size.
- Copy, cut, paste (works across tabs), duplicate, delete, bring to front/send to back, unlimited-feel undo/redo (100 steps).
- Pan with scroll / <kbd>Space</kbd>-drag / middle mouse, zoom with <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+scroll or pinch, fit to screen.
- Right-click context menu, full menu bar and keyboard shortcuts (press <kbd>?</kbd> in the app).
- **Touch friendly**: tap to add, drag shapes, one-finger pan, pinch zoom, double-tap to edit. Panels become slide-over drawers on phones.

### Export & embed
- **PNG** (1×–4× resolution, page/white/transparent background), **JPG** and **SVG** downloads, with padding and *selection only* options.
- **Copy to clipboard** as an image (PNG) or SVG markup.
- **Embed & code** tab: ready-to-paste **HTML `<img>` tag**, **Markdown**, **CSS background** and **Base64 data URI** for PNG/JPG/SVG, plus **inline SVG** code.
- PNG and SVG downloads can include the editable diagram (*Include editable diagram*, on by default), so you can import them again in flowchart.dev. JPG can't carry data.

### Import
**File → Import** (<kbd>Ctrl/⌘ I</kbd>), or drop a file onto the canvas. You can also paste code into the import dialog.

| Input | Result |
|---|---|
| flowchart.dev `.json` | Opens as an editable diagram |
| PNG / SVG exported from flowchart.dev | Opens as an editable diagram (read from the embedded data) |
| Embed code (HTML `<img>`, Markdown, CSS, data URI) of a flowchart.dev PNG/SVG | Opens as an editable diagram |
| Generic graph JSON (`nodes` + `edges`/`links`, e.g. `{ "nodes": [{ "id": "a", "label": "Start", "type": "start" }], "edges": [{ "from": "a", "to": "b" }] }`) | Shapes are picked from the type/label and the graph is laid out automatically |
| Any other PNG, JPG, GIF, WebP or SVG | You're told it has no diagram data and can insert it as a picture instead |
| draw.io, Mermaid, other JSON, other file types | Rejected with a message explaining why |

Every import shows a preview first; you choose **Add to current diagram** or **Replace current diagram** (undoable).

**Security** — files are read locally and never uploaded. Imports are checked by content (magic bytes), not only by extension, and a mismatch is rejected; files over 10 MB are refused. All diagram data goes through a strict whitelist sanitizer (known fields only, colours/numbers/enums validated, text stripped of control characters, size limits on shapes, connectors and text), so scripts, event handlers, links and CSS injection are dropped. Foreign SVGs are never inserted into the page — they're rasterised through an `<img>`/canvas, where scripts can't run — and pictures are re-encoded before they're stored. PNG metadata is CRC-checked.

### Saving
- Auto-saves to your browser (localStorage) as you work.
- **File → Save** downloads a `.json` file; **File → Open** / **Import** (or dropping a file on the canvas) loads it back.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Undo / redo | <kbd>Ctrl/⌘ Z</kbd> / <kbd>Ctrl Y</kbd>, <kbd>⇧⌘ Z</kbd> |
| Copy / cut / paste / duplicate | <kbd>Ctrl/⌘ C</kbd> / <kbd>X</kbd> / <kbd>V</kbd> / <kbd>D</kbd> |
| Delete | <kbd>Delete</kbd> / <kbd>Backspace</kbd> |
| Select all | <kbd>Ctrl/⌘ A</kbd> |
| Edit text | <kbd>Enter</kbd>, <kbd>F2</kbd>, double-click, or type |
| New line while editing | <kbd>Shift Enter</kbd> |
| Nudge | Arrow keys (<kbd>Shift</kbd> = 10px) |
| Zoom in / out / 100% | <kbd>Ctrl/⌘ +</kbd> / <kbd>-</kbd> / <kbd>0</kbd> |
| Fit to screen | <kbd>Shift 1</kbd> |
| Bring to front / send to back | <kbd>Ctrl/⌘ ]</kbd> / <kbd>[</kbd> |
| Save / open / import / export | <kbd>Ctrl/⌘ S</kbd> / <kbd>O</kbd> / <kbd>I</kbd> / <kbd>E</kbd> |
| Rotate 90° clockwise / counter-clockwise | <kbd>Ctrl/⌘ R</kbd> / <kbd>Ctrl/⌘ Shift R</kbd> |
| Pan | Scroll, <kbd>Space</kbd>+drag, middle mouse |

## Running locally

It is a static site — open `index.html` directly, or serve the folder:

```bash
git clone https://github.com/bkdevlabs/flowchart.dev.git
cd flowchart.dev
python3 -m http.server 8000   # then visit http://localhost:8000
```

## Project structure

```
index.html          App shell
css/app.css         All styles
js/util.js          Helpers: ids, geometry, text measuring & wrapping, downloads, base64
js/png.js           PNG chunk reader/writer (embeds diagram data in exported PNGs)
js/icons.js         UI icon set
js/shapes.js        Shape library (categories + shape geometry)
js/render.js        SVG rendering of shapes and connectors, connector routing
js/sanitize.js      Whitelist sanitizer + limits for every loaded/imported diagram
js/model.js         Diagram model, undo/redo, autosave, JSON load/save
js/editor.js        Canvas interaction: select, move, resize, connect, guides, text, clipboard
js/palette.js       Shape library sidebar (search, categories, drag & drop)
js/format.js        Format panel
js/export.js        PNG / JPG / SVG export and embed code
js/import.js        File → Import: format detection, validation, graph JSON layout, import dialog
js/app.js           Menus, toolbar, keyboard shortcuts, files, boot
```

Everything is rendered as SVG with plain presentation attributes, so the canvas, previews and every export share exactly the same drawing code.

### Adding a shape
Add an entry to the list in `js/shapes.js`:

```js
{ id: 'myShape', cat: 'general', label: 'My Shape', w: 120, h: 60,
  parts: (w, h) => [{ d: `M0,0H${w}V${h}H0Z` }],         // SVG path(s) in local coordinates
  textBox: (w, h) => ({ x: 6, y: 4, w: w - 12, h: h - 8 }) } // optional label area
```

Part `fill` can be omitted (shape fill), `'none'`, `'shade'` (light tint of the line colour) or `'stroke'` (solid line colour). Use `pos: 'below'` for icon-style shapes whose label sits underneath.

## Browser support
Current Chrome, Edge, Firefox and Safari (desktop and mobile).

## License
See [LICENSE](LICENSE). © BKDevLabs.
