// Tablo matrisi: satırda kaynak, sütunda ondan beslenen tablo, kutuda bağı kuran dosya sayısı. Çok tablolu klasörde tek bakışta
// "hangi tablo neyi besliyor" sorusunu yanıtlar; harita aynı soruyu tek tablo için yanıtlar.
// Bağ ifade düzeyindedir: aynı dosyadaki ilgisiz iki INSERT'in tabloları birbirine bağlanmaz. Geçici tablo aradan çıkarılır.

// Bir dosyanın bağları: [{ from, to, line }]. ifadeler: [{ to, from: [ad], line }], gecici(ad): dosya dışına çıkmayan ad
export function baglar(ifadeler, gecici) {
  const ara = new Map(); for (const i of ifadeler) if (gecici(i.to)) { if (!ara.has(i.to)) ara.set(i.to, new Set()); for (const k of i.from) ara.get(i.to).add(k); }
  const ac = (k, gor) => { if (!gecici(k)) return [k]; if (gor.has(k)) return []; gor.add(k); return [...(ara.get(k) || [])].flatMap(x => ac(x, gor)); };
  const out = new Map();
  for (const i of ifadeler) if (!gecici(i.to)) for (const k of i.from.flatMap(x => ac(x, new Set()))) { const a = k + '\n' + i.to; if (k !== i.to && !out.has(a)) out.set(a, { from: k, to: i.to, line: i.line }); }
  return [...out.values()];
}

// Projenin matrisi. ara: ad parçası (uyan tablolar ve doğrudan komşuları kalır); klasor: yalnız o klasördeki dosyaların bağları
export function matris(proj, { ara = '', klasor = null, satir = 40, sutun = 24 } = {}) {
  const q = ara.trim().toLowerCase(), bag = new Map(), der = new Map();
  proj.files.forEach((f, i) => {
    if (klasor != null && klasor !== '' && f.name.slice(0, Math.max(0, f.name.lastIndexOf('/'))) !== klasor) return;
    for (const b of f.links || []) { if (q && !b.from.includes(q) && !b.to.includes(q)) continue; const k = b.from + '\n' + b.to; if (!bag.has(k)) bag.set(k, { from: b.from, to: b.to, files: [] }); const L = bag.get(k).files; if (!L.some(x => x.file === i)) L.push({ file: i, line: b.line }); }
  });
  for (const b of bag.values()) { for (const [ad, yon] of [[b.from, 'f'], [b.to, 't']]) { if (!der.has(ad)) der.set(ad, { f: 0, t: 0 }); der.get(ad)[yon]++; } }
  const sirala = yon => [...der].filter(([, d]) => d[yon]).sort((a, b) => b[1][yon] - a[1][yon] || a[0].localeCompare(b[0])).map(x => x[0]);
  const S = sirala('f'), T = sirala('t'), rows = S.slice(0, satir), cols = T.slice(0, sutun), R = new Set(rows), C = new Set(cols);
  return { rows, cols, cells: new Map([...bag].filter(([, b]) => R.has(b.from) && C.has(b.to))), links: bag.size, rowTotal: S.length, colTotal: T.length, hidden: [...bag.values()].filter(b => !(R.has(b.from) && C.has(b.to))).length };
}
