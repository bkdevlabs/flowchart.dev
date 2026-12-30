# flowchart.dev

Diagrams as code, polished on a canvas. A fast, minimal drag-and-drop flowchart and diagram builder that runs entirely in the browser: write or paste Mermaid, drag shapes around, export PNG/SVG/JPG or embed code. No sign-up, no server, no build step, no third-party code.

**Live:** https://flowchart.dev

## The interface

- **Full-bleed canvas** with a dot grid. Only floating, frosted-glass pills sit on top of it. Dark mode is the default and follows your system; switch with the theme button or ⌘K → *Theme*.
- **⌘K command palette**, the pill at the top: fuzzy-search every command, shape and template (import, export, share, align, auto-layout, theme…). <kbd>/</kbd> opens the shape library.
- **Bottom dock** with the core shapes (Process, Decision, Start/End, Data, Database, Container, Text) and the connector style. Drag a shape onto the canvas or click it to add it in the middle of the view. **+** opens the searchable library of about 90 shapes.
- **Contextual toolbar.** Select something and a small pill appears above it: fill, line colour, dash, font size, bold, text colour, edit label, duplicate, delete. **⋯** opens the full inspector (opacity, shadow, alignment, X/Y/W/H, rotation, layer order). With nothing selected, no panel is shown.
- **Code ↔ Canvas** (<kbd>⌘J</kbd>): a split drawer with the diagram as **Mermaid** or **JSON**. Edit the code and the canvas updates live. Drag shapes and the code updates. Positions and colours of existing shapes are kept when you edit the code.
- **Empty state** with three starting points: *Paste Mermaid / JSON*, *Try API flow template*, *Start blank*.
- **Share links**: ⌘K → *Copy share link* compresses the diagram into the URL hash (`#d=…`). The diagram never touches a server. An empty canvas opens the link directly. If the canvas already has a diagram, the person gets a preview and chooses whether to replace it or add to it.
- **Templates:** Basic flowchart, API request flow, Swimlane, UML class (⌘K → *template*).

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
- **Auto-layout** (⌘K → *Auto-layout*) arranges the diagram top-down with a layered layout.
- **Smart alignment guides** and snap-to-grid while moving. Hold <kbd>Alt</kbd> to move freely.
- **Resize** with 8 handles (hold <kbd>Shift</kbd> to keep proportions).
- **Rotate** any shape or icon with the round handle at its top-right corner (snaps to 45°, hold <kbd>Shift</kbd> for 15° steps), with <kbd>Ctrl/⌘ R</kbd> / <kbd>Ctrl/⌘ Shift R</kbd>, or by typing an angle in the format panel. Connectors follow rotated shapes.
- **Inline text editing** — double-click, press <kbd>Enter</kbd>/<kbd>F2</kbd>, or just start typing on a selected shape.
- **Multi-select** with <kbd>Shift</kbd>-click or a selection box; align and distribute.
- **Contextual toolbar + inspector** with one-click colour presets, fill, line colour/width/dash, opacity, shadow, font size/colour/weight/alignment, position, size and rotation.
- Copy, cut, paste (works across tabs), duplicate, delete, bring to front/send to back, unlimited-feel undo/redo (100 steps).
- Pan with scroll / <kbd>Space</kbd>-drag / middle mouse, zoom with <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+scroll or pinch, fit to screen.
- Right-click context menu, ⌘K palette and keyboard shortcuts (press <kbd>?</kbd> in the app).
- **Touch friendly**: tap to add, drag shapes, one-finger pan, pinch zoom, double-tap to edit. The chrome shrinks to fit phones.

### Export & embed
- **PNG** (1×–4× resolution, page/white/transparent background), **JPG** and **SVG** downloads, with padding and *selection only* options.
- **Copy to clipboard** as an image (PNG) or SVG markup.
- **Embed & code** tab: ready-to-paste **HTML `<img>` tag**, **Markdown**, **CSS background** and **Base64 data URI** for PNG/JPG/SVG, plus **inline SVG** code.
- PNG and SVG downloads can include the editable diagram (*Include editable diagram*, on by default), so you can import them again in flowchart.dev. JPG can't carry data.

### Import
⌘K → **Import** (<kbd>Ctrl/⌘ I</kbd>), drop a file on the canvas, or just **paste** Mermaid, draw.io XML or graph JSON anywhere.

