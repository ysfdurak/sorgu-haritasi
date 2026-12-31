// Sorgu Haritası: bir ifadenin düğüm ve kenarlarını katmanlı (soldan sağa) yerleştirir ve SVG çizer.
// Katman: bir düğümün kaynaklardan uzaklığı (en uzun yol). Katman içindeki sıra, kenar kesişmelerini
// azaltmak için komşuların ortalama konumuna göre birkaç geçişte düzenlenir (barycenter).
export const MAP_MAX = 70;
const W = 196, H = 52, GX = 150, GY = 20, PAD = 16;

export function layoutStmt(data, stmt) {
  const ids = data.statements[stmt].nodes;
  const nodes = ids.map(id => data.nodes.get(id)).filter(Boolean);
  const set = new Set(ids);
  const edges = data.edges.filter(e => e.stmt === stmt && set.has(e.from) && set.has(e.to));
  const preds = new Map(ids.map(id => [id, []])), succs = new Map(ids.map(id => [id, []]));
  for (const e of edges) if (e.from !== e.to) { preds.get(e.to).push(e.from); succs.get(e.from).push(e.to); }
  const layer = new Map();
  const depth = (id, seen = new Set()) => {
    if (layer.has(id)) return layer.get(id);
    if (seen.has(id)) return 0; seen.add(id);
    const p = preds.get(id); const v = p.length ? Math.max(...p.map(x => depth(x, seen))) + 1 : 0;
    layer.set(id, v); return v;
  };
  ids.forEach(id => depth(id));
  // kaynak tablolar hep ilk katmanda, sonuç hep son katmanda
  let maxL = Math.max(0, ...layer.values());
  for (const n of nodes) if (n.kind === 'result' || n.kind === 'target' || n.kind === 'view') { layer.set(n.id, maxL); }
  // ara düğümleri tüketicilerine yaklaştır (uzun kenarları kısalt)
  for (let pass = 0; pass < 3; pass++) for (const n of nodes) {
    if (n.kind === 'result' || n.kind === 'target' || n.kind === 'view') continue;
    const s = succs.get(n.id); if (!s.length) continue;
    const want = Math.min(...s.map(x => layer.get(x))) - 1;
    if (n.kind === 'table' && preds.get(n.id).length === 0) { if (want > layer.get(n.id) && s.length === 1 && want <= 1) layer.set(n.id, want); continue; }
    if (want > layer.get(n.id)) layer.set(n.id, want);
  }
  maxL = Math.max(0, ...layer.values());
  const cols = Array.from({ length: maxL + 1 }, () => []);
  for (const n of [...nodes].sort((a, b) => (a.line - b.line) || (a.s - b.s))) cols[layer.get(n.id)].push(n.id);
  const pos = new Map();
  const reindex = () => cols.forEach(c => c.forEach((id, i) => pos.set(id, i)));
  reindex();
  for (let it = 0; it < 4; it++) {
    for (let l = 1; l <= maxL; l++) bary(cols[l], id => preds.get(id), pos); reindex();
    for (let l = maxL - 1; l >= 0; l--) bary(cols[l], id => succs.get(id), pos); reindex();
  }
  const maxRows = Math.max(1, ...cols.map(c => c.length));
  const height = PAD * 2 + maxRows * H + (maxRows - 1) * GY;
  const width = PAD * 2 + (maxL + 1) * W + maxL * GX;
  const box = new Map();
  cols.forEach((c, l) => {
    const colH = c.length * H + (c.length - 1) * GY;
    const y0 = PAD + (height - PAD * 2 - colH) / 2;
    c.forEach((id, i) => box.set(id, { x: PAD + l * (W + GX), y: y0 + i * (H + GY), w: W, h: H, layer: l }));
  });
  return { nodes, edges, box, width, height, layers: cols };
}
function bary(col, nb, pos) {
  const score = new Map(col.map((id, i) => { const p = nb(id).map(x => pos.get(x)).filter(v => v != null); return [id, p.length ? p.reduce((a, b) => a + b, 0) / p.length : i]; }));
  col.sort((a, b) => score.get(a) - score.get(b));
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Kenar etiketi: FROM gösterilmez; join türü ve alt sorgu rolü kısaltılır
export function edgeChip(e) {
  const l = (e.labels || []).map(x => x.replace(/^\d\. dal · /, '').replace(/^(EXCEPT|MINUS|INTERSECT) · (FROM)$/, '$1')).filter(x => x !== 'FROM' && x !== 'UPDATE' && x !== 'DELETE');
  if (!l.length) return '';
  const v = l[0].replace(' JOIN', '').replace('WHERE · ', '').replace('SELECT · ', '').replace('JOIN · ', '');
  return clip(l.length > 1 ? v + ' +' : v, 16);
}

// opts: { label(node) → {name, sub}, badge(node) → {high, mid}, selected, standalone, t }
export function mapSvg(L, opts) {
  const { selected = null, standalone = false } = opts;
  const sel = new Set();
  if (selected) { sel.add(selected); for (const e of L.edges) { if (e.from === selected) sel.add(e.to); if (e.to === selected) sel.add(e.from); } }
  let s = '';
  // kenarlar: bir kutuya giren (ve çıkan) kenarlar kutunun yüksekliğine yayılır; etiket eğrinin ortasında
  const port = (id, list, key) => {
    const b = L.box.get(id); const arr = list.slice().sort((p, q) => (L.box.get(p[key]).y - L.box.get(q[key]).y));
    const m = new Map(); arr.forEach((e, i) => m.set(e, b.y + b.h * (arr.length === 1 ? .5 : .22 + .56 * i / (arr.length - 1))));
    return m;
  };
  const inY = new Map(), outY = new Map();
  const girenler = new Map(), cikanlar = new Map(); // kutu başına bütün bağları taramak dev haritada saniyeler sürüyordu
  for (const e of L.edges) if (e.from !== e.to && L.box.get(e.from) && L.box.get(e.to)) { if (!girenler.has(e.to)) girenler.set(e.to, []); girenler.get(e.to).push(e); if (!cikanlar.has(e.from)) cikanlar.set(e.from, []); cikanlar.get(e.from).push(e); }
  for (const n of L.nodes) {
    const ins = girenler.get(n.id) || []; for (const [e, y] of port(n.id, ins, 'from')) inY.set(e, y);
    const outs = cikanlar.get(n.id) || []; for (const [e, y] of port(n.id, outs, 'to')) outY.set(e, y);
  }
  const chips = [];
  for (const e of L.edges) {
    const a = L.box.get(e.from), b = L.box.get(e.to); if (!a || !b) continue;
    // Özyinelemeli CTE'nin kendine bağı: kutunun sağında küçük bir halka
    const self = e.from === e.to;
    const x1 = a.x + a.w, y1 = self ? a.y + 10 : outY.get(e), x2 = self ? x1 : b.x, y2 = self ? a.y + a.h - 8 : inY.get(e);
    const back = !self && x2 <= x1;
    const dx = Math.max(40, (x2 - x1) / 2);
    const d = self ? `M${x1},${y1} C${x1 + 44},${y1 - 12} ${x1 + 44},${y2 + 12} ${x2},${y2}` : back ? `M${x1},${y1} C${x1 + 60},${y1 - 80} ${x2 - 60},${y2 - 80} ${x2},${y2}` : `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    const on = selected && (e.from === selected || e.to === selected);
    const lab = e.labels.join(' ');
    const kind = /(LEFT|RIGHT|FULL) JOIN|OUTER APPLY/.test(lab) ? 'outer' : /· (NOT IN|IN|EXISTS|alt sorgu)$/.test(lab) ? 'sub' : 'inner';
    s += `<path class="edge ${kind}${on ? ' on' : ''}${selected && !on ? ' dim' : ''}" d="${d}" marker-end="url(#arr)"/>`;
    const chip = edgeChip(e);
    if (chip) {
      const cw = chip.length * 6.6 + 12;
      // eğrinin son çeyreği: hedefe yakın ama kutuların arasında
      const t = .62, mt = 1 - t;
      const cx0 = back ? (x1 + x2) / 2 : mt ** 3 * x1 + 3 * mt * mt * t * (x1 + dx) + 3 * mt * t * t * (x2 - dx) + t ** 3 * x2;
      const cy0 = back ? Math.min(y1, y2) - 60 : mt ** 3 * y1 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y2;
      let cx = self ? x1 + 14 : cx0 - cw / 2, cy = self ? a.y - 10 : cy0 - 9;
      for (const c of chips) if (Math.abs(c.x - cx) < cw && Math.abs(c.y - cy) < 18) cy = c.y + 19;
      chips.push({ x: cx, y: cy });
      s += `<g class="chip${selected && !on ? ' dim' : ''}"><rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cw.toFixed(1)}" height="18" rx="9"/><text x="${(cx + cw / 2).toFixed(1)}" y="${(cy + 12.5).toFixed(1)}" text-anchor="middle">${esc(chip)}</text></g>`;
    }
  }
  // düğümler
  for (const n of L.nodes) {
    const b = L.box.get(n.id); if (!b) continue;
    const lab = opts.label(n);
    const bad = opts.badge ? opts.badge(n) : null;
    const isSel = n.id === selected;
    const dim = selected && !sel.has(n.id);
    // Rozet sayısı görünen metne girer; ekran okuyucu adı da onu içermeli (axe label-content-name-mismatch, Aralık 2026)
    // Ekran okuyucu adı görünen metni aynen içermeli (axe label-content-name-mismatch, Aralık 2026): kısaltılmış ad ve alt
    // satır görünen biçimiyle, ardından gerekiyorsa tam ad ve rozet. İki satır tek <text> içinde, arada saydam ", " ile.
    const gAd = clip(lab.name, 24), gAlt = clip(lab.sub, 30);
    const rozet = bad && (bad.high || bad.mid) ? ` · ${bad.high || bad.mid} risk` : '';
    const aria = `${gAd}, ${gAlt}${gAd !== lab.name ? ` (${lab.name})` : ''}${rozet}`;
    const role = standalone ? '' : ` role="button" tabindex="0" data-node="${esc(n.id)}" aria-label="${esc(aria)}"`;
    s += `<g class="node k-${n.kind}${isSel ? ' sel' : ''}${dim ? ' dim' : ''}"${role}>`;
    s += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${n.kind === 'table' ? 3 : 7}"/>`;
    s += `<text x="${b.x + 12}" y="${b.y + 21}"><tspan class="nm">${esc(gAd)}</tspan><tspan fill-opacity="0">, </tspan><tspan class="sb" x="${b.x + 12}" y="${b.y + 39}">${esc(gAlt)}</tspan></text>`;
    s += '</g>';
    // Rozet düğme grubunun dışında: sayısı ekran okuyucu adında ("· 1 risk") zaten geçiyor
    if (bad && (bad.high || bad.mid)) {
      const v = bad.high || bad.mid, cls = bad.high ? 'high' : 'mid';
      s += `<g class="bdg ${cls}${dim ? ' dim' : ''}" aria-hidden="true"><circle cx="${b.x + b.w - 4}" cy="${b.y + 4}" r="10"/><text x="${b.x + b.w - 4}" y="${b.y + 8}" text-anchor="middle">${v}</text></g>`;
    }
  }
  const defs = `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" class="arrhead"/></marker></defs>`;
  const style = standalone ? `<style>${MAP_CSS_STANDALONE}</style>` : '';
  const title = opts.title ? `<title>${esc(opts.title)}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="qmap" viewBox="0 0 ${L.width} ${L.height}" width="${L.width}" height="${L.height}"${standalone ? '' : ' role="group"'} aria-label="${esc(opts.title || '')}">${title}${style}${defs}${s}</svg>`;
}

