// Sorgu Haritası: kalite puanı. Tek sorguda, proje taramasında ve MCP'de aynı hesap kullanılır.
// Kalite puanı: açıklanabilir olsun diye basit tutulur. İfade puanı = 100 − 20·yüksek − 7·orta − 2·bilgi;
// dosya puanı = haritalanan ifadelerin ortalaması − okunamayan her parça için 2 (en çok 20).
// Yüksek riskli bulgu varken puan 50'yi geçmez (SQH-04): tabloyu boşaltan WHERE'siz DELETE 80/100 alıyor, "iyi" sanılıyordu.
export const SCORE_WEIGHTS = { high: 20, mid: 7, info: 2, issue: 2, issueCap: 20, highCap: 50 };
const cap = (n, high) => Math.max(0, high ? Math.min(SCORE_WEIGHTS.highCap, n) : n);
export function stmtScore(st) { return cap(100 - SCORE_WEIGHTS.high * st.high - SCORE_WEIGHTS.mid * st.mid - SCORE_WEIGHTS.info * st.info, st.high); }
export const COUNTED_ISSUES = new Set(['unexpected', 'expected', 'unsupported', 'unresolved', 'unknownAlias', 'dynamicSql', 'dynamicBuilt', 'dynamicTable', 'dollarBody', 'tooDeep', 'pivot']);
export function fileScore(res) {
  const m = res.stats.filter(s => s.mappable);
  if (!m.length) return null;
  const avg = m.reduce((a, s) => a + stmtScore(s), 0) / m.length;
  const iss = res.issues.filter(i => COUNTED_ISSUES.has(i.code)).length;
  return cap(Math.round(avg - Math.min(SCORE_WEIGHTS.issueCap, SCORE_WEIGHTS.issue * iss)), m.some(s => s.high));
}

