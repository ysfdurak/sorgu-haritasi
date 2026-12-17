// Sorgu Haritası: çift sayım (fan-out) çözümü. Toplanan sütunun kaynağından başlanır, join eşitlikleri üzerinden
// öteki kaynaklara yürünür. Bir kaynağa "tek satır" koşuluyla (anahtarı bağlanmış) varılamıyorsa o kaynak satırları
// çoğaltır. Böylece tek join'in iki ucu değil, bütün yol görülür: müşteri ← sipariş ve müşteri ← ödeme birlikteyken
// siparişin tutarı ödeme sayısı kadar katlanır.
import { TR_FOLD, trFold } from './fold.js';

const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
const last = n => low(n).split('.').pop().replace(/[\[\]"`]/g, '').replace(/^(tbl_?|t_)/, '');

// Ara adımın (CTE, alt sorgu) tek SELECT'i; UNION, TOP, LATERAL ya da satır numarası süzgeci varsa bilinmez (null)
function bodyOf(res, s) {
  if (s.kind === 'table' || (s.srcItem && s.srcItem.lateral)) return null;
  const bs = res.blocks.filter(b => b.consumer === s.node.id);
  return bs.length === 1 && bs[0].sel && !(res.setOps || []).some(o => o.node === s.node.id) ? bs[0] : null;
}
// Kaynağın sütun kümesi satırı tek başına belirler mi? { one, sure } ya da bilinmiyorsa null
function uniqueBy(res, s, cols, exprOf) {
  const names = new Set(cols.map(c => low(c.parts[c.parts.length - 1])));
  if (s.kind === 'table') {
    const ks = s.node.schemaKeys;
    return ks && ks.length ? { one: ks.some(k => k.cols.every(c => names.has(c))), sure: true } : null;
  }
  const b = bodyOf(res, s); if (!b) return null;
  const sel = b.sel;
  if (b.limit || sel.top || sel.groupByAll || sel.rollup || sel.qualify || sel.items.some(it => it.star)) return null;
  const outName = it => low(it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : ''));
  if (sel.items.some(it => it.expr && it.expr.k === 'fn' && it.expr.over)) return null; // rn = 1 ile tekilleştirme olabilir
  if (sel.groupBy.length) {
    // Gruplanmış ara adım: her grup tek satırdır; bütün grup sütunları bağlanmışsa tek satır gelir
    const keyOf = e => exprOf(b, e);
    const gs = sel.groupBy.map(keyOf);
    const bound = new Set(sel.items.filter(it => names.has(outName(it)) && it.expr).map(it => keyOf(it.expr)));
    return { one: gs.every(g => bound.has(g)), sure: sel.groupBy.every(g => g.k === 'col') };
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
  return lb !== rb && rn.includes(lb) && rn !== 'id' && rn !== rb + 'id' && rn !== rb + '_id';
}

// eqs: [[sütun, sütun]] eşitlikler · consts: sabite bağlanmış sütunlar · start: toplanan sütunların kaynakları
// Döner: satırları çoğaltan kaynaklar [{ src, rcol, from, sure }]
export function multipliers(res, start, eqs, consts, exprOf) {
  const seen = new Set(start), out = [];
  const fixed = s => consts.filter(c => c.ref.src === s);
  const links = s => eqs.flatMap(([a, b]) => a.ref.src === s && seen.has(b.ref.src) ? [[a, b]] : b.ref.src === s && seen.has(a.ref.src) ? [[b, a]] : []);
  const state = (s) => {
    const ls = links(s); if (!ls.length) return null;
    const u = uniqueBy(res, s, [...ls.map(l => l[0]), ...fixed(s)], exprOf);
    if (u) return { many: !u.one, sure: u.sure, rcol: ls[0][0], from: ls[0][1].ref.src };
    const hit = ls.find(([x, y]) => detailByName(res, s, x, y.ref.src));
    return { many: !!hit, sure: false, rcol: (hit || ls[0])[0], from: (hit || ls[0])[1].ref.src };
  };
  const nodes = new Set(eqs.flatMap(([a, b]) => [a.ref.src, b.ref.src]));
  for (let guard = 0; guard < 200; guard++) {
    const rest = [...nodes].filter(s => !seen.has(s)).map(s => [s, state(s)]).filter(x => x[1]);
    if (!rest.length) break;
    // Önce tek satırla bağlananlar: bileşik anahtarın parçaları farklı kaynaklardan gelebilir
    const pick = rest.find(x => !x[1].many) || rest[0];
    seen.add(pick[0]);
    if (pick[1].many) out.push({ src: pick[0], ...pick[1] });
  }
  return out;
}
