/* flowchart.dev — share a diagram as a single link, with no server.
 * The sanitized diagram JSON is deflated (CompressionStream) and base64url-encoded into
 * the URL hash: #d=…  The hash never reaches a server. Opening a link runs the data
 * through the same strict import path as a file.
 */
(function () {
  'use strict';
  const FD = window.FD;
  const ImportError = FD.ImportError;
  const MAX_LINK_DATA = 2 * 1024 * 1024; // encoded characters
  const MAX_INFLATED = 10 * 1024 * 1024;

  const b64url = (bytes) => FD.bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (s) => {
    if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new ImportError('This share link is damaged.', 'Copy the whole link and try again.');
    const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
    return FD.base64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  };

  async function pipe(bytes, stream, limit) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (limit && total > limit) { reader.cancel(); throw new ImportError('The shared diagram is too large.'); }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  const supported = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

  async function encode(doc) {
    if (!supported()) throw new Error('This browser can\'t create share links.');
    const json = JSON.stringify({ version: FD.SCHEMA_VERSION, title: doc.title, settings: doc.settings, nodes: doc.nodes, edges: doc.edges });
    return b64url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
  }

  async function decode(data) {
    if (!supported()) throw new ImportError('This browser can\'t open share links.', 'Try a current version of Chrome, Edge, Firefox or Safari.');
    if (data.length > MAX_LINK_DATA) throw new ImportError('This share link is too long.');
    let bytes;
    try { bytes = await pipe(fromB64url(data), new DecompressionStream('deflate-raw'), MAX_INFLATED); } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError('This share link is damaged.', 'Copy the whole link and try again.');
    }
    const raw = FD.parseJSON(new TextDecoder().decode(bytes));
    const { doc, warnings } = FD.sanitizeDoc(raw);
    try { FD.checkRenderable(doc); } catch (e) { throw new ImportError('This share link contains a diagram that can\'t be drawn.'); }
    return { kind: 'diagram', doc, warnings, source: 'share link' };
  }

  const baseURL = () => location.href.split('#')[0];

  FD.share = {
    supported,
    encode,
    decode,
    async link(doc) { return `${baseURL()}#d=${await encode(doc)}`; },
    /** The encoded diagram in the current URL, or null. */
    fromLocation() { const m = /^#d=([A-Za-z0-9_-]+)$/.exec(location.hash); return m ? m[1] : null; },
    clearLocation() { try { history.replaceState(null, '', baseURL()); } catch (e) { location.hash = ''; } },
  };
})();
