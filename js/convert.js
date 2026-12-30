/* flowchart.dev — the converter on the guide pages (drawio-to-mermaid, mermaid-to-png, json-to-flowchart).
 * Uses the editor's own importer and exporter, so a file gives the same result in both places.
 * It never saves: the visitor's autosaved diagram in the editor is left alone. */
(function () {
  'use strict';
  const FD = window.FD;
  const $ = (id) => document.getElementById(id);
  const input = $('cvInput'), file = $('cvFile'), zone = $('converter');
  const preview = $('cvPreview'), output = $('cvOutput'), status = $('cvStatus');
  const actions = [...$('cvActions').querySelectorAll('[data-cv]')];
  let doc = null, run = 0;

  FD.store.newDoc({ persist: false });

  const say = (text, kind = '') => { status.textContent = text; status.className = 'cv-status ' + kind; };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function clear() {
    doc = null;
    preview.replaceChildren();
    if (output) output.value = '';
    actions.forEach((b) => { b.disabled = true; });
  }

  function show(res) {
    if (res.kind !== 'diagram') throw new FD.ImportError(res.message);
    FD.checkRenderable(res.doc);
    doc = res.doc;
    FD.store.doc = doc;
    // text is escaped and colours are validated by the renderer and sanitizer, as in the editor
    preview.innerHTML = FD.exporter.svg({ background: 'white', padding: 20, includeData: false }, 'svg').svg;
    const notes = res.warnings.slice();
    if (output) {
      const m = FD.mermaid.sync('', doc);
      output.value = m.code;
      if (m.notShown.pictures) notes.push(`${plural(m.notShown.pictures, 'picture')} left out: Mermaid can't hold pictures.`);
      if (m.notShown.edges) notes.push(`${plural(m.notShown.edges, 'connector')} left out: Mermaid needs a shape at both ends.`);
    }
    actions.forEach((b) => { b.disabled = false; });
    say([`${plural(doc.nodes.length, 'shape')}, ${plural(doc.edges.length, 'connector')}.`].concat(notes).join(' '), 'ok');
  }

  /** Convert text or a file. Only the newest run may show its result. */
  async function convert(read) {
    const mine = ++run;
    try {
      const res = await read();
      if (mine === run) show(res);
    } catch (err) {
      if (mine !== run) return;
      clear();
      say(err instanceof FD.ImportError ? [err.message, err.hint].filter(Boolean).join(' ') : 'That couldn\'t be read. It may be damaged or cut off.', 'err');
    }
  }
  const fromInput = () => {
    if (!input.value.trim()) { run++; clear(); say(''); return; }
    convert(async () => FD.importer.parseText(input.value, ''));
  };
  const fromFile = (f) => convert(async () => {
    input.value = f.size < 200000 && !/\.(png|jpe?g|gif|webp)$/i.test(f.name) ? await f.text() : '';
    return FD.importer.parseFile(f);
  });

  input.addEventListener('input', FD.debounce(fromInput, 250));
  $('cvChoose').addEventListener('click', () => file.click());
  file.addEventListener('change', () => { if (file.files[0]) fromFile(file.files[0]); file.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('over'); });
  zone.addEventListener('drop', (e) => {
    zone.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (f) { e.preventDefault(); fromFile(f); }
  });

  const commands = {
    async copy() {
      try { await navigator.clipboard.writeText(output.value); } catch (e) { output.select(); document.execCommand('copy'); }
      FD.toast('Mermaid copied');
    },
    png: () => FD.exporter.download('png', { scale: 2, background: 'white', padding: 20 }),
    svg: () => FD.exporter.download('svg', { background: 'white', padding: 20 }),
    async edit() { location.href = `../#d=${await FD.share.encode(doc)}`; },
  };
  $('cvActions').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cv]');
    if (!b || !doc) return;
    FD.store.doc = doc;
    try { await commands[b.dataset.cv](); } catch (err) { say('That didn\'t work in this browser. Try a current version of Chrome, Edge, Firefox or Safari.', 'err'); }
  });

  fromInput(); // the example in the page
})();
