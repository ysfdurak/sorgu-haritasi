// Sorgu Haritası: mantık kuralları. Koşulun ya da CASE'in kendi içinde çeliştiği, sorgu çalıştığı hâlde sonucun yanlış çıktığı yazımlar.
// Yalnız kesin söylenebilen biçim yazılır: aynı sütun, sabit değer. Metin karşılaştırmasında büyük/küçük harf ve sondaki boşluk eşit sayılır.
import { walk } from './analyze.js';
import { children } from './parser.js';

const MONTH_ARG = /^(month|mm|m|mon)$/i, YEAR_ARG = /^(year|yyyy|yy|yıl|yil|isoyear)$/i;
const FLIP = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '=': '=', '<>': '<>', '!=': '!=' };
const ISO = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/;

/** Sabitin karşılaştırılabilir değeri: { t: 'num' | 'str' | 'date', v }. Bilinmiyorsa null. */
export function constOf(e) {
  if (!e) return null;
  if (e.k === 'un' || (e.k === 'other' && e.items && e.items.length === 1)) return null;
  if (e.k !== 'lit') return null;
  if (e.lt === 'num' && /^-?\d+(\.\d+)?$/.test(String(e.v))) return { t: 'num', v: Number(e.v) };
  if ((e.lt === 'str' || e.lt === 'date') && typeof e.v === 'string') return ISO.test(e.v) ? { t: 'date', v: e.v.replace('T', ' ') } : e.lt === 'str' ? { t: 'str', v: e.v.trimEnd().toLowerCase(), ham: e.v.trimEnd() } : null;
  return null;
}
/** Aynı satırda hep aynı değeri veren ifade: sütun ya da SUM(x), YEAR(t) gibi sütunlu hesap. RAND(), parametre ve alt sorgu değil. */
function steady(e) {
  if (!e || e.s == null) return false;
  if (e.k === 'col') return true;
  if (!['fn', 'bin', 'cast'].includes(e.k)) return false;
  let cols = 0, ok = true;
  walk(e, x => { if (x.k === 'col') cols++; else if (!['fn', 'bin', 'cast', 'lit', 'star'].includes(x.k) || (x.k === 'fn' && /RAND|NEWID|UUID|NEXTVAL|NEXT_VALUE|SEQ|SLEEP/i.test(x.u))) ok = false; });
  return ok && cols > 0;
}
/** "ifade işleç sabit" → { col, op, c }; sabit soldaysa çevrilir. */
export function atom(e) {
  if (!e || e.k !== 'bin' || e.not || !FLIP[e.op]) return null;
  if (steady(e.l)) { const c = constOf(e.r); if (c) return { col: e.l, op: e.op === '!=' ? '<>' : e.op, c }; }
  if (steady(e.r)) { const c = constOf(e.l), op = FLIP[e.op]; if (c) return { col: e.r, op: op === '!=' ? '<>' : op, c }; }
  return null;
}
const chain = (e, op) => (e && e.k === 'bin' && e.op === op ? [...chain(e.l, op), ...chain(e.r, op)] : [e]);
/** En dıştaki AND / OR zincirleri (iç içe aynı işleç tek zincirdir). */
function chains(root, op) {
  const out = [];
  const go = (e, inside) => { if (!e) return; const is = e.k === 'bin' && e.op === op; if (is && !inside) out.push(chain(e, op)); for (const c of children(e)) go(c, is); };
  go(root, false); return out;
}
const isLow = op => op === '>' || op === '>=', isHigh = op => op === '<' || op === '<=';
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Aynı anda doğru olamayan iki koşul (AND). */
export function contradiction(a, b) {
  if (a.c.t !== b.c.t) return false;
  const d = cmp(a.c.v, b.c.v);
  if (a.op === '=' && b.op === '=') return d !== 0;
  if (a.c.t === 'str') return false; // metinde sıra harmanlamaya (collation) bağlıdır
  if (a.op === '=' || b.op === '=') { const [q, r, s] = a.op === '=' ? [a, b, d] : [b, a, -d]; return isLow(r.op) ? s < 0 || (s === 0 && r.op === '>') : isHigh(r.op) ? s > 0 || (s === 0 && r.op === '<') : q.op === '=' && r.op === '<>' && s === 0; }
  if (isLow(a.op) && isHigh(b.op)) return d > 0 || (d === 0 && !(a.op === '>=' && b.op === '<='));
  if (isHigh(a.op) && isLow(b.op)) return contradiction(b, a);
  return false;
}
/** a doğru olmayan her satırda b de doğru değil mi? (CASE'te b'ye hiç sıra gelmez) */
export function covers(a, b) {
  if (a.c.t !== b.c.t) return false;
  const d = cmp(a.c.v, b.c.v);
  if (a.op === b.op && d === 0) return true;
  if (a.c.t === 'str') return a.op === '<>' && b.op === '=' && d !== 0;
  if (a.op === '<>') return b.op === '=' ? d !== 0 : b.op === '<>' ? false : b.op === '<' ? d >= 0 : b.op === '<=' ? d > 0 : b.op === '>' ? d <= 0 : d < 0; // b, a'nın dışladığı değeri içermiyor
  if (isLow(a.op) && (isLow(b.op) || b.op === '=')) return d < 0 || (d === 0 && (a.op === '>=' || b.op === '>'));
  if (isHigh(a.op) && (isHigh(b.op) || b.op === '=')) return d > 0 || (d === 0 && (a.op === '<=' || b.op === '<'));
  return false;
}
const partOf = x => {
  if (x.k !== 'fn') return null;
  if (x.u === 'MONTH' || x.u === 'YEAR') return { p: x.u, e: x.args[0] };
  if (/^(DATEPART|DATE_PART|EXTRACT|DATENAME)$/.test(x.u) && x.args.length >= 2) {
    const u = x.args[0], n = String(u.v != null ? u.v : u.parts ? u.parts[0] : ''); const p = MONTH_ARG.test(n) ? 'MONTH' : YEAR_ARG.test(n) ? 'YEAR' : null;
    return p ? { p, e: x.args[1] } : null;
  }
  return null;
};

