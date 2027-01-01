// Aynı uyarının tekrarı: bir dosyada aynı sütun için kırk yerde çıkan uyarı kırk ayrı sorun değildir. İlki gösterilir, ötekilerin
// yeri (satırı) onun altında yazar. Yüksek önemdeki bulgu hiç birleştirilmez: her biri ayrı karar ister.
const ADI = { nonSargable: p => `${p.fn}|${son(p.col)}`, joinFunc: p => sade(p.cond), leadingWildcard: p => sade(p.cond), notInNull: p => sade(String(p.cond || '').replace(/^[\s\S]*?\bNOT\s+IN\b/i, '')), unknownColumn: p => `${son(p.col)}|${p.table}` };
const son = c => String(c || '').split('.').pop().toLowerCase();
const sade = c => String(c || '').toLowerCase().replace(/\b[\w$#@]+\.(?=[\w"[`])/g, '').replace(/\s+/g, ' ');
export function tekrarAnahtari(f) {
  if (f.sev === 'high' || f.ek) return null;
  const p = f.params || {};
  if (ADI[f.rule]) return `${f.rule}|${f.sev}|${ADI[f.rule](p)}`;
  const E = Object.entries(p).filter(([k]) => k !== 'fix' && k !== 'check');
  // Neyin tekrarlandığı belli değilse (yalnız sayı taşıyan ya da hiç ayrıntısı olmayan bulgu) iki ayrı yerdir
  return E.some(([, v]) => typeof v === 'string' && v) ? `${f.rule}|${f.sev}|${JSON.stringify(Object.fromEntries(E))}` : null;
}
// Döner: bulgular, tekrarlar çıkarılmış. Tekrarı olan bulgunun kopyasında yer: [{ line, stmt }]
export function tekrarsiz(findings) {
  const ilk = new Map(), out = [];
  for (const f of findings) {
    const k = tekrarAnahtari(f), i = k == null ? undefined : ilk.get(k);
    if (i === undefined) { if (k != null) ilk.set(k, out.length); out.push(f); continue; }
    if (!out[i].yer) out[i] = { ...out[i], yer: [], asil: out[i] };
    out[i].yer.push({ line: f.line, stmt: f.stmt });
  }
  return out;
}
// " (+11 yer: satır 95, 120, 140 …)"
export const yerEki = (f, lang) => { if (!f.yer || !f.yer.length) return ''; const L = [...new Set(f.yer.map(y => y.line))], n = f.yer.length; return ` (+${n} ${lang === 'en' ? (n === 1 ? 'place' : 'places') + ': line' : 'yer: satır'} ${L.slice(0, 5).join(', ')}${L.length > 5 ? ' …' : ''})`; };
