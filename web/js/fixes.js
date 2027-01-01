// Düzeltme önerilerinin metnini kuran yardımcılar (0.14.0). Kural "ne yanlış" der, buradaki işlev "yerine ne yazılır" der.
// Dönen { to, safe }: safe yalnız iki sorgunun her veride aynı satırları verdiği durumda true olur; kanıtlar tests/duzeltme-sonuc.test.mjs'te
// gerçek veritabanında çalıştırılarak sınanır. Emin olunmayan yazım ya hiç verilmez ya da safe: false ile yalnız gösterilir.
import { adSaklimi } from './parser.js';

const gunEkle = (d, n) => { const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(d); if (!m) return null; const x = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)); return isNaN(x) || x.getUTCDate() !== new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).getUTCDate() ? null : x.toISOString().slice(0, 10); };
const gecerli = d => { const g = gunEkle(d, 0); return g === d ? d : null; };
const TERS = { '=': '=', '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
const sayi = e => e && e.k === 'lit' && e.lt === 'num' && /^-?\d+(?:\.\d+)?$/.test(String(e.v)) ? Number(e.v) : null;
const metin = e => e && e.k === 'lit' && e.lt === 'str' ? String(e.v) : null;

/** Sol taraf işlev, sağ taraf sabit olacak şekilde çevirir: 2026 = YEAR(t) → { f: YEAR(t), op: '=', v: 2026 } */
function yon(c) {
  if (c.k === 'between') return c.not ? null : { f: c.e, op: 'BETWEEN', v: c.lo, v2: c.hi };
  if (c.k !== 'bin' || !TERS[c.op]) return null;
  const islev = e => e.k === 'fn' || e.k === 'cast';
  return islev(c.l) ? { f: c.l, op: c.op, v: c.r } : islev(c.r) ? { f: c.r, op: TERS[c.op], v: c.l } : null;
}
/** Türün tutabildiği ilk ve son gün. Öneri bu sınırın dışına tarih yazmaz: YEAR(bitis) = 9999 için "< '10000-01-01'" dönüştürme hatası verir */
const TUR_SINIRI = { smalldatetime: ['1900-01-01', '2079-06-06'], datetime: ['1753-01-01', '9999-12-31'] };
/** YEAR(t) = 2026, DATE(t) >= '2026-01-01', CAST(t AS date) BETWEEN … → sütunu yalın bırakan yarı açık aralık */
function gunAraligi(y, src, tur) {
  const { f } = y, tek = f.k === 'cast' ? f.e : f.args && f.args.length === 1 ? f.args[0] : null;
  if (!tek || tek.k !== 'col') return null;
  let bas, son; // v'nin ilk günü ve v'den sonraki ilk gün
  if (f.k === 'fn' && f.u === 'YEAR') { const yil = e => { const n = sayi(e); return n != null && /^\d{4}$/.test(String(n)) && n >= 1000 ? n : null; }; const a = yil(y.v), b = y.op === 'BETWEEN' ? yil(y.v2) : a; if (a == null || b == null) return null; bas = `${a}-01-01`; son = b === 9999 ? '10000-01-01' : `${b + 1}-01-01`; }
  else if ((f.k === 'fn' && f.u === 'DATE') || (f.k === 'cast' && /^date$/i.test(String((f.type && f.type.name) || f.type).trim()))) {
    const gun = e => e && e.k === 'lit' && (e.lt === 'str' || e.lt === 'date') ? gecerli(String(e.v)) : null, a = gun(y.v), b = y.op === 'BETWEEN' ? gun(y.v2) : a; if (!a || !b) return null; bas = a; son = b === '9999-12-31' ? '10000-01-01' : gunEkle(b, 1);
  } else return null;
  const c = src(tek), on = y.v.lt === 'date' ? 'DATE ' : '', q = g => `${on}'${g}'`;
  const [ilk, enSon] = TUR_SINIRI[(tur(tek) || '').toLowerCase().trim()] || ['1000-01-01', '9999-12-31'];
  if (bas < ilk || bas > enSon) return null;
  const acik = son.length > 10 || son > enSon; // üst sınır türün dışında: ondan sonrası zaten yoktur
  const to = { '=': `${c} >= ${q(bas)}` + (acik ? '' : ` AND ${c} < ${q(son)}`), '>=': `${c} >= ${q(bas)}`, '<': `${c} < ${q(bas)}`, '>': acik ? null : `${c} >= ${q(son)}`, '<=': acik ? null : `${c} < ${q(son)}` };
  return { col: tek, to: to[y.op === 'BETWEEN' ? '=' : y.op], tarih: true };
}
/** ISNULL(a, 0) = 1 → a = 1 · ISNULL(a, 0) = 0 → (a = 0 OR a IS NULL). Yalnız sayılar: metinde kırpma ve harf düzeni sonucu değiştirebilir */
function bosDeger(y, src) {
  const { f } = y; if (y.op !== '=' || f.k !== 'fn' || !/^(ISNULL|COALESCE|IFNULL|NVL)$/.test(f.u) || f.args.length !== 2 || f.args[0].k !== 'col') return null;
  const a = sayi(f.args[1]), b = sayi(y.v); if (!Number.isInteger(a) || !Number.isInteger(b)) return null; // ISNULL yedek değeri sütunun türüne çevirir: 0.5, int sütunda 0 olur
  const c = src(f.args[0]); return { col: f.args[0], to: a === b ? `(${c} = ${src(y.v)} OR ${c} IS NULL)` : `${c} = ${src(y.v)}`, sayisal: a === 0 || a === 1 };
}
/** LEFT(kod, 3) = 'ABC' → kod LIKE 'ABC%' */
function onEk(y, src, dialect) {
  const { f } = y; if (y.op !== '=' || f.k !== 'fn' || dialect === 'sqlite') return null;
  const A = f.args, n = f.u === 'LEFT' && A.length === 2 ? sayi(A[1]) : /^(SUBSTRING|SUBSTR)$/.test(f.u) && A.length === 3 && sayi(A[1]) === 1 ? sayi(A[2]) : null, v = metin(y.v);
  if (!n || v == null || v.length !== n || /[%_[\]\\'\s]/.test(v) || A[0].k !== 'col') return null;
  const t = src(y.v); return { col: A[0], to: `${src(A[0])} LIKE ${t.slice(0, -1)}%'`, metin: true };
}
/** Sütunu işlevden çıkaran yazım. tur(col): şemadaki türü ya da null */
export function yalinKosul(c, { src, dialect, tur, duzTarih, metinTuru }) {
  const y = yon(c); if (!y || !y.v) return null;
  const r = gunAraligi(y, src, tur) || bosDeger(y, src) || onEk(y, src, dialect); if (!r || !r.to) return null;
  if (r.tarih && dialect === 'oracle') return null; // Oracle'ın DATE türü saati de tutar, CAST saati atmaz
  const t = tur(r.col) || '';
  if (r.tarih && /char|text|string/i.test(t)) return null; // tarih metin olarak tutuluyor: metin sırası tarih sırası değildir
  if (r.metin && t && !metinTuru.test(t)) return null;
  // ISNULL(bit, 2) = 1 doğrudur: 0 ve 1 dışındaki yedek değer için sütunun tam sayı olduğu bilinmelidir
  return { to: r.to, safe: ('sayisal' in r && (r.sayisal || /^(tiny|small|big)?int|^integer|^number|^decimal|^numeric/i.test(t))) || (!!r.tarih && duzTarih.test(t)) || (!!r.metin && metinTuru.test(t)) };
}

/** Sütun adı, lehçenin kuralıyla; emin olunamayan ad null döner (PostgreSQL'de büyük harfli ad tırnaklı mı bilinmez) */
export function adYaz(ad, dialect) {
  if (/^\(|~\d+$|^\*$/.test(ad)) return null; // adı olmayan ya da yinelenen sütunun iç adı
  const duz = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(ad), sakli = adSaklimi(ad);
  if (dialect === 'tsql') return duz && !sakli ? ad : `[${ad.replace(/]/g, ']]')}]`;
  if (dialect === 'mysql' || dialect === 'bigquery' || dialect === 'databricks') return duz && !sakli ? ad : `\`${ad}\``;
  return duz && !sakli && (dialect === 'sqlite' || ad === ad.toLowerCase()) ? ad : null;
}
/** SELECT * → sütun adları. Bütün kaynakların sütunları biliniyorsa; EXCEPT, USING ve NATURAL varsa karışılmaz */
export function yildizAc(sel, b, dialect) {
  const ys = sel.items.filter(it => it.star); if (ys.length !== 1 || ys[0].s == null || ys[0].end == null) return null;
  const st = ys[0].star, S = b.scope.sources;
  if (st.whole || st.except || st.replace || st.rename || st.ilike != null || (st.q && st.q.length > 1) || b.joins.some(j => j.using && j.using.length || j.natural || !/^(INNER|LEFT|RIGHT|FULL|CROSS)$/.test(j.kind))) return null;
  const q = st.q && String(st.q[0]).toLowerCase(), kay = q ? S.filter(s => String(s.alias || s.name).toLowerCase().split('.').pop() === q) : S;
  if (!kay.length || (q && kay.length > 1) || !kay.every(s => s.known && !s.starUnknown && s.colList.length && ['table', 'cte', 'derived'].includes(s.kind) && !(s.kind === 'table' && !s.node.inUserSchema))) return null;
  const out = []; for (const s of kay) { const on = S.length > 1 ? adYaz(s.alias || String(s.name).split('.').pop(), dialect) : ''; if (on === null) return null; for (const c of s.colList) { const a = c === '*' ? null : adYaz(c, dialect); if (!a) return null; out.push(on ? `${on}.${a}` : a); } }
  return out.length <= 200 ? { at: ys[0], to: out.join(', '), n: out.length } : null;
}
/** Kullanılmayan LEFT JOIN silinince satır sayısı değişmez mi? Yalnız ON koşulu bağlanan tablonun bir anahtarını tam kapsıyorsa (en çok bir eşleşme) */
export function tekEslesir(j, s, conj) {
  if (j.kind !== 'LEFT' || !j.on || j.natural || j.right.length !== 1 || s.kind !== 'table' || !s.node.inUserSchema || !(s.node.schemaKeys || []).length) return false;
  const esit = new Set(), benim = e => e.k === 'col' && e.ref && e.ref.src === s, yabanci = e => (e.k === 'col' && e.ref && e.ref.src && e.ref.src !== s) || e.k === 'lit' || e.k === 'param';
  for (const c of conj(j.on)) if (c.k === 'bin' && c.op === '=') for (const [a, o] of [[c.l, c.r], [c.r, c.l]]) if (benim(a) && yabanci(o)) esit.add(String(a.parts[a.parts.length - 1]).toLowerCase());
  return s.node.schemaKeys.some(k => k.cols.length && k.cols.every(c => esit.has(String(c).toLowerCase())));
}