const sabitDogru = e => !!e && ((e.k === 'lit' && e.lt === 'bool' && e.v === 'TRUE') || (e.k === 'bin' && e.op === '=' && e.l.k === 'lit' && e.r.k === 'lit' && /^(num|str)$/.test(e.l.lt) && e.l.lt === e.r.lt && String(e.l.v) === String(e.r.v)));
// İki kez yazılınca iki kez de aynı değeri veren, içinde sütun olan ifade (RANDOM(), NEXTVAL, kullanıcı işlevi değil)
const KARARLI = /^(UPPER|LOWER|TRIM|LTRIM|RTRIM|CAST|TRY_CAST|CONVERT|COALESCE|ISNULL|IFNULL|NVL|ABS|ROUND|YEAR|MONTH|DAY|DATE|LEFT|RIGHT|SUBSTRING|SUBSTR|LENGTH|LEN|REPLACE)$/;
const kararli = e => { let sutun = false, kotu = false; walk(e, y => { if (y.k === 'col') sutun = true; else if (y.k === 'fn' && !KARARLI.test(y.u)) kotu = true; else if (/^(exists|query|sub|case|param|other)$/.test(y.k)) kotu = true; }); return sutun && !kotu; };

/**
 * ctx: { sel, exprs: [[rol, ifade]], where, hasSources, key: ifade anahtarı, group: düz GROUP BY listesi, snip, src, sql }
 * Dönüş: [{ rule, sev, e, params, fix? }]; fix: [eski, yeni, düğüm]
 */