// İndirilen SVG için sabit (açık tema) renkler
export const MAP_CSS_STANDALONE = `
.qmap{font-family:"IBM Plex Sans","Segoe UI",system-ui,sans-serif;background:#fff}
.edge{fill:none;stroke:#7d929c;stroke-width:1.4}.edge.outer{stroke-dasharray:6 4}.edge.sub{stroke:#8A5A0B;stroke-dasharray:2 3}
.arrhead{fill:#7d929c}.chip rect{fill:#fff;stroke:#CAD6DC}.chip text{font-size:10.5px;fill:#14262F;font-weight:600}
.node rect{fill:#fff;stroke:#9fb3bc;stroke-width:1.2}.node .nm{font-size:13px;font-weight:600;fill:#14262F}.node .sb{font-size:11px;fill:#526771}
.k-cte rect{fill:#E3F1F3;stroke:#0B6478}.k-derived rect,.k-func rect,.k-values rect,.k-pivot rect{fill:#F3F7F8;stroke:#7d929c;stroke-dasharray:4 3}
.k-result rect,.k-target rect,.k-view rect{fill:#14262F;stroke:#14262F}.k-result .nm,.k-target .nm,.k-view .nm{fill:#fff}.k-result .sb,.k-target .sb,.k-view .sb{fill:#C9D6DC}
.bdg circle{fill:#B5390D}.bdg.mid circle{fill:#8A5A0B}.bdg text{fill:#fff;font-size:11px;font-weight:700}`;
