// Sorgu Haritası: çift sayım (fan-out) çözümü. Toplanan sütunun kaynağından başlanır, join eşitlikleri üzerinden
// öteki kaynaklara yürünür. Bir kaynağa "tek satır" koşuluyla (anahtarı bağlanmış) varılamıyorsa o kaynak satırları
// çoğaltır. Böylece tek join'in iki ucu değil, bütün yol görülür: müşteri ← sipariş ve müşteri ← ödeme birlikteyken
// siparişin tutarı ödeme sayısı kadar katlanır.
import { TR_FOLD, trFold } from './fold.js';

const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
const last1 = c => c.parts[c.parts.length - 1];
const last = n => low(n).split('.').pop().replace(/[\[\]"`]/g, '').replace(/^(tbl_?|t_)/, '');

// Ara adımın (CTE, alt sorgu) tek SELECT'i; UNION, TOP, LATERAL ya da satır numarası süzgeci varsa bilinmez (null)
export function bodyOf(res, s) {
  if (s.kind === 'table' || (s.srcItem && s.srcItem.lateral)) return null;
  const bs = res.blocks.filter(b => b.consumer === s.node.id);
  return bs.length === 1 && bs[0].sel && !(res.setOps || []).some(o => o.node === s.node.id) ? bs[0] : null;
}
// Kaynağın sütun kümesi satırı tek başına belirler mi? { one, sure } ya da bilinmiyorsa null
export function uniqueBy(res, s, cols, exprOf) {
  const names = new Set(cols.map(c => low(c.parts[c.parts.length - 1])));
  if (s.kind === 'table') {
    const ks = s.node.schemaKeys;
    return ks && ks.length ? { one: ks.some(k => k.cols.every(c => names.has(c))), sure: true } : null;
  }
  const b = bodyOf(res, s); if (!b) return null;
  const sel = b.sel;
  if ((b.limit && res.sql && /\b(?:LIMIT\s+1|FETCH\s+FIRST\s+(?:1\s+)?ROWS?)\b(?!\s*,)/i.test(res.sql.slice(b.limit.s, b.limit.s + 40))) || (sel.top && res.sql && /^TOP\s*\(?\s*1\s*\)?$/i.test(res.sql.slice(sel.top.s, sel.top.end).trim()))) return { one: true, sure: true };
  if (b.limit || sel.top || sel.groupByAll || sel.rollup || sel.qualify || sel.items.some(it => it.star)) return null;
  // WITH c (ad, toplam) AS (…) ya da (…) x (ad, toplam): sütunun dışarıdaki adı listeden gelir
  const sira = s.node.order.length === sel.items.length ? new Map(sel.items.map((it, i) => [it, (res.cols.get(s.node.order[i]) || {}).name])) : new Map();
  const outName = it => low(sira.get(it) || it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : ''));
  if (sel.items.some(it => it.expr && it.expr.k === 'fn' && it.expr.over)) return null; // rn = 1 ile tekilleştirme olabilir
  if (sel.groupBy.length) {
    // Gruplanmış ara adım: her grup tek satırdır; bütün grup sütunları bağlanmışsa tek satır gelir
    const keyOf = e => exprOf(b, e);
    // GROUP BY h, h seçim listesindeki bir ifadenin takma adıysa o ifadedir (strftime(…) AS h … GROUP BY h)
    const real = g => (g.k === 'lit' && g.lt === 'num' && (sel.items[+g.v - 1] || {}).expr) || (g.k === 'col' && g.parts.length === 1 && g.ref && g.ref.alias && (sel.items.find(it => it.expr && it.alias && low(it.alias) === low(g.parts[0])) || {}).expr) || g;
    const gs = sel.groupBy.map(real).filter(g => !(g && g.k === 'lit' && g.lt !== 'num')).map(g => keyOf(g)); // TRUE AS acik … GROUP BY acik: sabit, satırı ayırmaz
    const bound = new Set(sel.items.filter(it => names.has(outName(it)) && it.expr).map(it => keyOf(it.expr)));
    return { one: gs.every(g => bound.has(g)), sure: sel.groupBy.every(g => real(g).k === 'col') };
  }
  if (sel.distinct) return { one: sel.items.every(it => names.has(outName(it))), sure: true };
  if (b.scope.sources.length !== 1 || b.scope.sources[0].kind !== 'table') return null;
  const T = b.scope.sources[0], ks = T.node.schemaKeys; if (!ks || !ks.length) return null;
  const base = new Set(sel.items.filter(it => it.expr && it.expr.k === 'col' && names.has(outName(it))).map(it => low(it.expr.parts[it.expr.parts.length - 1])));
  return { one: ks.some(k => k.cols.every(c => base.has(c))), sure: true };
}
const tableName = (res, s) => { if (s.kind === 'table') return last(s.name); const b = bodyOf(res, s); return b && b.scope.sources.length === 1 && b.scope.sources[0].kind === 'table' && !b.sel.groupBy.length && !b.sel.distinct ? last(b.scope.sources[0].name) : null; };

// Şema yokken ad kalıbı: X'in join sütunu Y tablosunun adını taşıyorsa (siparis_detay.siparis_id = siparis.id) X, Y'nin detayıdır
function detailByName(res, xs, xcol, ys) {
  const rb = tableName(res, xs), lb = tableName(res, ys); if (!rb || !lb) return false;
  const rn = low(xcol.parts[xcol.parts.length - 1]);
  return lb !== rb && rn !== 'id' && !ownId(rb, rn) && stems(lb).some(x => rn.includes(x));
}
// Tablo adının tekil biçimleri: orders → order, categories → category, siparisler → siparis; dim_/stg_ öneki atılır
const stems = n => { const b = n.replace(/^(dim|fact|fct|stg|src|int|raw)_/, ''); return [...new Set([b, b.replace(/ies$/, 'y'), b.replace(/es$/, ''), b.replace(/s$/, ''), b.replace(/l[ae]r[iı]?$/, '')])].filter(x => x.length >= 3 || x === n); };
const ownId = (table, col) => stems(table).some(x => ['id', '_id', 'key', '_key', 'sk', '_sk', 'no', '_no', 'kodu', '_kodu', '_kod'].some(e => col === x + e) || (/^dim_/.test(table) && (col === x || col === x + '_code' || col === x + 'code'))); // dim_eyalet.eyalet_code: boyut tablosunun kendi anahtarı
// Şema yokken X'in bu sütunla tek satır verdiği adından anlaşılıyor mu? (musteri.id, customers.customer_id)
export const keyByName = (res, xs, xcol) => { const b = tableName(res, xs); const rn = low(xcol.parts[xcol.parts.length - 1]); return !!b && (rn === 'id' || ownId(b, rn)); };

// eqs: [[sütun, sütun]] eşitlikler · consts: sabite bağlanmış sütunlar · start: toplanan sütunların kaynakları
// Döner: satırları çoğaltan kaynaklar [{ src, rcol, from, sure }]; out.unknown: şemasız ve addan anlaşılmayan adım var
export function multipliers(res, start, eqs, consts, exprOf) {
  const seen = new Set(start), out = [];
  // ogrenci.id'ye göre gruplanmış ve kayit.ogrenci_id = ogrenci.id ise kayit.ogrenci_id de grupta sabittir
  const sabit = [...consts], ayni = (x, y) => x.ref.src === y.ref.src && low(last1(x)) === low(last1(y));
  for (let n = -1; n !== sabit.length;) { n = sabit.length; for (const [a, b] of eqs) for (const [x, y] of [[a, b], [b, a]]) if (sabit.some(c => ayni(c, x)) && !sabit.some(c => ayni(c, y))) sabit.push(y); }
  const fixed = s => consts.filter(c => c.ref.src === s);
  // Bağ tablosu (kayit: ogrenci_id + ders_id): iki kimliği de bağlıysa grupta tek satır gelir. Adı toplanan tablodan türeyen (siparis_detay) bağ tablosu sayılmaz
  const bag = (s, ls) => { const ad = tableName(res, s); if (!ad || [...start].some(k => { const t = tableName(res, k); return !t || stems(t).some(x => ad.includes(x)); })) return false;
    return new Set([...ls.map(l => l[0]), ...sabit.filter(c => c.ref.src === s)].map(c => low(last1(c))).filter(x => /^id|(id|no|key|kod|kodu|code)$/.test(x))).size > 1; };
  const links = s => eqs.flatMap(([a, b]) => a.ref.src === s && seen.has(b.ref.src) ? [[a, b]] : b.ref.src === s && seen.has(a.ref.src) ? [[b, a]] : []);
  const state = (s) => {
    const ls = links(s); if (!ls.length) return null;
    const u = uniqueBy(res, s, [...ls.map(l => l[0]), ...fixed(s)], exprOf);
    // Ulke.Code = Sehir.CountryCode: şemada tekil yazılmamış ama adı doğal anahtar; "kesin çoğalır" denmez
    if (u && !u.one && s.kind === 'table' && ls.length === 1 && /^(code|kod|kodu|sku|guid|uuid|barcode|barkod|isbn|email|iban)$/.test(low(ls[0][0].parts[ls[0][0].parts.length - 1]))) return { many: false, unknown: true, sure: false, rcol: ls[0][0], from: ls[0][1].ref.src };
    // Şemada yalnız başka bir benzersiz anahtar (email UNIQUE) yazılı, join ise tablonun kendi kimliğiyle: kimlik birleşik anahtarın parçası değilse tek satır gelir
    if (u && !u.one && s.kind === 'table') { const kim = ls.find(([x]) => keyByName(res, s, x)); if (kim && !(s.node.schemaKeys || []).some(k => k.cols.includes(low(kim[0].parts[kim[0].parts.length - 1])))) return { many: false, sure: false, rcol: kim[0], from: kim[1].ref.src }; }
    if (u) return { many: !u.one, sure: u.sure, rcol: ls[0][0], from: ls[0][1].ref.src };
    const hit = ls.find(([x, y]) => detailByName(res, s, x, y.ref.src));
    if (hit && ls.some(([x]) => keyByName(res, s, x))) return { many: false, sure: false, rcol: hit[0], from: hit[1].ref.src }; // başka bir kaynaktan kendi kimliğiyle bağlanmış: tek satır gelir
    if (hit && bag(s, ls)) return { many: false, unknown: true, sure: false, rcol: hit[0], from: hit[1].ref.src };
    return { many: !!hit, unknown: !hit && !ls.some(([x]) => keyByName(res, s, x)), sure: false, rcol: (hit || ls[0])[0], from: (hit || ls[0])[1].ref.src };
  };
  const nodes = new Set(eqs.flatMap(([a, b]) => [a.ref.src, b.ref.src]));
  for (let guard = 0; guard < 200; guard++) {
    const rest = [...nodes].filter(s => !seen.has(s)).map(s => [s, state(s)]).filter(x => x[1]);
    if (!rest.length) break;
    // Önce tek satırla bağlananlar: bileşik anahtarın parçaları farklı kaynaklardan gelebilir
    const pick = rest.find(x => !x[1].many) || rest[0];
    seen.add(pick[0]);
    if (pick[1].many) out.push({ src: pick[0], ...pick[1] }); else if (pick[1].unknown) out.unknown = true;
  }
  return out;
}
