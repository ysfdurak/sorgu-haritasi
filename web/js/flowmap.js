// Proje akış haritası: seçilen tablonun beş katmanlı yukarı/aşağı akışı (SVG).
//   kaynak tablolar → yazan dosyalar → TABLO → okuyan dosyalar → onların yazdığı tablolar ve Power BI sayfaları
// Kutulara dokununca: tablo → o tablonun haritası, dosya → dosyanın kendisi. Satır içi stil yok (CSP); renkler sınıflarla.

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Kutuya sığmayan ad sondan kısaltılır (baş kısmı daha anlamlıdır); tam ad kutunun ipucunda (title)
const short = (s, n = 18) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const tbl = n => String(n).split('.').pop();
const fileLabel = n => base(n).replace(/ › /, ' ').replace(/\.(sql|tmdl|dtsx|rdlc?|bim|pbit|pbix)$/i, '');
const base = n => String(n).split(/[\\/]/).pop();

export function flowLayers(proj, tableName, pbiPages = []) {
  const t = proj.tables.find(x => x.name === tableName); if (!t) return null;
  const files = proj.files;
  const uniq = a => [...new Set(a)];
  const writers = uniq(t.writers.map(w => w.file)).filter(i => files[i]);
  const readers = uniq(t.readers.map(r => r.file)).filter(i => files[i] && !writers.includes(i));
  const upstream = uniq(writers.flatMap(i => (files[i].reads || []).map(r => r.name))).filter(n => n !== t.name);
  const downstream = uniq(readers.flatMap(i => (files[i].writes || []).map(w => w.name))).filter(n => n !== t.name);
  return {
    layers: [
      upstream.map(n => ({ kind: 'table', id: n, label: n })),
      writers.map(i => ({ kind: 'file', id: i, label: files[i].name, origin: files[i].origin && files[i].origin.kind })),
      [{ kind: 'table', id: t.name, label: t.name, focus: true }],
      readers.map(i => ({ kind: 'file', id: i, label: files[i].name, origin: files[i].origin && files[i].origin.kind })),
      [...downstream.map(n => ({ kind: 'table', id: n, label: n })), ...pbiPages.map(p => ({ kind: 'page', id: p, label: p }))]
    ],
    edges: [
      ...writers.flatMap(i => (files[i].reads || []).filter(r => r.name !== t.name && upstream.includes(r.name)).map(r => [`table:${r.name}`, `file:${i}`])),
      ...writers.map(i => [`file:${i}`, `table:${t.name}`]),
      ...readers.map(i => [`table:${t.name}`, `file:${i}`]),
      ...readers.flatMap(i => (files[i].writes || []).filter(w => downstream.includes(w.name)).map(w => [`file:${i}`, `table:${w.name}`])),
      ...pbiPages.map(p => [readers.length ? `file:${readers.find(i => files[i].origin && files[i].origin.kind === 'powerbi') ?? readers[0]}` : `table:${t.name}`, `page:${p}`])
    ]
  };
}

export function flowSvg(proj, tableName, opts = {}) {
  const fl = flowLayers(proj, tableName, opts.pages || []); if (!fl) return '';
  const MAX = 10, W = 150, H = 32, GX = 36, GY = 10, PAD = 8;
  const L = opts.labels || { more: n => `+${n}`, up: 'kaynak', writers: 'yazan', readers: 'okuyan', down: 'sonraki' };
  // Boş katman çizilmez (ör. kaynağı olmayan tablo): harita dar kalır
  const names = [L.up, L.writers, '', L.readers, L.down];
  const keep = fl.layers.map((l, i) => i === 2 || l.length > 0);
  const cols = fl.layers.filter((_, i) => keep[i]).map(l => l.length > MAX ? [...l.slice(0, MAX - 1), { kind: 'more', id: 'more', label: L.more(l.length - MAX + 1) }] : l);
  const heads0 = names.filter((_, i) => keep[i]);
  const rows = Math.max(1, ...cols.map(c => c.length));
  const width = cols.length * W + (cols.length - 1) * GX + PAD * 2, height = rows * (H + GY) - GY + PAD * 2 + 20;
  const pos = new Map(); const boxes = [];
  cols.forEach((col, ci) => {
    const x = PAD + ci * (W + GX); const total = col.length * (H + GY) - GY; const y0 = PAD + 20 + (rows * (H + GY) - GY - total) / 2;
    col.forEach((n, ri) => {
      const y = y0 + ri * (H + GY); pos.set(`${n.kind}:${n.id}`, { x, y });
      const cls = `fbox ${n.kind}${n.focus ? ' focus' : ''}${n.origin ? ' ' + n.origin : ''}`;
      const attr = n.kind === 'table' && !n.focus ? ` data-prtable="${esc(n.id)}" role="button" tabindex="0"` : n.kind === 'file' ? ` data-propen="${esc(n.id)}" role="button" tabindex="0"` : n.kind === 'page' ? ` data-prtab="powerbi" role="button" tabindex="0"` : '';
      const shown = n.kind === 'table' ? (n.focus ? n.label : tbl(n.label)) : n.kind === 'file' ? fileLabel(n.label) : n.label;
      boxes.push(`<g class="${cls}"${attr}><title>${esc(n.label)}</title><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="5"/><text x="${x + 8}" y="${y + H / 2 + 5}">${esc(short(shown, n.focus ? 17 : 18))}</text></g>`);
    });
  });
  const heads = heads0.map((h, i) => h && cols[i].length ? `<text class="fhead" x="${PAD + i * (W + GX)}" y="${PAD + 10}">${esc(h)}</text>` : '').join('');
  const lines = fl.edges.map(([a, b]) => { const p = pos.get(a), q = pos.get(b); if (!p || !q) return ''; const x1 = p.x + W, y1 = p.y + H / 2, x2 = q.x, y2 = q.y + H / 2, mx = (x1 + x2) / 2; return `<path class="fedge" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`; }).join('');
  return `<div class="flowwrap"><svg class="flowmap" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="${esc(opts.aria || tableName)}">${heads}${lines}${boxes.join('')}</svg></div>`;
}