| Input | Result |
|---|---|
| flowchart.dev `.json` | Opens as an editable diagram (older versions are migrated) |
| PNG / SVG exported from flowchart.dev | Opens as an editable diagram (read from the embedded data) |
| Embed code (HTML `<img>`, Markdown, CSS, data URI) of a flowchart.dev PNG/SVG | Opens as an editable diagram |
| **Mermaid** `flowchart` / `graph` (`.mmd`, or pasted, with or without a ```` ```mermaid ```` fence) | Editable shapes and connectors: node shapes (brackets and `@{ shape: … }`), labels, dotted/thick/invisible links, arrowheads, edge ids, `&` chains and subgraphs (as containers), laid out automatically. The code itself is kept with the diagram, so comments, ids and `style` / `classDef` / `click` lines survive later edits (`click` is never run). |
| **draw.io / diagrams.net** (`.drawio`, `.xml`, compressed or plain) | Editable shapes and connectors with positions, colours, dashes, rotation and labels. First page only; pictures from other sites are skipped. |
| Generic graph JSON (`nodes` + `edges`/`links`, optional `direction: "LR"`) | Shapes picked from type/label, laid out automatically |
| Any other PNG, JPG, GIF, WebP or SVG | You're told it has no diagram data and can insert it as a picture instead |
| Other Mermaid diagram types, other JSON, other file types | Rejected with a message explaining why |

Every import shows a preview first. You then choose **Add to current diagram** or **Replace current diagram**, and either can be undone.

### Mermaid round trips
The code drawer (<kbd>Ctrl/⌘ J</kbd>) shows the diagram as Mermaid and keeps it in step with the canvas both ways, without rewriting your code:
- **Canvas → code** edits the Mermaid you wrote rather than regenerating it. Unchanged lines stay byte-for-byte: ids (`A[Login]` stays `A[Login]`), comments, `style`, `classDef`, `click` and `linkStyle` lines, front matter and formatting. Only what changed on the canvas is patched in, and `linkStyle` numbers follow links that moved.
- **Code → canvas** only removes what you deleted from the code, and the status line says so ("removed 1 shape · undo with Ctrl+Z"). Pictures and connectors with a loose end can't be written in Mermaid, so they are never removed by a code edit; the status line notes that they stay on the canvas only.
- The parser is checked against the real Mermaid on every flowchart example in Mermaid's documentation (see Tests).

### Saving
- Autosaves to **IndexedDB** as you work, so large diagrams with pictures don't hit the ~5 MB localStorage ceiling. A dot next to the title shows the save state, and you get a notice if storage is full. Diagrams saved by older versions in localStorage are moved over automatically.
- If IndexedDB fails, saves fall back to localStorage, and the newest copy wins on the next load. A synchronous copy is also written when the page is closed, so an edit followed by a quick reload is kept.
- **Several tabs** stay in step: an edit in one tab shows up in the others (as an undoable step), and a tab never overwrites newer work from another tab without keeping a backup.
- An autosave is never thrown away. If one can't be opened, the app starts blank and keeps it: ⌘K → **Download autosave backup**. Going over the size limits is refused rather than wiping the diagram.
- Documents carry a schema `version`. When the format changes, a migration step brings old files up to date, and files from a newer version open with a warning.
- ⌘K → **Save** downloads a `.json` file. **Open** / **Import** (or dropping a file on the canvas) loads it back.

## Converter pages

Three standalone pages explain a common conversion and do it in place: [draw.io to Mermaid](https://flowchart.dev/drawio-to-mermaid/), [Mermaid to PNG or SVG](https://flowchart.dev/mermaid-to-png/) and [JSON to flowchart](https://flowchart.dev/json-to-flowchart/). They run the editor's own importer and exporter through `js/convert.js`, open the result in the editor with a share link, and never write to the visitor's saved diagram.

## Security

flowchart.dev opens files and links from strangers, so every input is treated as hostile:

- **Strict Content-Security-Policy** (`default-src 'none'; script-src 'self'; …; object-src 'none'; base-uri 'none'; form-action 'none'`). There are no inline scripts, no CDNs, no analytics and no third-party code, so a supply-chain attack has nothing to hijack.
- **Nothing leaves the browser.** Files are read locally, share links live in the URL hash (which is never sent to a server), and pictures from other sites are never fetched.
- **Whitelist sanitizer** for every diagram, whether loaded, imported, pasted, shared or autosaved. It keeps only known fields, validates colours, numbers and enums, strips control characters from text and limits the number of shapes, connectors and characters. Scripts, event handlers, links and CSS injection are dropped. Labels are always escaped when rendered.
- **JSON hardening:** `__proto__`, `constructor` and `prototype` keys are dropped while parsing (prototype pollution), and nesting deeper than 64 levels is rejected before parsing, so the stack can't be exhausted.
- **Image limits:** pixel dimensions are read from the PNG/GIF/JPEG header *before* decoding. Images over 20 000 px on a side or 50 megapixels are refused (decompression bombs). Files over 10 MB and compressed draw.io data over 20 MB are refused too.
- Imports are checked by content (magic bytes), not just by extension. Foreign SVGs are never put into the page: they're rasterised through `<img>`/canvas, where scripts can't run. PNG metadata is CRC-checked.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Command palette | <kbd>Ctrl/⌘ K</kbd> |
| Code drawer (Mermaid / JSON) | <kbd>Ctrl/⌘ J</kbd> |
| Shape library | <kbd>/</kbd> |
| Apply code now (in the drawer) | <kbd>Ctrl/⌘ Enter</kbd> |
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

### Tests

Unit tests use Node's built-in test runner. You need Node 20 or newer, and there's nothing to install:

```bash
npm test
```

They load the app's own browser scripts into a `vm` sandbox and cover the sanitizer (prototype pollution, depth limit, unsafe styles and images, migrations), hostile input (every text parser must finish quickly; prototype keys are refused), the PNG embed/read round trip, the Mermaid parser and source-preserving writer (every example from Mermaid's docs must come back byte-for-byte), layout and connector routing, share links and the starter templates.

Browser tests drive the real app in Chromium with Playwright:

```bash
npm install                         # dev dependency: the real Mermaid, for the compatibility tests
npm i --no-save playwright && npx playwright install chromium
npm run test:browser
```

- **Mermaid compatibility**: all 112 flowchart examples from Mermaid's documentation (`tests/fixtures/mermaid-docs.json`) go through both flowchart.dev's parser and the real Mermaid, which must agree on nodes, labels, links and subgraphs. Code flowchart.dev writes, fresh or patched after a canvas edit, must be accepted by the real Mermaid and mean the same diagram.
- **Persistence**: an edit followed by an immediate reload, going over the shape limit, IndexedDB failing part-way, an autosave that can no longer be opened, and two tabs editing at once.
- **Share links**: crafted links (prototype keys), links pasted into an open tab, links over a non-empty canvas, and garbage links.
- **Guide pages**: each converter's example, downloads that can be re-opened, and the saved diagram left untouched.
- **Code drawer, keyboard, phones and auto-layout.**

GitHub Actions runs both on every push.

## Project structure

```
index.html          App shell (CSP, layout)
css/app.css         All styles (light + dark themes)
css/guide.css       Layout of the converter pages
js/theme.js         Dark / light / system theme
js/util.js          Helpers: ids, geometry, text measuring & wrapping, downloads, base64, toasts
js/png.js           PNG chunk reader/writer (embeds diagram data in exported PNGs)
js/icons.js         UI icon set
js/shapes.js        Shape library (categories + shape geometry)
js/render.js        SVG rendering of shapes and connectors, connector routing
js/sanitize.js      Whitelist sanitizer, safe JSON parsing, limits, schema migrations
js/model.js         Diagram model, undo/redo, IndexedDB autosave
js/layout.js        Layered auto-layout, port assignment, container fitting
js/mermaid.js       Mermaid flowchart lexer/parser and source-preserving writer
js/drawio.js        draw.io / diagrams.net importer
js/editor.js        Canvas interaction: select, move, resize, connect, guides, text, clipboard
js/palette.js       Shape library popover (search, categories, drag & drop)
js/format.js        Contextual toolbar and inspector
js/export.js        PNG / JPG / SVG export and embed code
js/import.js        Import: format detection, validation, pixel caps, import dialog
js/share.js         URL-hash share links (CompressionStream)
js/templates.js     Starter templates
js/code.js          Code ↔ Canvas drawer (Mermaid / JSON)
js/convert.js       Converter used by the guide pages
js/app.js           ⌘K palette, dock, commands, shortcuts, files, boot
*/index.html        Guide pages: drawio-to-mermaid, mermaid-to-png, json-to-flowchart
sitemap.xml         Add new guide pages here
tests/              node:test unit tests (npm test)
tests/browser/      Playwright browser tests (npm run test:browser)
tests/fixtures/     Flowchart examples from Mermaid's documentation (MIT)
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