export function logicFindings(ctx) {
  const { sel, exprs, key, snip, src } = ctx, F = [], push = (rule, sev, e, params, fix) => F.push({ rule, sev, e, params, fix });
  const sablon = ctx.sablon || (() => false); // {{ var('x') }} içeren sabitin değeri bilinmez
  const groupByCol = list => { const m = new Map(); for (const e of list) { const a = atom(e); if (!a || sablon(e)) continue; const k = key(a.col); if (!m.has(k)) m.set(k, []); m.get(k).push({ ...a, e }); } return m; };

  for (const [role, root] of exprs) {
    if (role === 'WHERE' || role === 'JOIN' || role === 'HAVING' || role === 'QUALIFY') {
      // 42. Hiçbir satırın sağlayamayacağı koşul: durum = 'A' AND durum = 'B'
      for (const c of chains(root, 'AND')) for (const as of groupByCol(c).values()) {
        const hit = as.flatMap((a, i) => as.slice(i + 1).map(b => [a, b])).find(([a, b]) => contradiction(a, b));
        if (hit) push('alwaysFalse', 'high', hit[1].e, { a: snip(hit[0].e, 60), b: snip(hit[1].e, 60), col: src(hit[0].col), eq: hit[0].op === '=' && hit[1].op === '=' });
      }
      // 43. Her satırın sağladığı koşul: durum <> 'A' OR durum <> 'B'
      for (const c of chains(root, 'OR')) for (const as of groupByCol(c).values()) {
        const ne = as.filter(a => a.op === '<>'), o = ne.find(b => ne[0].c.t === b.c.t && ne[0].c.v !== b.c.v);
        if (o) push('alwaysTrue', 'high', o.e, { a: snip(ne[0].e, 60), b: snip(o.e, 60), col: src(o.col) });
      }
    }
    // OR 1 = 1: süzgeç tümüyle kapanmış, her satır gelir. AND 1 = 1 (koşul eklemeyi kolaylaştıran kalıp) ve 1 = 0 (yapıyı kopyalama) söylenmez
    if (role === 'WHERE' || role === 'HAVING' || role === 'QUALIFY') walk(root, x => {
      if (x.k !== 'bin' || x.op !== 'OR') return;
      const h = [x.l, x.r].find(e => sabitDogru(e) && !sablon(e)); if (h && !sabitDogru(x.l === h ? x.r : x.l)) push('alwaysTrue', 'high', h, { sabit: true, b: snip(h, 40) });
    });
    if (/^(WHERE|JOIN|HAVING|QUALIFY)$/.test(role) && !(role === 'JOIN' && !(root.k === 'bin' && root.op === 'AND'))) walk(root, x => {
      if (x.k !== 'bin' || !/^(=|<>|!=|<|>)$/.test(x.op) || sablon(x) || x.l.k === 'lit' || !kararli(x.l) || !kararli(x.r)) return;
      if (key(x.l) === key(x.r) && src(x.l).toLowerCase().replace(/\s/g, '') === src(x.r).toLowerCase().replace(/\s/g, '')) push('selfCompare', 'high', x, { expr: snip(x), ne: x.op !== '=' });
    });
    walk(root, x => {
      // 44. Uçları ters BETWEEN: BETWEEN 100 AND 10 hiç satır döndürmez
      if (x.k === 'between' && !sablon(x)) {
        const lo = constOf(x.lo), hi = constOf(x.hi);
        if (lo && hi && lo.t === hi.t && lo.t !== 'str' && cmp(lo.v, hi.v) > 0 && !/\bSYMMETRIC\b/i.test(src(x))) push('emptyRange', 'high', x, { expr: snip(x), not: !!x.not }, [`${src(x.lo)}\u0001${src(x.hi)}`, null, x]);
      }
      if (x.k === 'case') {
        // 45. Sıra gelmeyen WHEN: önceki dal daha geniş
        const seen = [];
        for (const w of x.whens || []) {
          const a = x.operand ? (constOf(w.when) ? { op: '=', c: constOf(w.when), k: 'operand' } : null) : (t => (t ? { ...t, k: key(t.col) } : null))(atom(w.when));
          if (!a || sablon(w.when)) continue;
          const prev = seen.find(p => p.a.k === a.k && covers(p.a, a) && !(ctx.caseSensitive && a.c.t === 'str' && p.a.op === a.op && p.a.c.ham !== a.c.ham)); // 'i' ile 'I' çoğu veritabanında ayrı değerdir
          if (prev) { push('caseUnreachable', prev.w.then && w.then && src(prev.w.then) === src(w.then) ? 'info' : 'high', w.when, { a: snip(prev.w.when, 60), b: snip(w.when, 60), then: w.then ? snip(w.then, 40) : '' }); break; }
          seen.push({ a, w });
        }
      }
      if (x.k === 'fn' && !x.over && x.args && x.args[0]) {
        const c = x.args[0];
        // 46. COUNT(CASE … ELSE 0 END): 0 da bir değerdir, COUNT her satırı sayar
        if ((x.u === 'COUNT' || x.u === 'COUNT_BIG') && !x.distinct && x.args.length === 1 && c.k === 'case' && c.else && [...c.whens.map(w => w.then), c.else].every(v => v && v.k === 'lit' && v.lt !== 'null')) {
          const t = src(x), one = c.else.lt === 'num' && Number(c.else.v) === 0 && c.whens.every(w => w.then.lt === 'num' && Number(w.then.v) === 1);
          push('countElse', 'high', x, { expr: snip(x), els: src(c.else) }, one && /^count(_big)?\s*\(/i.test(t) ? [t, t.replace(/^count(_big)?/i, 'SUM'), x] : null);
        }
        // 47. SUM(DISTINCT tutar): aynı tutardaki iki kayıt bir kez toplanır
        if ((x.u === 'SUM' || x.u === 'AVG') && x.distinct && c.k !== 'lit') push('sumDistinct', 'mid', x, { expr: snip(x), fn: x.u, col: src(c) });
      }
      // 47b. EXISTS (SELECT COUNT(*) …): GROUP BY'sız toplama hep bir satır verir (T-SQL'de belirteçlerden, IF koşulunu da görerek)
      if (x.k === 'exists' && !ctx.tsql && x.query && x.query.body && x.query.body.type === 'select') { const q = x.query.body, a = q.items.length === 1 && q.items[0].expr; if (a && a.k === 'fn' && !a.over && /^(COUNT|SUM|MAX|MIN|AVG)$/.test(a.u) && !(q.groupBy || []).length && !q.having && !(x.query.limit || q.limit)) push('existsAggregate', 'high', x, { fn: a.u, not: false }); }
      // 48. Dıştaki sorguya bağlanmayan EXISTS: ya bütün satırlar gelir ya hiçbiri
      if (x.k === 'exists' && role === 'WHERE' && !(ctx.adim && ctx.adim(x)) && ctx.hasSources && ctx.uncorrelated(x)) push('existsUncorrelated', 'mid', x, { expr: snip(x, 100) });
    });
  }
  // 49. Ay var, yıl yok: 2025 Ocak ile 2026 Ocak aynı satırda toplanır. Tarihi ya da yılı süzen sorguda söylenmez.
  if (sel && ctx.group.length) {
    let month = null, year = false; const all = [...ctx.group, ...sel.items.map(i => i.expr).filter(Boolean)];
    ctx.group.forEach(g => { const p = partOf(g); if (p && p.p === 'MONTH' && p.e) month = month || { g, e: p.e }; });
    all.forEach(e => walk(e, y => { const p = partOf(y); if (p && p.p === 'YEAR') year = true; if (y.k === 'col' && /(^|_)(yil|yıl|year|yr|donem|dönem|period)($|_)/i.test(y.parts[y.parts.length - 1])) year = true; }));
    if (month && !year) {
      const k = month.e.k === 'col' ? key(month.e) : null; let limited = false;
      exprs.filter(([r]) => r !== 'SELECT').forEach(([, e]) => walk(e, y => { if (partOf(y) || (y.k === 'col' && (key(y) === k || /(^|_)(yil|yıl|year|yr|donem|dönem|period)($|_)/i.test(y.parts[y.parts.length - 1])))) limited = true; }));
      if (!limited) push('monthNoYear', 'info', month.g, { expr: snip(month.g), col: src(month.e) });
    }
  }
  return F;
}
