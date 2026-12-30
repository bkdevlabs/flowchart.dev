/* flowchart.dev — starter templates. Each build() returns a sanitized document. */
(function () {
  'use strict';
  const FD = window.FD;
  const store = FD.store;

  const C = {
    green: { fill: '#dcfce7', stroke: '#16a34a', fontColor: '#14532d' },
    yellow: { fill: '#fef9c3', stroke: '#ca8a04', fontColor: '#713f12' },
    red: { fill: '#fee2e2', stroke: '#dc2626', fontColor: '#7f1d1d' },
    indigo: { fill: '#e0e7ff', stroke: '#4f46e5', fontColor: '#312e81' },
    sky: { fill: '#e0f2fe', stroke: '#0284c7', fontColor: '#0c4a6e' },
  };
  const mk = (type, x, y, text, style, extra = {}) => store.makeNode(type, x, y, Object.assign({ text, style }, extra));
  const link = (a, b, label, sp, tp, style) => store.makeEdge({ node: a.id, port: sp || null }, { node: b.id, port: tp || null }, { label, style });
  const finish = (title, nodes, edges) => FD.sanitizeDoc({ version: FD.SCHEMA_VERSION, title, nodes, edges }).doc;

  const API_FLOW = `flowchart TD
  client([Client]) -->|HTTPS request| gw[API Gateway]
  gw --> auth{Valid token?}
  auth -->|no| e401[/401 Unauthorized/]
  auth -->|yes| rate{Under rate limit?}
  rate -->|no| e429[/429 Too Many Requests/]
  rate -->|yes| svc[[Orders service]]
  svc --> cache[(Redis cache)]
  svc --> db[(PostgreSQL)]
  svc --> ok([200 OK + JSON])
`;

  FD.templates = [
    {
      id: 'basic', name: 'Basic flowchart', hint: 'Start, decision, end',
      build() {
        const start = mk('terminator', 200, 40, 'Start', C.green);
        const input = mk('data', 200, 140, 'Read request');
        const check = mk('decision', 200, 240, 'Is it valid?', C.yellow);
        const proc = mk('process', 200, 380, 'Process request');
        const err = mk('process', 400, 255, 'Show error', C.red);
        const end = mk('terminator', 200, 490, 'End', C.green);
        return finish('Basic flowchart', [start, input, check, proc, err, end], [
          link(start, input), link(input, check), link(check, proc, 'Yes', 's', 'n'), link(check, err, 'No', 'e', 'w'),
          link(err, input, '', 'n', 'e'), link(proc, end),
        ]);
      },
    },
    {
      id: 'api', name: 'API request flow', hint: 'Built from Mermaid',
      mermaid: API_FLOW,
      build() {
        const { doc } = FD.mermaid.toDoc(FD.mermaid.parse(API_FLOW), { title: 'API request flow' });
        for (const n of doc.nodes) {
          const style = n.type === 'terminator' ? (/^200/.test(n.text) ? C.green : C.sky) : n.type === 'decision' ? C.yellow
            : n.type === 'data' ? C.red : n.type === 'predefined' ? C.indigo : null;
          if (style) Object.assign(n.style, style);
        }
        doc.mermaid = API_FLOW.trim() + '\n';
        return doc;
      },
    },
    {
      id: 'swimlane', name: 'Swimlane process', hint: 'Order fulfilment across teams',
      build() {
        const W = 760, H = 140;
        const lanes = ['Customer', 'Sales', 'Warehouse'].map((t, i) => mk('laneH', 0, i * H, t, { fill: '#ffffff' }, { w: W, h: H }));
        const y = (lane, h = 60) => lane * H + (H - h) / 2;
        const order = mk('terminator', 60, y(0, 50), 'Place order', C.green, { w: 130, h: 50 });
        const review = mk('process', 230, y(1), 'Review order', C.indigo);
        const stock = mk('decision', 400, y(1, 90), 'In stock?', C.yellow, { w: 120, h: 90 });
        const pick = mk('process', 400, y(2), 'Pick & pack');
        const ship = mk('process', 580, y(2), 'Ship parcel');
        const notify = mk('process', 580, y(0), 'Notify delay', C.red);
        const got = mk('terminator', 230, y(0, 50), 'Receive parcel', C.green, { w: 130, h: 50 });
        return finish('Swimlane process', [...lanes, order, review, stock, pick, ship, notify, got], [
          link(order, review, '', 's', 'n'), link(review, stock, '', 'e', 'w'), link(stock, pick, 'yes', 's', 'n'),
          link(stock, notify, 'no', 'e', 's'), link(pick, ship, '', 'e', 'w'), link(ship, got, '', 'n', 'e'),
        ]);
      },
    },
    {
      id: 'uml', name: 'UML class diagram', hint: 'Classes and relations',
      build() {
        const cls = (x, y, name, attrs, ops) => {
          const h = 34 + 18 * (attrs.length + ops.length) + 22;
          const c = mk('class', x, y, name, C.indigo, { w: 200, h });
          const t = Math.min(28, h / 3), m = t + (h - t) * 0.45;
          const a = mk('text', x + 8, y + t + 2, attrs.join('\n'), { align: 'left', valign: 'top', fontSize: 12, fontColor: '#1e293b' }, { w: 184, h: m - t - 4 });
          const o = mk('text', x + 8, y + m + 2, ops.join('\n'), { align: 'left', valign: 'top', fontSize: 12, fontColor: '#1e293b' }, { w: 184, h: h - m - 4 });
          return [c, a, o];
        };
        const [user, ua, uo] = cls(40, 40, 'User', ['+ id: UUID', '+ email: string', '- passwordHash: string'], ['+ login(): Session', '+ logout(): void']);
        const [ord, oa, oo] = cls(340, 40, 'Order', ['+ id: UUID', '+ total: Money', '+ status: Status'], ['+ submit(): void', '+ cancel(): void']);
        const [item, ia, io] = cls(340, 280, 'LineItem', ['+ sku: string', '+ qty: int', '+ price: Money'], ['+ subtotal(): Money']);
        const [pay, pa, po] = cls(640, 280, 'Payment', ['+ id: UUID', '+ amount: Money'], ['+ capture(): bool']);
        const nodes = [user, ua, uo, ord, oa, oo, item, ia, io, pay, pa, po];
        return finish('UML class diagram', nodes, [
          link(user, ord, 'places  1..*', 'e', 'w', { endArrow: 'open', route: 'straight' }),
          link(ord, item, 'contains', 's', 'n', { startArrow: 'diamond', endArrow: 'none', route: 'straight' }),
          link(pay, ord, 'pays for', 'n', 'e', { endArrow: 'open', dash: 'dashed' }),
        ]);
      },
    },
  ];

  FD.templates.get = (id) => FD.templates.find((t) => t.id === id);
})();
