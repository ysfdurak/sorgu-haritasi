// Sorgu Haritası: risk kuralları. Kurallar veriyi görmeden, yalnız sorgunun yapısına bakar;
// bu yüzden bulgular "olabilir" diliyle yazılır. Her kural bir fonksiyondur ve ayrı test edilir.
// Bulgu: { rule, sev: 'high'|'mid'|'info', stmt, line, node, params }
// Metinler i18n.js'deki findingText ile üretilir.
import { TR_FOLD, trFold } from './fold.js';
const fold = x => String(x || '').toLowerCase().replace(TR_FOLD, trFold);
const kendiAdi = (tablo, sutun) => { const t = fold(tablo).split('.').pop().replace(/[\[\]"`]/g, ''), c = fold(sutun); if (c === 'id') return true; const b = c.replace(/_?id$/, ''); return b !== c && b.length >= 3 && t.startsWith(b) && t.length - b.length <= 3; };
// Yazım hatası olabilecek en yakın sütun: kısa adda bir, uzun adda iki harf farkı; yalnız rakamı değişen ad (adres1, adres2) benzer sayılmaz
function yakinAd(ad, adlar) {
  const a = fold(ad); let en = null, k = 9; if (a.length < 4) return null;
  for (const y of new Set(adlar)) { const b = fold(y); if (Math.abs(a.length - b.length) > 2 || a === b || a.endsWith('_' + b) || b.endsWith('_' + a) /* l_comment, comment: önek farkı */ || a.replace(/\d+/g, '') === b.replace(/\d+/g, '')) continue;
    let o = null, p = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (o && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], o[j - 2] + 1); } o = p; p = c; }
    if (p[b.length] < k) { k = p[b.length]; en = y; } }
  return k <= (a.length >= 8 ? 2 : 1) ? en : null;
}
import { walk, classify, AGG, aggLike, toplar, snippet } from './analyze.js';
import { children, subqueries } from './parser.js';
import { rejectsNulls, NUL } from './nulls.js';
import { multipliers, bodyOf, keyByName, uniqueBy } from './fanout.js';
import { logicFindings } from './logic.js';
import { isHatalari } from './is-hatasi.js';
import { tokenize } from './lexer.js';
import { gocKurallari } from './goc.js';
import { kosulNull } from './kosul-null.js';
import { yalinKosul, yildizAc, tekEslesir, adYaz } from './fixes.js';

export const SEV_ORDER = { high: 0, mid: 1, info: 2 };
// Dizini kullanan bir yazımı olan işlevler: tarih aralığı, harf dönüşümü, metnin başı. Ötekilerde (ABS, COALESCE, kullanıcı işlevi) yapılacak iş belli değildir
const ARALIKLI = /^(YEAR|MONTH|DAY|DATE|TO_CHAR|TO_DATE|TRUNC|DATE_TRUNC|EXTRACT|DATE_PART|DATEPART|DATEDIFF|DATE_FORMAT|CONVERT|FORMAT|STRFTIME|LAST_DAY|EOMONTH|DATEADD|DATE_ADD|DATE_SUB|TRUNCATE|UPPER|LOWER|LEFT|SUBSTRING|SUBSTR|TRIM|LTRIM|RTRIM|REPLACE)$/;
// Kayıt başına birim değer: kiralama başına ücret, koli başına ağırlık
const BIRIM = /(^|_)(rate|(unit_?)?price|birim_?fiyat|weight|agirlik|ağırlık)$|(Rate|UnitPrice|Weight|BirimFiyat)$/;
const COMP = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);
const DATE_ONLY_NAME = /^(_?partitiondate|_table_suffix|gun|day|date|tarih_gun|is_gunu)$|_(gun|day|date_only)$/i;
const TIME_NAME = /zaman|saat|time|_at$|^ts$|_ts$|datetime|stamp|olusturma|guncelleme|created|updated|modified|kayit/i;

export function conjuncts(e) {
  if (!e) return [];
  if (e.k === 'bin' && e.op === 'AND') return [...conjuncts(e.l), ...conjuncts(e.r)];
  return [e];
}
// İfadenin (alt sorgulara inmeden) başvurduğu kaynaklar
function srcsOf(e) {
  const out = new Set();
  walk(e, x => { if (x.k === 'col' && x.ref) { if (x.ref.src && !x.ref.outer) out.add(x.ref.src); if (x.ref.srcs && !x.ref.outer) x.ref.srcs.forEach(s => out.add(s)); } });
  return out;
}
function colsOf(e, skipAgg) {
  const out = [];
  const go = (x) => {
    if (!x) return;
    if (skipAgg && x.k === 'fn' && (x.over || AGG.has(x.u))) return;
    if (x.k === 'col') { out.push(x); return; }
    for (const c of children(x)) go(c);
  };
  go(e); return out;
}
const nullLit = e => e && e.k === 'lit' && e.lt === 'null';
const hasCols = e => colsOf(e).length > 0;

// --- 0.4.0 yardımcıları ---
const INT_TYPE = /^(tiny|small|big)?int(eger)?\b|^int[248]?$|^bit$|^(small)?serial$|^bigserial$|^int64$/i;
const TEXT_TYPE = /char|text|string|clob/i;
const family = t => /char|text|string|clob/i.test(t) ? 'text' : /int|numeric|decimal|number|money|float|real|double|bit|serial/i.test(t) ? 'num' : /date|time/i.test(t) ? 'date' : /uniqueidentifier|uuid/i.test(t) ? 'uuid' : null;

const COUNT_FNS = new Set(['COUNT', 'COUNT_BIG', 'COUNTIF']);
// Saat dilimi taşımayan tarih türleri: YEAR(x) = 2026 ile aralık koşulu aynı satırları seçer
const PLAIN_DATE = /^(date|datetime|datetime2|smalldatetime)$/i;
const isIntLit = e => e && e.k === 'lit' && e.lt === 'num' && /^-?\d+$/.test(String(e.v));
const isStrLit = e => e && e.k === 'lit' && e.lt === 'str';
// Her zaman tamsayı dönen ifade (tür bilinmeden): COUNT, tamsayı sabiti, SUM(CASE … THEN 1 ELSE 0 END), SIGN, LEN…
// (LEN(metin) - LEN(REPLACE(metin, parça, ''))) / LEN(parça): parçanın kaç kez geçtiği; bölüm hep tam çıkar
const metinSay = x => x.r.k === 'fn' && /^(LEN|LENGTH|DATALENGTH|CHAR_LENGTH)$/.test(x.r.u) && (() => { let v = false; walk(x.l, y => { if (y.k === 'fn' && y.u === 'REPLACE') v = true; }); return v; })();
function intLike(e, colType) {
  if (!e) return false;
  if (isIntLit(e)) return true;
  if (e.k === 'fn' && COUNT_FNS.has(e.u) && !e.over) return true;
  if (e.k === 'fn' && ['LEN', 'DATALENGTH', 'CHARINDEX', 'DATEDIFF', 'DAY', 'MONTH', 'YEAR', 'DATEPART', 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE'].includes(e.u)) return true;
  if (e.k === 'fn' && (e.u === 'SUM' || e.u === 'MAX' || e.u === 'MIN') && e.args[0]) return intLike(e.args[0], colType);
  if (e.k === 'case') { const outs = [...(e.whens || []).map(w => w.then), e.else].filter(Boolean); return outs.length > 0 && outs.every(o => intLike(o, colType)); }
  if (e.k === 'bin' && ['+', '-', '*', '%'].includes(e.op)) return intLike(e.l, colType) && intLike(e.r, colType);
  if (e.k === 'col' && colType) { const t = colType(e); return !!t && INT_TYPE.test(t); }
  return false;
}
// Paydayı sıfırdan koruyan yazımlar
function zeroSafe(e) {
  if (!e) return true;
  if (e.k === 'lit') return !(e.lt === 'num' && Number(e.v) === 0);
  if (e.k === 'fn' && (e.u === 'NULLIF' || e.u === 'GREATEST' || e.u === 'SAFE_DIVIDE')) return true;
  if (e.k === 'fn' && (e.u === 'COALESCE' || e.u === 'ISNULL' || e.u === 'NVL' || e.u === 'IFNULL') && e.args.some(a => a.k === 'fn' && a.u === 'NULLIF')) return true;
  if (e.k === 'param') return true; // parametre: kullanıcı sorumluluğu
  return false;
}

// Blokları her soruda baştan taramamak için: düğüm → onu besleyen bloklar, düğüm → onu okuyan bloklar, SELECT → bloğu
const BLOKLAR = new WeakMap();
function blokDizini(res) {
  let d = BLOKLAR.get(res); if (d) return d;
  d = { besleyen: new Map(), okuyan: new Map(), sel: new Map() }; const koy = (m, k, b) => { const l = m.get(k); if (!l) m.set(k, [b]); else if (l[l.length - 1] !== b) l.push(b); };
  for (const b of res.blocks) { koy(d.besleyen, b.consumer, b); if (b.sel && !d.sel.has(b.sel)) d.sel.set(b.sel, b); for (const s of b.scope.sources) koy(d.okuyan, s.node.id, b); }
  BLOKLAR.set(res, d); return d;
}
export function runRules(res) {
  const hamSablon = !!(res.raw && /\{%-?\s*raw/.test(res.raw)); // bir kez: ifade başına bütün metni taramak 3 MB'lık betikte 5 saniye sürüyordu
  const F = [];
  const pos = new Map(); // bulgu → metindeki konumu (yalnız ayıklama için; çıktıya girmez)
  const disMetin = new WeakSet(); // bulgu dış metnin kendisinden (dinamik SQL'in içinden değil)
  const add = (rule, sev, at, params = {}) => { const f = { rule, sev, stmt: at.stmt, line: at.line, node: at.node, params }; pos.set(f, at.s); if (at.dis) disMetin.add(f); F.push(f); };
  const sql = res.sql;
  // Şablonda ({{ var('x') }}) değeri bilinmeyen yere NULL konur; dosyada NULL yazmıyorsa kural NULL demez
  const kaynak = e => (res.jinja && res.raw && e.s != null ? res.raw.slice(e.s, e.end) : null);
  const sablonlu = e => /\{%|\{\{(?!-?\s*(?:ref|source|var)\s*\()/.test(kaynak(e) || '');
  const readOk = st => !res.issues.some(i => ['unexpected', 'expected', 'unsupported'].includes(i.code) && i.line >= st.line && i.line <= st.line + sql.slice(st.s, st.end).split('\n').length - 1);
  const isNullLit = e => nullLit(e) && (kaynak(e) == null || /^null$/i.test(kaynak(e).trim()));
  const snip = (e, m = 120) => snippet(sql, e, m);
  const name = s => s.alias ? (s.alias.toLowerCase().replace(TR_FOLD, trFold) === String(s.name).toLowerCase().replace(TR_FOLD, trFold).split('.').pop() ? s.name : `${s.alias} (${s.name})`) : s.name;
  const dialect = res.dialect;
  // 0.4.0: düzeltme önerisi; metin sorgunun kendisinden kesilir. 0.8.0: safe yalnız sonucu değiştirmediği bilinen yazımlarda
  // verilir ve yalnız onlar SQL'e uygulanır (applyFixes). Ötekiler (= NULL → IS NULL, COUNT(x) → COUNT(*), parantez…)
  // sonucu bilerek değiştirir: metin olarak gösterilir, kararı kullanıcı verir. at: metindeki yeri.
  const src = e => (e && e.s != null && e.end != null ? sql.slice(e.s, e.end) : '');
  const fx = (params, from, to, node, safe = false) => (from && to && from !== to && from.length < 600 ? { ...params, fix: { from, to, safe, at: node && node.s != null ? [node.s] : [] } } : params);
  // 0.14.0: metinden parça çıkaran öneri (kullanılmayan CTE, gereksiz DISTINCT…). Şablondan gelen sorguda konum güvenilmez, önerilmez
  const sil = (params, a, z, safe) => (res.jinja || a == null || z == null || z <= a || z - a > 6000 ? params : { ...params, fix: { from: sql.slice(a, z), to: '', del: true, metin: true, safe, at: [a] } });
  const yaz = (params, a, z, to, safe) => (res.jinja || a == null || z == null || !to || z - a > 1500 ? params : { ...params, fix: { from: sql.slice(a, z), to, metin: true, safe, at: [a] } });
  const nz = dialect === 'tsql' ? 'ISNULL' : dialect === 'mysql' || dialect === 'bigquery' || dialect === 'sqlite' ? 'IFNULL' : dialect === 'oracle' ? 'NVL' : 'COALESCE';
  const replaceIn = (outer, parts) => { let t = src(outer); const base = outer.s; for (const [e, rep] of [...parts].sort((a, b) => b[0].s - a[0].s)) { if (e.s == null || e.end == null) return null; t = t.slice(0, e.s - base) + rep + t.slice(e.end - base); } return t; };
  // 0.5.0: kontrol sorgusu. Kurallar veriyi görmez; kullanıcı bu küçük sorguyu kendi veritabanında çalıştırıp
  // bulgunun gerçekten kaç satırı etkilediğini görür. Metin sorgunun kendi parçalarından kurulur.
  const chk = (params, q) => (q && q.length < 2000 ? { ...params, check: q } : params);
  const fromText = (sel) => { if (!sel || !sel.from || !sel.from.length) return null; const a = sel.from[0], z = sel.from[sel.from.length - 1]; return a.s != null && z.end != null ? sql.slice(a.s, z.end) : null; };
  const srcRef = s => s && s.kind === 'table' ? (s.alias && s.alias !== String(s.name).split('.').pop() ? `${s.name} ${s.alias}` : s.name) : null;
  const onText = e => e.k === 'bin' && e.op === 'OR' && !e.paren ? `(${src(e)})` : src(e);
  const nextDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); if (!m) return null; const x = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1)); return x.getUTCFullYear() > 9999 ? null : x.toISOString().slice(0, 10); /* 10000-01-01 diye bir tarih yok */ };

  // İfadenin yapısal anahtarı: takma ad ve boşluk farkını eler, metin sabitlerine dokunmaz (GROUP BY eşleştirmesi)
  const exprKey = (e) => {
    if (!e) return '';
    if (e.k === 'col') return e.ref && e.ref.keys && e.ref.keys.length === 1 ? 'k:' + e.ref.keys[0] : 't:' + e.parts.join('.').toLowerCase().replace(TR_FOLD, trFold);
    if (e.s == null) return '';
    if (e.k === 'cast' && (e.fn === '::' || e.fn === 'CAST')) return `cast(${exprKey(e.e)} as ${String(e.type).toLowerCase().replace(/\s+/g, '')})`;
    if (e.k === 'lit') return e.paren ? src(e).replace(/^[(\s]+|[)\s]+$/g, '') : src(e);
    let t = '', p = e.s;
    const clean = x => x.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').toLowerCase().replace(TR_FOLD, trFold).replace(/[\s\[\]"`]/g, '');
    for (const c of children(e).filter(c => c.s != null).sort((x, y) => x.s - y.s)) { if (c.s < p) continue; t += clean(sql.slice(p, c.s)) + '{' + exprKey(c) + '}'; p = c.end; }
    t += clean(sql.slice(p, e.end));
    while (e.paren && wraps(t)) t = t.slice(1, -1);
    return t;
  };
  // NOT IN (SELECT a FROM t WHERE …) → alt sorguya "a IS NOT NULL" eklenir. Sonucu değiştirir (boş dönen sorgu satır döndürür): yalnız gösterilir
  const bosElenir = x => {
    const p = { cond: snip(x, 100) }, q = x.query, g = q.body, it = g && g.items && g.items.length === 1 ? g.items[0] : null;
    if (!it || !it.expr || it.expr.k !== 'col' || q.ctes.length || q.limit || (q.orderBy || []).length || g.distinctOn || g.groupBy.length || g.having || g.qualify || g.hier || g.top || !g.from.length) return p;
    const son = g.where ? g.where.end : g.from[g.from.length - 1].end, ek = `${src(it.expr)} IS NOT NULL`; if (son == null || x.s == null || son > x.end) return p;
    const bas = g.where && g.where.k === 'bin' && g.where.op === 'OR' && !g.where.paren ? sql.slice(x.s, g.where.s) + `(${src(g.where)})` : sql.slice(x.s, son);
    return fx(p, src(x), `${bas} ${g.where ? 'AND' : 'WHERE'} ${ek}${sql.slice(son, x.end)}`, x);
  };
  const disariCikmaz = b => { const o = blokDizini(res).okuyan.get(b.consumer) || []; return o.length > 0 && o.every(x => x.sel && !x.sel.items.some(it => it.star)); };
  // ClickHouse desteklenen lehçe değildir: GROUP BY'ı başka kurala bağlıdır (takma ad, …State işlevleri, ANY)
  const clickhouse = /\b(?:toStartOf\w+|LowCardinality|MergeTree|\w+SimpleState|ARRAY\s+JOIN|DateTime64|countIf\s*\(|uniqExact\s*\()\b|\bcount\s*\(\s*\)|\bany\s*\(\s*\w+\s*\)\s+AS\b/.test(sql);
  const wraps = t => { if (t[0] !== '(' || t[t.length - 1] !== ')') return false; let d = 0; for (let i = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && --d === 0) return i === t.length - 1; } return false; };
  const flatGroup = gs => (gs || []).flatMap(g => g.k === 'row' || g.k === 'other' ? flatGroup(g.items) : g.k === 'fn' && /^(ROLLUP|CUBE|SETS|GROUPING SETS)$/.test(g.u) ? flatGroup(g.args) : [g]);
  const itemName = it => it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : '');
  const blockOfSel = body => blokDizini(res).sel.get(body);
  const fromSchema = s => s.kind === 'table' && s.node.inUserSchema;
  // Sütun kesin NOT NULL mı? Yalnız doğrudan tablodan gelen ve dış join'in boş tarafında olmayan sütun için söylenir
  const provenNotNull = (c, blk) => {
    if (!c || c.k !== 'col' || !c.ref || !c.ref.src || c.ref.srcs || c.ref.outer || c.ref.src.kind !== 'table' || !blk) return false;
    const s = c.ref.src, all = [...blk.joins, ...(blk.plusJoins || [])];
    if (all.some(j => (/^(LEFT|FULL|OUTER APPLY)$/.test(j.kind) && j.right.includes(s)) || (/^(RIGHT|FULL)$/.test(j.kind) && j.left.includes(s)))) return false;
    return !!res.colNullable && res.colNullable(c) === false;
  };
  // EXISTS'in içi dıştaki hiçbir sütunu anmıyor mu? Tablo adı yazılmamış sütun şemasız çözülemez, o zaman söylenmez.
  const ororta = x => { const a = sql.slice(Math.max(0, x.s - 30), x.s), z = sql.slice(x.end || x.s, (x.end || x.s) + 12); return /\bOR\s*(?:NOT\s*)?\(?\s*(?:NOT\s*)?$/i.test(a) || /^\s*\)?\s*OR\b/i.test(z); };
  const uncorrelated = x => {
    const q = x.query; if (!q || q.s == null || !q.body || !q.body.items || !q.body.from || !q.body.from.length || (q.ctes || []).length) return false;
    if (/^\s*@/.test(src(q.body.from[0]))) return false; // EXISTS (SELECT 1 FROM @liste): tablo değişkeni bilerek açma/kapama olarak kullanılır
    if (!q.body.where && q.body.from.length === 1 && (/^\s*\[?#/.test(src(q.body.from[0])) || ororta(x))) return false; // EXISTS (SELECT 1 FROM #secilen), NOT EXISTS (SELECT 1 FROM secilen) OR …: "liste dolu mu" diye bakar
    const inner = res.blocks.filter(o => o.sel && o.sel.s != null && o.sel.s >= q.s && o.sel.end <= q.end);
    if (!inner.some(o => o.sel === q.body)) return false;
    // … WHERE havuz = p_havuz AND NOT EXISTS (SELECT 1 FROM d WHERE d.havuz = p_havuz): iki sorguyu aynı parametre bağlar
    { const ic = src(q) || '', par = new Set((ic.match(/[:@$]\w+|\b[pv]_\w+|(?<![\w.])_[a-z]\w*/g) || []).map(z => z.toLowerCase())); if (par.size) { const dis = sql.slice(Math.max(0, x.s - 600), x.s).split(';').pop().toLowerCase(); if ([...par].some(z => dis.includes(z))) return false; } }
    let free = true;
    const see = e => walk(e, c => {
      if (c.k === 'exists' || c.k === 'in' && c.query || c.k === 'sub' || c.k === 'query') return;
      if (c.k === 'fn' && String(c.name).includes('.')) free = false; // c.n.value(…): sütunun kendi yöntemi dıştaki tabloya bağlı olabilir
      if (c.k === 'col' && (!c.ref || c.ref.outer || c.ref.srcs || c.ref.unresolved || (c.parts.length === 1 && !(c.ref.src && fromSchema(c.ref.src))))) free = false;
    });
    for (const o of inner) { [o.sel.where, o.sel.having, ...o.sel.groupBy, ...o.joins.map(j => j.on)].forEach(e => e && see(e)); if (o !== inner.find(i => i.sel === q.body)) free = false; if (o.scope.sources.some(z => z.kind === 'func')) free = false; }
    return free;
  };
  // Önem, sonuca etkisine göredir: yüksek yanlış sonuç ya da hata, orta yanlış sonuç olasılığı, bilgi yavaşlık ve alışkanlık.
  // Yavaşlık yalnız şemada o sütunla başlayan bir anahtar varsa orta olur: kullanılmayan dizin bilinir
  const dizinli = e => { let v = false; if (e && res.dizinli) walk(e, c => { if (!v && c.k === 'col' && res.dizinli(c)) v = true; }); return v; };
  // Lehçe yalnız varsayılan olarak SQL Server sayıldı: metinde ona özgü iz yok ya da onda bulunmayan yazım var. Türe bağlı hükümler verilmez
  const belirsiz = !!res.tahmin && dialect === 'tsql' && (!(res.projeTsql || (res.detected && res.detected.scores && res.detected.scores.tsql > 0)) || /\bLIMIT\s+\d|\bJOIN\b[^;]{1,80}?\bUSING\s*\(|\bDOUBLE\b(?!\s+PRECISION)|\bBOOLEAN\b|\bAS\s+STRING\b|\bCREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b|^\s*#\s*[\w(]|\bEXECUTE\s+IMMEDIATE\b|\bEND\s+(?:IF|LOOP)\s*;|::\w/im.test(sql) || !!res.jinja);
  // Arka arkaya birçok tabloyu boşaltan betik (deneme verisini temizleme): bilerek yazılır
  const bosaltilan = new Set(res.blocks.filter(b => b.dml && /^DELETE$/i.test(b.dml.kind) && !b.dml.where && !b.joins.length).map(b => b.consumer)).size;
  const unchecked = new Set(); // çift sayımı şemasız denetlenemeyen ifadeler
  // Eşleşmeyeni bilerek eleyen yazımlar: NOT x.id IS NULL, HAVING COUNT(x.id) >= 1 ya da SUM(x.n) > 0, COALESCE(x.n, 0) > 1
  const sifirUstu = (op, v) => v && v.k === 'lit' && v.lt === 'num' && ((op === '>' && Number(v.v) >= 0) || (op === '>=' && Number(v.v) >= 1));
  const sifirli = e => !!e && ((e.k === 'fn' && /^(COALESCE|ISNULL|IFNULL|NVL)$/.test(e.u) && e.args.some(a => a.k === 'lit' && Number(a.v) === 0)) || (e.k === 'fn' && /^(COUNT|COUNT_BIG|SUM)$/.test(e.u) && !e.over) || (e.k === 'bin' && e.op === '+' && sifirli(e.l) && sifirli(e.r)));
  const bilerek = c => { if (!c) return false; if (c.k === 'un' && c.op === 'NOT') return !!(c.e && c.e.k === 'is' && c.e.what === 'NULL' && !c.e.not); return c.k === 'bin' && ((sifirli(c.l) && sifirUstu(c.op, c.r)) || (c.op === 'AND' && bilerek(c.l) && bilerek(c.r))); };
  // Alt sorguda WHERE i.id = id: i bu sorgunun kendi tablosuysa çıplak ad da önce buraya bağlanır. Aynı adlı parametre ya da değişken varsa söylenmez
  const icteki = b => b.dml || (b.role === 'top' && !b.outer && !['alt sorgu', 'EXISTS'].includes((res.nodes.get(b.consumer) || {}).subRole)) ? null : (q, y) => !!(q.ref && q.ref.src && !q.ref.outer && b.scope.sources.includes(q.ref.src) && !(y.ref && y.ref.degisken) /* i.id yazılabildiğine göre sütun içteki tabloda var ve çıplak ad ona bağlanır */ && !((m => m && new RegExp('(?<![@\\w])' + y.parts[0].replace(/[^\w]/g, '\\$&') + '\\s+(?:IN\\b|OUT\\b|INOUT\\b|(?:var)?char|varchar2|number|int|integer|bigint|uuid|text|date|timestamp|numeric|%TYPE)', 'i').test(m))(dialect === 'tsql' ? (/\b(?:PROCEDURE|FUNCTION|PROC)\b[^]*?\b(?:BEGIN|AS|IS)\b/i.exec(sql) || [''])[0] : /\b(?:FUNCTION|PROCEDURE|DECLARE|PACKAGE)\b/i.test(sql) ? sql : '')));
  const outerLoss = new Map(); // blok → [bulgu]
  const atlanan = b => b.ikinci || (b.sel && b.sel.sentetik); // başka ifadede de çözülen adım ya da RETURNING için kurulan gövde
  for (const b of res.blocks) if ((b.sel || b.dml) && !atlanan(b)) { const l = outerJoinLoss(res, b, dialect, sablonlu).filter(h => ![...h.j.left, ...h.j.right].every(x => isSingleRow(res, x))); /* iki yan da tek satırlık toplam: boş satır oluşmaz */ if (l.length) outerLoss.set(b, l); }

  for (const b of res.blocks) {
    if (atlanan(b)) continue;
    const sel = b.sel;
    const at = { stmt: b.stmt, line: b.line, s: b.s, node: b.consumer };
    const node = res.nodes.get(b.consumer);
    const exprs = [];
    if (sel) {
      sel.items.forEach(it => it.expr && exprs.push(['SELECT', it.expr]));
      if (sel.where) exprs.push(['WHERE', sel.where]);
      if (sel.having) exprs.push(['HAVING', sel.having]);
      if (sel.qualify) exprs.push(['QUALIFY', sel.qualify]);
    } else if (b.dml) {
      if (b.dml.where) exprs.push(['WHERE', b.dml.where]);
      (b.dml.sets || []).forEach(s => exprs.push(['SET', s.e]));
    }
    b.joins.forEach(j => j.on && exprs.push(['JOIN', j.on]));
    const where = sel ? sel.where : b.dml ? b.dml.where : null;

    // 42-49. Kendi içinde çelişen ya da sessizce yanlış sayan mantık (logic.js)
    // Aynı tablonun iki kopyası (n1, n2) ayrı satırdır: sütun, tabloyla değil sorgudaki kopyasıyla eşlenir
    const copy = e => colsOf(e).map(c => (c.ref && c.ref.src ? b.scope.sources.indexOf(c.ref.src) : '?') + (c.ref && c.ref.field ? '.' + c.ref.field.toLowerCase() : '')).join(',') + '|' + exprKey(e);
    for (const f of logicFindings({ adim: x => { const g = x.query && x.query.body, o = g && !g.where && g.from && g.from.length === 1 && res.blocks.find(z => z.sel === g); return !!(o && o.scope.sources.length === 1 && o.scope.sources[0].kind === 'cte'); }, tsql: dialect === 'tsql', sel, exprs, key: copy, snip, src, group: sel ? flatGroup(sel.groupBy) : [], hasSources: b.scope.sources.length > 0, ic: icteki(b), uncorrelated: x => !/\{%|\{\{(?!-?\s*(?:ref|source)\s*\()/.test(kaynak(x) || '') && uncorrelated(x), caseSensitive: !['tsql', 'mysql'].includes(dialect), sablon: e => (kaynak(e) || '').includes('{{') })) {
      let params = f.params;
      if (f.rule === 'emptyRange' && !f.params.not) { const [lo, hi] = f.fix[0].split('\u0001'), t = src(f.e), n = replaceIn(f.e, [[f.e.lo, hi], [f.e.hi, lo]]); if (n) params = fx(params, t, n, f.e); }
      else if (f.fix && f.fix[1]) params = fx(params, f.fix[0], f.fix[1], f.fix[2]);
      add(f.rule, f.sev, { ...at, line: f.e.line || b.line, s: f.e.s ?? b.s }, params);
    }
    // 20b. Parantezsiz AND … OR … AND: a AND b AND c = 1 OR c = 2 AND e. OR'un öteki yanı a ve b'yi atlar
    const kolSut = L => { const S = new Set(); for (const z of L) walk(z, c => { if (c.k === 'col') S.add(c.parts[c.parts.length - 1].toLowerCase()); else if (c.k === 'param') S.add(src(c).toLowerCase()); }); return S; };
    const esitlik = c => (c.k === 'bin' && (c.op === '=' || c.op === 'LIKE') && !c.not) || (c.k === 'in' && !c.not);
    const veKol = z => (z.k === 'bin' && z.op === 'AND' ? [...(z.l.paren ? [z.l] : veKol(z.l)), ...(z.r.paren ? [z.r] : veKol(z.r))] : [z]), veMi = z => z.k === 'bin' && z.op === 'AND', bagVar = L => L.some(c => c.k === 'bin' && c.op === '=' && c.l.k === 'col' && c.r.k === 'col' && c.l.ref && c.r.ref && c.l.ref.src && c.r.ref.src && c.l.ref.src !== c.r.ref.src);
    for (const [rol, kok] of exprs) {
      if (!/^(WHERE|JOIN|HAVING)$/.test(rol) || sablonlu(kok)) continue;
      const gez = (x, ust) => {
        if (x.k === 'bin' && x.op === 'OR' && !(ust && ust.k === 'bin' && ust.op === 'OR' && !x.paren)) {
          const kol = []; const or = z => { if (z.k === 'bin' && z.op === 'OR' && (z === x || !z.paren)) { if (z !== x) z.zincirIci = true; or(z.l); or(z.r); } else kol.push(z); }; or(x);
          const par = kol.map(z => !!z.paren && veMi(z)), K = kol.map(z => (z.paren && !veMi(z) ? [z] : veKol(z))), enDis = x === kok, icOr = K.some(L => L.length > 1 && L.some(c => c.paren && c.k === 'bin' && c.op === 'OR')); let neden = null;
          for (let i = 0; i + 1 < K.length && !neden; i++) {
            const [L, Z] = [K[i], K[i + 1]]; if (par[i] || L.length + Z.length < 3 || (par[i + 1] && L.length < 2)) continue; // ilk kol parantezli yazılmış: ayrım bilerek
            const l = kolSut(L), z = kolSut(Z), a = kolSut([L[L.length - 1]]), c = kolSut([Z[0]]), disL = [...kolSut(L.slice(0, -1))].filter(k => !z.has(k)), disZ = [...kolSut(Z.slice(1))].filter(k => !l.has(k));
            if (par[i + 1] && L[L.length - 1].paren && veMi(L[L.length - 1])) neden = [L, Z, 'grup']; // p AND (a AND b) OR (c AND d): iki parantez bir seçenek çifti
            else if ([...a].some(k => c.has(k)) && (L.length > 1 ? !L.every(c => c.k === 'is' && c.what === 'NULL') : K.length === 2 && esitlik(L[0]) && esitlik(Z[0])) /* x = 1 OR x <> 1 AND …, x = :p OR :p IS NULL AND …: birbirini tamamlayan iki durum, bilerek */ && (L.length > 1 ? disL.length : true) && (Z.length > 1 && !par[i + 1] ? disZ.length : true) && disL.length + disZ.length) neden = [L, Z, 'ortak'];
            else if (enDis && !icOr && !par[i + 1] && rol !== 'HAVING' && bagVar(L) !== bagVar(Z)) neden = [L, Z, 'bag']; // bir kolda tabloları bağlayan eşitlik var, ötekinde yok
            else if (enDis && !icOr && !par[i + 1] && L.length >= 3 && Z.length === 1) neden = [L, Z, 'tek'];
          }
          if (neden) { const [L, Z, tur] = neden, ilk = L[L.length - 1]; add('andOrPrecedence', 'mid', { ...at, line: ilk.line || x.line || b.line, s: ilk.s ?? x.s }, (p => (K.length === 2 && tur !== 'grup' && !par[1] ? fx(p, src(x), (m => (x.paren && /^\(/.test(src(x)) ? `(${m})` : m))([...L.slice(0, -1).map(src), `(${src(ilk)} OR ${src(Z[0])})`, ...Z.slice(1).map(src)].join(' AND ')), x) : p))({ expr: L.length > 1 ? `${snip(ilk, 50)} OR ${snip(Z[0], 50)}` : snip(x, 110), tur: L.length > 1 ? tur : null, atlanan: snip(L.length > 1 ? L[0] : Z[Z.length - 1], 60) })); x.onceliksiz = true; }
        }
        if (x.k === 'bin' && (x.op === 'OR' || x.op === 'AND')) { gez(x.l, x); gez(x.r, x); }
      };
      gez(kok, null);
    }
    const okundu = x => { const st = res.statements[x.stmt]; return !st || !res.issues.some(i => (i.code === 'unexpected' || i.code === 'expected') && x.sel && i.line >= x.sel.line && i.line <= x.sel.line + sql.slice(x.sel.s, x.sel.end).split('\n').length); };
    const uretilen = s => s.kind === 'func' || s.kind === 'values';
    // Tablodan sabitle seçilen satır (p.ad = 'compatible'): çoğunlukla tek satırlık bilgi araması; kesin söylenemez, bilgi düzeyinde kalır
    // Kaynaktan tek satır aranıyor: sabitle eşitlenen sütun onun anahtarı ya da adı (ayar.ad = 'KDV', kur.id = @id; koda gömülü m.id = 5 sayılmaz) ya da "güncel satır" bayrağıdır.
    // Durum, yıl, tür gibi sütunlar sayılmaz: FROM siparis s, musteri m WHERE s.durum = 'A' unutulmuş birleştirmedir.
    const adSutunu = /^(id|ad|ad[iı]|kod|kodu|name|code|key|slug|isim|param\w*|setting\w*|config\w*)$|(^|_)(name|ad[iı])$/i, guncel = /guncel|current|latest|^son(_|$)/i;
    // GROUP BY'lı ara adım, bütün grup sütunları sabitlenmişse tek satırdır: LEFT JOIN sayfa_sayisi m ON m.cihaz = 'mobil'
    const sabitli = (s, cs) => cs.flatMap(c => c && c.k === 'bin' && c.op === '=' && !c.not ? [[c.l, c.r], [c.r, c.l]] : []).filter(([x, y]) => x && y && x.k === 'col' && x.ref && x.ref.src === s && (y.k === 'lit' || y.k === 'param')).map(p => p[0]);
    const grupTek = (s, cs) => { const l = s.kind !== 'table' ? sabitli(s, cs) : []; const u = l.length ? uniqueBy(res, s, l, (blk, e) => exprKey(e)) : null; return !!u && u.one; };
    const tekSatirAranan = (s, cs) => grupTek(s, cs) || cs.some(c => c && c.k === 'bin' && c.op === '=' && !c.not && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x && y && x.k === 'col' && x.ref && x.ref.src === s && (y.k === 'param' || (y.k === 'lit' && !/id$/i.test(x.parts[x.parts.length - 1]))) && ((y.k === 'lit' && y.lt === 'str' && /^[a-zğüşıöç]+[-_]?\d{3,}$/i.test(String(y.v))) /* 'SV014': tek kaydı seçen kod */ || adSutunu.test(x.parts[x.parts.length - 1]) || guncel.test(x.parts[x.parts.length - 1]) || keyByName(res, s, x) || (s.node.schemaKeys || []).some(k => k.cols.length === 1 && k.cols[0] === String(x.parts[x.parts.length - 1]).toLowerCase())))) || cs.some(c => c && c.k === 'col' && c.ref && c.ref.src === s && guncel.test(c.parts[c.parts.length - 1])); // … ya da ON kur.guncel_mi
    const low = x => String(x).toLowerCase().replace(TR_FOLD, trFold);
    const hepDogru = e => (e.k === 'lit' && e.lt === 'bool' && e.v === 'TRUE') || (e.k === 'bin' && e.op === '=' && e.l.k === 'lit' && e.r.k === 'lit' && e.l.v === e.r.v); // ON TRUE, ON 1 = 1: çapraz birleşim bilerek yazılmış
    const hicDogru = e => e.k === 'bin' && e.op === '=' && e.l.k === 'lit' && e.r.k === 'lit' && e.l.v !== e.r.v; // ON 1 = 0
    const sayac = !!sel && sel.items.length > 0 && sel.items.every(it => it.expr && !colsOf(it.expr).length || (it.expr && it.expr.k === 'fn' && it.expr.over)); // SELECT 1 FROM E1 a, E1 b: satır üretme kalıbı
    // İki sütun karşılaştırılıyor ama yanlış tablodan: ON x.id = p.id yazılmış, bağlanan tablo q. Yalnız sabitle karşılaştıran dış join bilerek yazılmış olabilir
    const yanlisTablo = on => conjuncts(on).some(c => c.k === 'bin' && c.op === '=' && c.l.k === 'col' && c.r.k === 'col');
    // ON k.kavram_id = 4004823, WHERE v.sozluk_id = 'LOINC': tablonun kendi anahtarı sabit bir değere eşit, tek kayıt alınıyor. Yanlış yazılmış bağ da olabilir (kesin değil).
    // Başka bir tablonun kimliği (sirket_id = 1) sayılmaz: o satırlar çoktur
    // JOIN sozluk v ON v.sozluk_id = 'LOINC', JOIN nesne o ON o.object_id = @object_id: tablonun tek kaydı seçilmiş, bilerek her satıra eklenir
    const kimligiSabit = (s, cs) => (s.kind === 'table' || s.kind === 'cte') && cs.some(c => c && c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => { if (!(x.k === 'col' && x.ref && x.ref.src === s)) return false; const n = x.parts[x.parts.length - 1]; return y.k === 'param' ? isIdCol(x) && low(src(y).replace(/^[@:$]+/, '')) === low(n) : y.k === 'lit' && y.lt === 'str' && s.kind === 'table' && /id$/i.test(n) && keyByName(res, s, x); }));
    const kendiKimligi = (s, cs) => s.kind === 'table' && cs.some(c => c && c.k === 'bin' && c.op === '=' && !c.not && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x && y && x.k === 'col' && x.ref && x.ref.src === s && isIdCol(x) && (y.k === 'lit' || y.k === 'param') && keyByName(res, s, x)));
    // Bağ, koşulun içindeki alt sorguda da kurulabilir: WHERE EXISTS (SELECT 1 WHERE yetkili(b.yetki, k.no))
    const derinSrcs = c => { const out = srcsOf(c); if (subqueries(c).length && c.s != null) { const t = src(c) || ''; for (const s of b.scope.sources) { const ad = s.alias || s.name; if (ad && new RegExp('(^|[^\\w.])' + String(ad).replace(/[^\w]/g, '\\$&') + '\\s*\\.', 'i').test(t)) out.add(s); } } return out; };
    // #Olcum o JOIN #Olcum t ON t.tur = 0: aynı tablo ikinci kez, yalnız sabitle süzülerek eklenmiş. Çoğunlukla her satırın yanına toplam satırı konur; kesin yanlış denmez
    const kendiOzeti = j => j.right.length === 1 && j.right[0].kind === 'table' && j.left.some(l => l.kind === 'table' && low(l.name) === low(j.right[0].name)) && conjuncts(j.on).every(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => plainCol(x) && x.ref.src === j.right[0] && (y.k === 'lit' || y.k === 'param')));
    // 1a. Koşulu iki tarafı bağlamayan join
    for (const j of b.joins) {
      if (!['INNER', 'LEFT', 'RIGHT', 'FULL'].includes(j.kind) || j.natural || j.using) continue;
      // ON t.a = t.b: eşitliğin iki yanı da aynı tablo. Tek koşul buysa katalog tablosunda da, bağ başka yerde kurulmuş olsa da yazım hatasıdır
      const tekYan = j.on && !sablonlu(j.on) && (c => c.length === 1 && c[0].k === 'bin' && c[0].op === '=' && plainCol(c[0].l) && plainCol(c[0].r) && c[0].l.ref.src === c[0].r.ref.src && !c[0].l.ref.outer && !c[0].r.ref.outer && c[0].l.parts.length > 1 && c[0].r.parts.length > 1)(conjuncts(j.on));
      if (tekYan) { const bagli = [...conjuncts(where), ...b.joins.filter(k => k !== j && k.on).flatMap(k => conjuncts(k.on))].some(c => { const u = srcsOf(c); return j.right.some(s => u.has(s)) && j.left.some(s => u.has(s)); }); add('cartesianJoin', bagli ? 'mid' : 'high', { ...at, line: j.line, s: j.s, node: j.right[0] ? j.right[0].node.id : at.node }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: snip(j.on) }); continue; }
      // JOIN musteri m ON s.urun_id = u.id: koşul iki eski tabloyu karşılaştırıyor, eklenen tablo hiç geçmiyor. Bağ WHERE'de kurulmuş olsa da koşul yanlış yerde
      if (j.on && !sablonlu(j.on) && !j.right.some(x => x.srcItem && x.srcItem.lateral) && !j.right.every(uretilen) && conjuncts(j.on).every(c => c.k === 'bin' && c.op === '=' && plainCol(c.l) && plainCol(c.r) && c.l.parts.length > 1 && c.r.parts.length > 1 && !c.l.ref.outer && !c.r.ref.outer && j.left.includes(c.l.ref.src) && j.left.includes(c.r.ref.src) && !j.right.includes(c.l.ref.src) && !j.right.includes(c.r.ref.src)) && !(j.right.some(x => isSingleRow(res, x))) && !b.joins.some(k => k !== j && k.on && !k.right.some(x => j.right.includes(x)) && srcsOf(k.on).size && k.right.every(x => j.left.includes(x)) && j.right.some(x => srcsOf(k.on).has(x)))) { const bagli = [...conjuncts(where), ...b.joins.filter(k => k !== j && k.on).flatMap(k => conjuncts(k.on))].some(c => { const u = srcsOf(c); return j.right.some(x => u.has(x)) && j.left.some(x => u.has(x)); }); if (bagli) { add('cartesianJoin', 'mid', { ...at, line: j.line, s: j.s, node: j.right[0] ? j.right[0].node.id : at.node }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: snip(j.on) }); continue; } }
      // LATERAL alt sorgu / fonksiyon sol tarafa içeriden bağlanır; ON true olağandır
      if (j.right.some(s => s.srcItem && s.srcItem.lateral)) continue;
      if (j.on && j.right.every(sistemTablosu) && conjuncts(j.on).some(c => c.k === 'bin' && c.op === '=' && srcsOf(c).size === 1)) continue; // pg_operator o ON o.oid = qual.opno: katalog kaydı, işleve gelen değerle seçilir
      if (!j.on && j.right.every(uretilen)) continue; // JOIN UNNEST(dizi), LEFT JOIN OPENJSON(t.x): işlev satırı zaten soldan alır, ON yazılmaz
      if (j.right.some(s => isSingleRow(res, s)) || (j.left.length === 1 && isSingleRow(res, j.left[0]))) continue; // JOIN (SELECT COUNT(*) …): tek satır, çoğaltmaz
      // T-SQL: a.Dugum.GetAncestor(1) = b.Dugum — yöntem çağrısının başındaki ad bir kaynaktır
      if (dialect === 'tsql' && j.on) { const ad = new Set(); walk(j.on, x => { if (x.k === 'fn' && String(x.name).includes('.')) ad.add(low(String(x.name).split('.')[0])); }); if ([...j.right, ...j.left].some(s => ad.has(low(s.alias || s.name)) || ((s.srcItem && s.srcItem.colAliases) || []).some(c => ad.has(low(c))))) continue; }
      if (j.on && sablonlu(j.on)) continue; // koşulun bir parçası makrodan geliyor: bağlayıp bağlamadığı bilinmez
      // MySQL: a JOIN b WHERE a.id = b.id — bağ WHERE'de yazılmış
      if ([...conjuncts(where), ...b.joins.filter(k => k !== j && k.on).flatMap(k => conjuncts(k.on))].some(c => { const u = srcsOf(c); return c.k === 'bin' && c.op === '=' && j.right.some(s => u.has(s)) && j.left.some(s => u.has(s)); }) || conjuncts(where).some(c => { const u = srcsOf(c); return j.right.some(s => u.has(s)) && j.left.some(s => u.has(s)); })) continue;
      // T-SQL: a JOIN b CROSS APPLY f(b.x) t ON a.id = b.id — ON sonraki halkada yazılı, bu dilde ON'suz JOIN olmaz
      if (b.joins.some(k => k !== j && k.on && k.kind === 'INNER' && j.kind === 'INNER' && (() => { const bag = conjuncts(k.on).filter(c => c.k === 'bin' && c.op === '=').map(c => srcsOf(c)).filter(u => u.size === 2); return k.right.some(z => bag.some(u => u.has(z) && j.right.some(s => u.has(s))) && bag.some(u => u.has(z) && j.left.some(s => u.has(s)))); })())) continue;
      if (!j.on && dialect === 'tsql') continue;
      if (j.right.some(s => s.alias && b.scope.sources.some(o => o !== s && low(o.alias || '') === low(s.alias)))) continue; // aynı takma ad iki kez: koşulun hangisini gösterdiği bilinmez
      if (!j.on) { add('cartesianJoin', 'high', { ...at, line: j.line, s: j.s }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: '' }); continue; }
      let altSorgu = false; walk(j.on, x => { if (subqueries(x).length) altSorgu = true; });
      if (conjuncts(j.on).some(c => c.k === 'lit' && c.lt === 'bool' && c.v === 'TRUE')) continue; // ON true AND b.aktif = 'E': çarpım açıkça yazılmış
      if (altSorgu || hicDogru(j.on) || (j.on.k === 'lit' && j.on.lt === 'bool' && j.on.v === 'FALSE')) continue; // ON 1 = 0: hiç eşleşme yok, satır çoğalmaz (yalnız yapıyı kopyalama kalıbı) // ON c.oid = (SELECT f(b.x)): bağ alt sorgunun içinden kurulabilir
      if (dialect === 'postgres' && /[\w$)]\[\s*[a-z_]\w*\s*\]/i.test(src(j.on) || '')) continue; // ad = dizi[i]: dizin öteki kaynağın sütunu olabilir
      const used = srcsOf(j.on);
      const touchesRight = j.right.some(s => used.has(s)), touchesLeft = [...used].some(s => !j.right.includes(s)); // FROM a, UNNEST(a.x) JOIN b ON a.id = b.id: a virgülün solunda olsa da bağlar
      const correlated = colsOf(j.on).some(c => c.ref && c.ref.outer);
      if (colsOf(j.on).some(c => !c.ref || c.ref.srcs || c.ref.unresolved || (!c.ref.src && !c.ref.outer && !c.ref.degisken))) continue; // hangi tablodan geldiği yazılmamış sütun bağlıyor olabilir
      if (!(touchesRight && (touchesLeft || correlated))) add('cartesianJoin', (hepDogru(j.on) && j.on.k === 'lit') || j.right.every(uretilen) || (j.kind !== 'INNER' && !touchesRight && !yanlisTablo(j.on) && j.right.every(kucukKaynak)) || j.right.every(s => tekSatirAranan(s, [...conjuncts(j.on), ...conjuncts(where)]) || kimligiSabit(s, conjuncts(j.on))) || (touchesRight && j.right.every(sistemTablosu)) /* sayaç ya da katalog satırı adıyla seçiliyor: sys.dm_os_performance_counters t ON t.counter_name LIKE … */ ? 'info' : kendiOzeti(j) || hepDogru(j.on) || (j.kind !== 'INNER' && touchesRight && !yanlisTablo(j.on)) || (!yanlisTablo(j.on) && j.right.length === 1 && kendiKimligi(j.right[0], conjuncts(j.on))) ? 'mid' : 'high', { ...at, line: j.line, s: j.s, node: j.right[0] ? j.right[0].node.id : at.node }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: snip(j.on) });
    }
    // 1b. Virgüllü FROM'da birbirine bağlanmayan gruplar
    const grafik = dialect === 'tsql' && where && /\bMATCH\s*\(/i.test(src(where) || ''); // SQL Server grafik tablosu: WHERE MATCH(Kisi-(oturur)->Sehir) tabloları bağlar
    const uretec = sayac && !where && b.scope.sources.length > 1 && new Set(b.scope.sources.map(s => s.node.id)).size === 1; // a1 AS (SELECT 1 AS n FROM a0 a, a0 b): satır üretme zinciri
    if (b.fromGroups.length >= 2 && !uretec && !grafik && !(b.dml && res.statements[b.stmt] && !readOk(res.statements[b.stmt])) && !((res.parsed.statements[b.stmt] || {}).semantic) && !(where && (sablonlu(where) || (where.k === 'lit' && where.lt === 'bool') || hepDogru(where) || hicDogru(where)))) { // MERGE … ON FALSE
      const groups = b.fromGroups.filter(g => g.length);
      const parent = groups.map((_, i) => i);
      const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
      const groupOf = s => groups.findIndex(g => g.includes(s));
      for (const c of conjuncts(where)) {
        const gs = [...new Set([...derinSrcs(c)].map(groupOf).filter(i => i >= 0))];
        for (let k = 1; k < gs.length; k++) parent[find(gs[k])] = find(gs[0]);
      }
      // UNNEST(u.dizi), jsonb_array_elements(t.x) ya da LATERAL: önceki gruba içeriden bağlıdır
      groups.forEach((g, i) => {
        for (const s of g) {
          if (s.kind === 'func' && s.srcItem && s.srcItem.fn) for (const a of s.srcItem.fn.args) for (const o of srcsOf(a)) { const j = groupOf(o); if (j >= 0) parent[find(j)] = find(i); }
          if (s.srcItem && s.srcItem.lateral && i > 0) parent[find(i)] = find(0);
        }
      });
      // FROM p, u JOIN r ON r.a = p.a AND r.b = u.b: virgülün solundaki tabloyu JOIN koşulu bağlar.
      // WHERE NOT EXISTS (… WHERE x.dil = l.dil AND x.id = t.id): eksik (dil, kayıt) çiftlerini üretmek için bilerek çarpılır
      const bagla = e => { const gs = [...new Set([...derinSrcs(e)].map(groupOf).filter(i => i >= 0))]; for (let k = 1; k < gs.length; k++) parent[find(gs[k])] = find(gs[0]); };
      for (const j of b.joins) for (const c of conjuncts(j.on)) bagla(c);
      const altlar = []; if (where) walk(where, x => { if (x.k === 'exists' || (x.k === 'in' && x.query)) altlar.push(x); });
      // SELECT (SELECT … FROM a, b WHERE a.x = dis.x AND b.y = dis.y): iki tablo da dıştaki aynı satıra bağlı, aralarında koşul aranmaz
      { const dis = new Set(); for (const c of conjuncts(where)) if (c && c.k === 'bin' && c.op === '=') for (const [x, y] of [[c.l, c.r], [c.r, c.l]]) if (x.k === 'col' && x.ref && x.ref.src && !x.ref.outer && y.k === 'col' && y.ref && y.ref.outer) { const g = groupOf(x.ref.src); if (g >= 0) dis.add(g); } const l = [...dis]; for (let k = 1; k < l.length; k++) parent[find(l[k])] = find(l[0]); }
      // m.etki = (SELECT id FROM etki WHERE ad = b.ad): eşitliğin öteki yanındaki alt sorgu dıştaki b'yi okuyor, m ile b bağlıdır
      for (const c of conjuncts(where)) if (c && c.k === 'bin' && c.op === '=') { const gs = new Set([...derinSrcs(c)].map(groupOf).filter(i => i >= 0)); walk(c, x => { if (!x.query || x.query.s == null || x.k === 'exists' || x.k === 'in') return; for (const o of res.blocks) if (o.sel && o.sel.s != null && o.sel.s >= x.query.s && o.sel.end <= x.query.end) for (const d of conjuncts(o.sel.where)) walk(d, y => { if (y.k === 'col' && y.ref && y.ref.outer && y.ref.src) { const g = groupOf(y.ref.src); if (g >= 0) gs.add(g); } }); }); const l = [...gs]; for (let k = 1; k < l.length; k++) parent[find(l[k])] = find(l[0]); }
      for (const x of altlar) { const ic = res.blocks.filter(o => o.sel && o.sel.s != null && x.query && o.sel.s >= x.query.s && o.sel.end <= x.query.end), gs = new Set(); for (const o of ic) for (const c of conjuncts(o.sel.where)) walk(c, y => { if (y.k === 'col' && y.ref && y.ref.outer && y.ref.src) { const g = groupOf(y.ref.src); if (g >= 0) gs.add(g); } }); const l = [...gs]; for (let k = 1; k < l.length; k++) parent[find(l[k])] = find(l[0]); }
      // t1.a = 3 AND t2.a = 3: aynı adlı sütun iki yanda aynı değere sabitlenmiş
      const sabit = new Map(); for (const c of conjuncts(where)) if (c.k === 'bin' && c.op === '=') for (const [x, y] of [[c.l, c.r], [c.r, c.l]]) if (x.k === 'col' && x.ref && x.ref.src && (y.k === 'lit' || y.k === 'param')) { const k = low(x.parts[x.parts.length - 1]) + '=' + src(y), g = groupOf(x.ref.src); if (g < 0) continue; if (sabit.has(k)) parent[find(g)] = find(sabit.get(k)); else sabit.set(k, g); }
      // BigQuery'de virgül ile JOIN soldan sağa eşit önceliklidir: FROM a, UNNEST(…) AS r JOIN b USING (k) → k, a'nın da sütunudur
      if (dialect === 'bigquery') for (const j of b.joins) { const gi = groupOf(j.right[0]); if (gi <= 0 || !j.using) continue;
        for (let o = 0; o < gi; o++) if (j.using.some(u => groups[o].some(s => s.kind !== 'func' && (!s.known || s.colNames.has(low(u)))))) parent[find(o)] = find(gi); }
      // tek satırlık kaynaklar (GROUP BY'sız toplama alt sorgusu, tek satırlık VALUES, DUAL) bilerek çarpılır
      // Yalnız parametre/sabit alan tablo fonksiyonu (OPENJSON(@json), STRING_SPLIT(@liste, ',')): UPDATE … FROM kalıbında bilinçlidir
      const paramFunc = s => s.kind === 'func' && s.srcItem && s.srcItem.fn && !s.srcItem.fn.args.some(hasCols);
      // (SELECT 1 AS n FROM dual UNION ALL SELECT 2 FROM dual) n: elle yazılmış liste, satırı sütuna ya da sütunu satıra çevirmek için çarpılır
      const sabitListe = s => { if (s.kind !== 'derived' && s.kind !== 'cte') return false; const L = blokDizini(res).besleyen.get(s.node.id) || []; return L.length > 1 && L.every(z => z.sel && z.scope.sources.every(k => /^dual$/i.test(k.name || '')) && z.sel.items.every(it => it.expr && !hasCols(it.expr))); };
      const singleRow = g => g.length === 1 && (/^dual$/i.test(g[0].name) || isSingleRow(res, g[0]) || paramFunc(g[0]) || ayarSatiri(g[0]) || ((g[0].kind === 'values' || sabitListe(g[0])) && groups.some(h => h.some(z => z.kind === 'table')))); // elle yazılmış liste × tablo: bilerek çoğaltma // UNNEST([10, 25]), generate_series(1, 9): satır çoğaltmak için bilerek yazılır; çok satırlı VALUES çarpımdır, söylenir
      // (SELECT sayi FROM sonuc WHERE analiz_id = 1) payda: kimliği sabit tek kayıt
      const icTek = s => { const bl = s.kind !== 'table' && bodyOf(res, s); return !!bl && bl.scope.sources.length === 1 && conjuncts(bl.sel.where).some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'col' && isIdCol(x) && (y.k === 'lit' || y.k === 'param'))); };
      // (SELECT value FROM v$parameter WHERE name = 'db_block_size') p: ayar görünümünden adıyla seçilen tek değer
      const ayarSatiri = s => { const bl = s.kind !== 'table' && bodyOf(res, s); return !!bl && bl.scope.sources.length === 1 && AYAR_GORUNUM.test(bl.scope.sources[0].name || '') && conjuncts(bl.sel.where).some(c => c.k === 'bin' && c.op === '=' && c.l.k === 'col' && c.r.k === 'lit'); };
      const roots = new Set(groups.map((g, i) => singleRow(g) ? -1 : find(i)).filter(r => r >= 0));
      if (roots.size > 1) {
        const comps = [...roots].map(r => groups.filter((g, i) => find(i) === r && !singleRow(g)).flat().map(name).join(' + '));
        const acik = [...roots].filter(r => !groups.filter((g, i) => find(i) === r).flat().some(s => tekSatirAranan(s, conjuncts(where)) || icTek(s)));
        // Bilerek yazılmış çarpım: hiç koşul yok (unutulmuş bağ, genelde başka koşulların arasında kaybolur); aynı kaynağın kendisiyle çarpılması (sayı üretme), elle yazılmış VALUES listeleri, iki yanda da kimliği sabit tek kayıt
        const kokler = [...roots].map(r => groups.filter((g, i) => find(i) === r && !singleRow(g)).flat()), kimlikli = s => conjuncts(where).some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'col' && x.ref && x.ref.src === s && isIdCol(x) && (y.k === 'lit' || y.k === 'param')));
        // Her tabloda tablonun kendi kimliği elle yazılmış değerlerle seçilmiş (WHERE m.musteriID IN (5, 8) AND s.sehirID = 3): seçilen kayıtları birbirine bağlamak için yazılır
        const sabitSecili = s => s.kind === 'table' && conjuncts(where).some(c => c && !c.not && ((c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'col' && x.ref && x.ref.src === s && y.k === 'lit' && (keyByName(res, s, x) || (y.lt === 'str' && /^(sku|e_?mail|e_?posta|slug|code|kod|kodu|username|user_name|login|guid|uuid|barcode|barkod|isbn)$/i.test(x.parts[x.parts.length - 1]))))) || (c.k === 'in' && c.list && c.e.k === 'col' && c.e.ref && c.e.ref.src === s && keyByName(res, s, c.e) && c.list.every(y => y.k === 'lit'))));
        const bilerek = (!where && !b.joins.length) || kokler.every(k => k.every(z => z.kind === 'values')) || kokler.filter(k => !k.some(s => kendiKimligi(s, conjuncts(where)))).length < 2 || kokler.every(k => k.length === 1) && (new Set(kokler.map(([s]) => low(s.name || s.alias))).size === 1 || kokler.every(([s]) => s.kind === 'values' || /^\(\s*values\b/i.test(src(s.srcItem || {}) || '')) || kokler.every(([s]) => kimlikli(s)));
        const sabitSut = k => new Set(k.flatMap(z => conjuncts(where).filter(c => c.k === 'bin' && c.op === '=').flatMap(c => [[c.l, c.r], [c.r, c.l]]).filter(([x, y]) => x.k === 'col' && x.ref && x.ref.src === z && y.k === 'lit').map(([x]) => x.parts[x.parts.length - 1].toLowerCase()))), ortakSabit = kokler.length > 1 && [...sabitSut(kokler[0])].some(c => kokler.every(k => sabitSut(k).has(c))) && new Set(kokler.map(([z]) => low(z.name || ''))).size === 1; // i.ulke = 'IND' AND u.ulke = 'ULK': aynı tablonun iki kaydını karşılaştırma
        const islevParam = !!b.dml && conjuncts(where).some(c => c.k === 'bin' && c.op === '=' && [c.l, c.r].some(z => z.k === 'col' && z.parts.length === 2 && !(z.ref && z.ref.src) && new RegExp('\\bFUNCTION\\s+(?:\\w+\\.)?' + z.parts[0].replace(/\W/g, '.') + '\\s*\\(', 'i').test(sql))); // WHERE t.id = islev_adi.parametre: FROM'daki adım yalnız "devam edilsin mi" diye bakar
        add('cartesianComma', ortakSabit ? 'info' : acik.length > 1 || (acik.length === 1 && roots.size > 2) ? (sayac || kokler.every(([s], i) => kokler[i].length === 1 && sabitSecili(s)) ? 'info' : islevParam ? 'info' : bilerek || (b.dml && /^UPDATE$/i.test(b.dml.kind)) /* hedef satır bir kez yazılır, çoğalmaz */ ? 'mid' : 'high') : 'info', at, { groups: comps.join(' | ') });
      }
    }
    // LEFT JOIN'i INNER'a çeviren süzgeç çoğu sorguda bilerek yazılır. Boş satırın beklendiği sorgudan anlaşılıyorsa önemlidir:
    // o tablonun sütunu COALESCE/ISNULL ya da CASE WHEN … IS NULL ile dolduruluyor, iki tarafın farkı alınıyor (FULL JOIN karşılaştırması) ya da soldaki tabloya göre gruplanıp o tablo toplanıyor
    const dolduruyor = (bl, h) => {
      const N = new Set(h.hit), icerir = e => colsOf(e).some(c => c.ref && c.ref.src && N.has(c.ref.src)); let v = false;
      if (h.j.kind === 'FULL' && h.effect === 'INNER') return true;
      if (!bl.sel || (h.cond.k === 'is' && h.cond.what === 'NULL')) return false;
      // (o.ad <> n.ad OR n.ad IS NULL) AND o.dil = n.dil: eşleşmeyen satır açıkça isteniyor ama öteki koşul onu eliyor
      walk(h.cond, x => { if (x.k !== 'bin' || x.op !== 'OR') return; const u = []; (function ac(y) { if (y.k === 'bin' && y.op === 'OR') { ac(y.l); ac(y.r); } else u.push(y); })(x);
        for (const y of u) if (y.k === 'is' && y.what === 'NULL' && !y.not && y.e.k === 'col' && icerir(y.e) && u.some(z => z !== y && colsOf(z).some(c => exprKey(c) === exprKey(y.e)))) v = true; });
      if (v) return true;
      for (const it of bl.sel.items) if (it.expr) walk(it.expr, x => {
        if (x.k === 'fn' && ['COALESCE', 'ISNULL', 'IFNULL', 'NVL', 'ZEROIFNULL'].includes(x.u) && x.args.length > (x.u === 'ZEROIFNULL' ? 0 : 1) && icerir(x.args[0])) v = true;
        if (x.k === 'case' && (x.whens || []).some(w => w.when && w.when.k === 'is' && w.when.what === 'NULL' && !w.when.not && icerir(w.when))) v = true;
      });
      const g = flatGroup(bl.sel.groupBy);
      if (!v && h.j.kind === 'LEFT' && !h.via && g.length && g.every(e => e.k === 'col' && e.ref && e.ref.src && !N.has(e.ref.src) && h.j.left.includes(e.ref.src))) for (const it of bl.sel.items) if (it.expr && classify(it.expr) === 'agg' && icerir(it.expr)) v = true;
      return v;
    };
    // 2. Dış join'in boş satırları sonradan eleniyor: WHERE, sonraki INNER JOIN koşulu ya da dıştaki sorgu
    for (const h of outerLoss.get(b) || []) {
      const { j, cond: c, hit } = h;
      const lt = j.left.length === 1 ? srcRef(j.left[0]) : null, rt = hit.length === 1 && j.right.length === 1 ? srcRef(hit[0]) : null;
      const direct = !h.via && !j.plus && h.effect === 'INNER';
      add('leftToInner', dolduruyor(b, h) ? 'high' : (c.k === 'is' && c.what === 'NULL') || bilerek(c) ? 'info' : 'mid', { ...at, line: c.line || j.line, s: c.s ?? j.s, node: hit[0].node.id }, chk({ join: j.plus ? 'LEFT JOIN (+)' : j.kind === 'OUTER APPLY' ? 'OUTER APPLY' : `${j.kind} JOIN`, table: hit.map(name).join(', '), cond: snip(c), isNotNull: c.k === 'is' && c.what === 'NULL' && !h.via, ...(c.k === 'bin' && c.op === 'OR' && !c.paren ? { on: `(${snip(c)})` } : {}), ...(h.effect !== 'INNER' ? { effect: h.effect } : {}), ...(h.via ? { via: h.via } : {}), ...(h.scope ? { scope: h.scope } : {}), ...(j.plus ? { plus: true } : {}) },
        direct && lt && rt && j.on && j.kind === 'LEFT' ? `SELECT COUNT(*) AS kaybolan_satir\nFROM ${lt}\nWHERE NOT EXISTS (SELECT 1 FROM ${rt} WHERE ${onText(j.on)} AND ${onText(c)})` : null));
    }
    // 2b. Oracle (+): tablo başına tek bulgu (iki sütunlu join iki kez puan düşürmez)
    for (const j of b.plusJoins || []) {
      const cols = []; for (const c of j.conds) walk(c, x => { if (x.k === 'col' && x.outerPlus) cols.push(x.parts.join('.')); });
      add('oldOuterJoin', 'info', { ...at, line: j.line, s: j.s, node: j.right[0].node.id }, { col: [...new Set(cols)].join(', ') });
    }
    // Oracle: a IS NULL OR a = '' — gereksiz ama sonucu bozmaz
    const bosYaninda = new Set(); if (dialect === 'oracle') for (const [, e] of exprs) walk(e, x => { if (x.k === 'bin' && x.op === 'OR') { const d = []; const ac = y => (y.k === 'bin' && y.op === 'OR' ? (ac(y.l), ac(y.r)) : d.push(y)); ac(x); const bos = new Set(d.filter(y => y.k === 'is' && !y.not && y.what === 'NULL').map(y => exprKey(y.e))); for (const y of d) if (y.k === 'bin' && y.op === '=' && bos.has(exprKey(isStrLit(y.l) ? y.r : y.l))) bosYaninda.add(y); } });
    for (const [role, e] of exprs) {
      // NOT (x NOT IN (…)): olumsuzun olumsuzu x IN (…)'dir, listedeki NULL satır kaybettirmez
      const duzu = new Set(), bakilan = new Set(); walk(e, x => { if (x.k === 'un' && x.op === 'NOT' && !bakilan.has(x)) { let y = x, n = 0; while (y && y.k === 'un' && y.op === 'NOT') { bakilan.add(y); y = y.e; n++; } if (n % 2 && y) duzu.add(y); } });
      walk(e, x => {
        // 3. NOT IN (alt sorgu)
        if (x.k === 'in' && x.not && x.query && !duzu.has(x) && !sistemAdi(x.query, blockOfSel(x.query.body))) {
          const sb = blockOfSel(x.query.body), only = x.query.body && x.query.body.items;
          const hicBos = e => e && e.k === 'fn' && (/^(CONCAT_WS|COUNT)$/.test(e.u) || (e.u === 'CONCAT' && (dialect === 'tsql' || dialect === 'postgres'))); // CONCAT, NULL'u boş metin sayar
          if (!(sb && sb.scope.sources.length > 0 && sb.scope.sources.every(z => z.kind === 'func' || z.kind === 'values')) /* STRING_SPLIT(@liste): NULL üretmez */ && !subqueryExcludesNull(x.query, dialect) && !(only && only.length === 1 && hicBos(only[0].expr)) && !(only && only.length === 1 && sb && provenNotNull(only[0].expr, sb))) {
            const it0 = x.query && x.query.body && x.query.body.items && x.query.body.items[0];
            const cn = it0 && (it0.alias || (it0.expr && it0.expr.k === 'col' ? it0.expr.parts[it0.expr.parts.length - 1] : null));
            // NULL gelebileceği biliniyorsa önemli: şemada NULL olabilir yazıyor ya da sütun dış join'in boş kalabilen tarafından geliyor. Bilinmiyorsa kontrol edilecek bir olasılıktır
            const ic = it0 && it0.expr, icSrc = ic && ic.k === 'col' && ic.ref && ic.ref.src, bosKalir = icSrc && sb && sb.joins.some(j => (['LEFT', 'FULL'].includes(j.kind) && j.right.includes(icSrc)) || (['RIGHT', 'FULL'].includes(j.kind) && j.left.includes(icSrc)));
            add('notInNull', bosKalir || (icSrc && icSrc.kind === 'table' && icSrc.node.schemaTypes && icSrc.node.inUserSchema) ? 'high' : icSrc && (sistemTablosu(icSrc) || geciciTablo(icSrc) || (sb && !sb.joins.length && icSrc.kind === 'table' && keyByName(res, icSrc, ic)) /* SELECT FacultyID FROM FACULTY: tablonun kendi kimliği boş olmaz */) ? 'info' : 'mid', { ...at, line: x.line, s: x.s }, chk(bosElenir(x), cn && x.query.s != null ? `SELECT COUNT(*) AS null_sayisi\nFROM (${src(x.query)}) q\nWHERE q.${cn} IS NULL` : null));
          }
        }
        // 3b. NOT IN (1, 2, NULL): NULL listede açıkça yazılı, koşul hiç doğru olmaz
        // id <> ALL (SELECT …), id <> ALL (1, NULL): NOT IN ile aynı şeydir
        if (x.k === 'bin' && /^(<>|!=)$/.test(x.op) && x.r && x.r.k === 'subq' && x.r.quant === 'ALL' && x.r.query && !sistemAdi(x.r.query, blockOfSel(x.r.query.body)) && !subqueryExcludesNull(x.r.query, dialect)) {
          const it0 = x.r.query.body && x.r.query.body.items && x.r.query.body.items[0], ic = it0 && it0.expr, sb = blockOfSel(x.r.query.body);
          if (ic && ic.k === 'col' && ic.ref && ic.ref.src && !(sb && provenNotNull(ic, sb))) add('notInNull', ic.ref.src.kind === 'table' && ic.ref.src.node.schemaTypes && ic.ref.src.node.inUserSchema ? 'high' : keyByName(res, ic.ref.src, ic) ? 'info' : 'mid', { ...at, line: x.line, s: x.s }, { cond: snip(x, 100) });
        }
        if (x.k === 'in' && x.not && x.list && !duzu.has(x) && x.list.some(isNullLit)) add('notInNull', 'high', { ...at, line: x.line, s: x.s }, (() => { const kal = x.list.filter(v => !isNullLit(v)), p = { cond: snip(x, 100), listed: true }; return kal.length && src(x.e) ? fx(p, src(x), `${src(x.e)} NOT IN (${kal.map(src).join(', ')})`, x) : p; })());
        // 4. = NULL; Oracle'da boş metin ('') de NULL'dur
        if (dialect === 'oracle' && x.k === 'bin' && (x.op === '=' || x.op === '<>' || x.op === '!=') && [x.l, x.r].some(v => isStrLit(v) && v.v === '') && !bosYaninda.has(x)) { const v = isStrLit(x.l) && x.l.v === '' ? x.r : x.l; add('eqNull', 'high', { ...at, line: x.line, s: x.s }, fx({ cond: snip(x), not: x.op !== '=', empty: true }, src(x), `${src(v)} IS ${x.op !== '=' ? 'NOT ' : ''}NULL`, x)); }
        if (x.k === 'bin' && (x.op === '=' || x.op === '<>' || x.op === '!=') && (isNullLit(x.l) || isNullLit(x.r)) && !(res.jinja && res.raw && (/\{\{/.test(res.raw.slice(x.s, x.end)) || !/(?:=|<>)\s*NULL\b|\bNULL\s*(?:=|<>)/i.test(res.raw.replace(/\{\{[\s\S]*?\}\}/g, 'x')))) /* barkod = {{barkod}}: NULL'u biz koyduk */) { const v = isNullLit(x.l) ? x.r : x.l; add('eqNull', isNullLit(x.l) && isNullLit(x.r) ? 'info' : 'high', { ...at, line: x.line, s: x.s }, fx({ cond: snip(x), not: x.op !== '=' }, src(x), `${src(v)} IS ${x.op !== '=' ? 'NOT ' : ''}NULL`, x)); }
      });
    }
    // 5. GROUP BY'da olmayan, toplanmayan sütun
    const ifadeMetni = sel && res.jinja && res.raw ? res.raw.slice(sel.s, sel.end + 200) : '';
    // CROSS APPLY (SELECT SUBSTRING(q.text, MAX(dis.basla), …) FROM f(dis.h) q): toplanan sütunların hepsi dıştaysa toplama dış sorgunundur
    const disToplam = s => { if (s.groupBy.length) return false; const t = []; for (const it of s.items) if (it.expr) walk(it.expr, x => { if (x.k === 'fn' && !x.over && toplar(x)) t.push(x); }); const c = t.flatMap(x => colsOf(x)); return t.length > 0 && c.length > 0 && c.every(x => x.ref && x.ref.outer); };
    // {OLCU_IFADESI} ya da {% raw %}: seçim listesinin bir parçası başka bir programın dolduracağı boşluk
    const bosluklu = sel && (/(^|[^{$])\{\w+\}(?!\})/.test(sql.slice(sel.s, sel.end)) || hamSablon);
    const grupSablonda = bosluklu || /\{\{[^}]*group_by|\bgroup\s+by[^()]{0,400}?\{[{%]/i.test(ifadeMetni); // {{ dbt_utils.group_by(5) }}: hangi sütunlar olduğu bilinmez
    if (sel && !grupSablonda && okundu(b) && !sel.groupByAll && (sel.groupBy.length || sel.items.some(it => it.expr && !sablonlu(it.expr) && classify(it.expr) === 'agg')) && !disToplam(sel) && !sel.rollupOnly) {
      const keys = new Set(), gruplar = new Set(), yalin = new Set(), sikistir = t => String(t || '').replace(/'[^']*'|[^']+/g, m => (m[0] === "'" ? m : m.replace(/\s+/g, '').toLowerCase())), metinler = new Set();
      for (const g of flatGroup(sel.groupBy)) {
        if (g.k === 'lit' && g.lt === 'num') { const it = sel.items[+g.v - 1]; if (it && it.expr) keys.add(exprKey(it.expr)); continue; }
        if (g.k === 'col' && g.parts.length === 1 && g.ref && g.ref.alias) { const it = sel.items.find(i => i.alias && i.alias.toLowerCase().replace(TR_FOLD, trFold) === g.parts[0].toLowerCase().replace(TR_FOLD, trFold)); if (it) keys.add(exprKey(it.expr)); continue; }
        keys.add(exprKey(g)); if (g.k !== 'col' && g.s != null) { metinler.add(sikistir(src(g))); if (colsOf(g).every(c => c.parts.length === 1)) metinler.add('~' + sikistir(src(g))); }
        if (g.k === 'col' && g.parts.length === 1) yalin.add(String(g.parts[0]).trim().toLowerCase().replace(TR_FOLD, trFold));
        // GROUP BY user: takma ad anahtar sözcükse (USER) işlev gibi okunur
        if (g.k !== 'col' && g.s != null) for (const it of sel.items) if (it.alias && it.expr && it.alias.toLowerCase() === src(g).trim().toLowerCase()) keys.add(exprKey(it.expr));
        // BigQuery: GROUP BY ad, seçim listesindeki takma adı da gösterebilir (_TABLE_SUFFIX AS client … JOIN x USING (client) GROUP BY client)
        if (!['tsql', 'oracle'].includes(dialect) && g.k === 'col' && g.parts.length === 1) for (const it of sel.items) if (it.alias && it.expr && it.alias.toLowerCase() === g.parts[0].toLowerCase()) keys.add(exprKey(it.expr));
        // GROUP BY client_id, seçilen bilgi.client_id sütununu gösterebilir; "miner" ile "bloklar.miner" de aynı sütundur (hangi tablodan geldiği yazılmamışsa)
        if (g.k === 'col') { const son = p => String(p[p.length - 1]).toLowerCase().replace(TR_FOLD, trFold); gruplar.add(son(g.parts)); if (g.parts.length === 1) for (const it of sel.items) if (!it.alias && it.expr && it.expr.k === 'col' && son(it.expr.parts) === son(g.parts)) keys.add(exprKey(it.expr)); }
      }
      // PostgreSQL (ve MySQL, SQLite): birincil anahtara göre gruplanınca aynı tablonun öteki sütunları da belirlidir
      const dependent = c => {
        if (!['postgres', 'mysql', 'sqlite'].includes(dialect) || !c.ref.src || c.ref.src.kind !== 'table') return false;
        const n = c.ref.src.node; if (b.scope.sources.filter(s => s.node === n).length > 1) return false;
        return (n.schemaKeys || []).some(k => k.pk && k.cols.every(x => keys.has(`k:${n.id}::${x}`)));
      };
      const missing = [], eksik = [], sirali = new Set();
      // Sütun olmayan adlar: işlevin kendi parametresi (CREATE FUNCTION f(pct FLOAT64)), lambda değişkeni (x -> x IS NOT NULL), alıştırmadaki boşluk (____),
      // Snowflake ve Databricks'te aynı listede adı verilmiş toplam (COUNT(*) AS n, x / n) ve başka tabloda da geçip GROUP BY'da yalın yazılan sütun (i.ad … GROUP BY ad)
      const st0 = res.statements[b.stmt], once = res.statements[b.stmt - 1], govde = st0 && sql.slice(once && once.kind === 'other' && !/;\s*$/.test(sql.slice(once.s, st0.s)) ? once.s : st0.s, sel.s), islev = govde && /^\s*create\b[^(]*\bfunction\b[^(]*\(([^]*)/i.exec(govde);
      const parametre = new Set(islev ? [...islev[1].matchAll(/(?:^|,|\()\s*(\w+)\s+\w/g)].map(m => m[1].toLowerCase()) : []);
      // $$ … $$ içinde okunan gövde: CREATE PROCEDURE p(rapor_tarihi DATE) başlığı ayrı ifadede kalır
      if (['snowflake', 'databricks', 'bigquery', 'postgres'].includes(dialect)) { const bas = [...sql.slice(0, sel.s).matchAll(/\bCREATE\b[^;(]{0,120}\b(?:PROCEDURE|FUNCTION)\b[^;(]{1,160}\(([^;]{0,2000}?)\)\s*(?:RETURNS|LANGUAGE|AS|BEGIN|COPY|EXECUTE|STRICT)\b/gi)].pop(); if (bas) for (const m of sql.slice(bas.index, sel.s).matchAll(/\b(\w+)\s*:=/g)) parametre.add(m[1].toLowerCase()); /* rapor_tarihi := CURRENT_DATE() */ if (bas) for (const m of bas[1].matchAll(/(?:^|,)\s*(?:(?:IN|OUT|INOUT)\s+)?(\w+)\s+\w/gi)) parametre.add(m[1].toLowerCase()); }
      for (const g of flatGroup(sel.groupBy)) if (g.k === 'lit' && g.lt === 'num') { const it = sel.items[+g.v - 1]; if (it && it.expr && it.expr.k === 'col') { const p = it.expr.parts; sirali.add(String(p[p.length - 1]).toLowerCase().replace(TR_FOLD, trFold)); } }
      const dongu = res.jinja && res.raw ? new Set([...res.raw.matchAll(/\{%-?\s*for\s+(\w+)(?:\s*,\s*(\w+))?/g)].flatMap(m => [m[1], m[2]]).filter(Boolean).map(x => x.toLowerCase())) : new Set();
      const secim = sql.slice(sel.s, sel.end), toplamAdi = new Set(['snowflake', 'databricks'].includes(dialect) || belirsiz ? sel.items.filter(it => it.alias && it.expr && classify(it.expr) === 'agg').map(it => it.alias.toLowerCase()) : []);
      const sabitle = k => conjuncts(where).some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'col' && y.k === 'lit' && String(x.parts[x.parts.length - 1]).toLowerCase() === k)); // WHERE tur = 'A': MySQL sütunu tek değerli sayar
      const sutunDegil = e => { const ad = String(e.parts[e.parts.length - 1]).trim(), k = ad.toLowerCase(); if (!/[\p{L}\p{N}_]/u.test(ad)) return true; /* SQLite "%": metin */ if (e.parts.length > 1) return (b.scope.sources.length > 1 && yalin.has(k.replace(TR_FOLD, trFold))) || yalin.has(String(e.parts[0]).toLowerCase().replace(TR_FOLD, trFold)); return (b.scope.sources.length > 1 && sirali.has(k.replace(TR_FOLD, trFold))) || dongu.has(k) || (['mysql', 'sqlite', 'postgres'].includes(dialect) && dialect !== 'postgres' && sabitle(k)) || /^_+$/.test(ad) || parametre.has(k) || toplamAdi.has(k) || (/->/.test(secim) && new RegExp(`(^|[(,\\s])${k.replace(/[^\w]/g, '.')}\\s*(,\\s*\\w+\\s*\\)\\s*|\\)\\s*)?->`, 'i').test(secim)); };
      // Ağaçta yukarıdan aşağı: GROUP BY'daki ifadeyle aynı olan parça tamamdır; tek başına kalan sütun eksiktir.
      // ISNULL(a.ad,'') + a.soyad, GROUP BY a.ad + a.soyad ile karşılanmaz (SQL Server hata verir).
      const look = (e) => {
        if (!e || keys.has(exprKey(e)) || (e.k !== 'col' && e.k !== 'lit' && e.s != null && (metinler.has(sikistir(src(e))) || (b.scope.sources.length > 1 && metinler.has('~' + sikistir(src(e).replace(/\b[a-z_]\w*\.(?=[a-z_])/gi, ''))))))) return; // SELECT TO_CHAR(a.gun, 'YYYY') … GROUP BY TO_CHAR(gun, 'YYYY')
        if (e.k === 'col' && sutunDegil(e)) return;
        // PostgreSQL: kullanıcının yazdığı işlev toplama işlevi de olabilir (PC_Patch, h3_agg); adından bilinmez, söylenmez
        if (dialect === 'oracle' && e.k === 'fn' && /^STATS_/i.test(e.name || '')) return;
        if (e.k === 'fn' && !e.over && /^(n_?unique|count_?distinct|distinct_?count)$/i.test(e.name || '')) return; // Spark, dbt ve DuckDB'nin toplama işlevleri
        if (dialect === 'postgres' && e.k === 'fn' && !e.over && /^[a-z0-9]+_\w+$/i.test(e.name || '') && !/^(date|to|json|jsonb|array|string|regexp|pg|split|char|octet|bit|make|clock|row|xml|quote|width|substring|current|statement|transaction|num|gen|session|inet|host|st|cardinality|btrim|set|convert|encode|lower|upper|range|ts|plainto|phraseto|percent|ntile|first|last|nth)_/i.test(e.name)) return;
        if (e.k === 'fn' && (e.over || e.orderArgs || aggLike(e.u) || (String(e.name).includes('.') && !/^(dbo|sys)\./i.test(e.name)) || sablonlu(e))) return; // şemalı kullanıcı işlevi ya da makro toplama yapıyor olabilir
        if (e.k === 'col') { if (e.ref && e.ref.keys && !e.ref.outer && !dependent(e) && !(e.parts.length === 1 && b.scope.sources.length > 1 && gruplar.has(String(e.parts[0]).toLowerCase().replace(TR_FOLD, trFold)))) { missing.push(e.parts.join('.')); eksik.push(e); } return; }
        for (const c of children(e)) look(c);
      };
      for (const it of sel.items) if (it.expr && !it.assignVar && !it.star) { look(it.expr); keys.add(exprKey(it.expr)); }
      // Aynı kural ORDER BY için de geçerlidir: seçilen ifade değişip ORDER BY eski hâliyle kalırsa sorgu çalışmaz
      // Oracle, GROUP BY'sız tek satırlık toplamda ORDER BY'ı yok sayar (SELECT COUNT(*) … ORDER BY ad çalışır)
      if (dialect !== 'oracle' || sel.groupBy.length) for (const o of b.orderBy || []) if (!isIntLit(o.e)) look(o.e);
      // Birincil anahtar bilinmiyorsa (şema verilmemiş) ve eksik sütunların tablosundan bir sütun gruplanmışsa sorgu geçerli olabilir
      // MySQL: GROUP BY ps.pid ve ON p.id = ps.pid varsa p'nin sütunları da belirli olabilir (p.id anahtarsa)
      const grupEsi = k => b.joins.some(j => j.using && (j.right.includes(k) || j.left.includes(k))) || [...b.joins.flatMap(j => conjuncts(j.on)), ...conjuncts(where)].some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'col' && y.k === 'col' && x.ref && y.ref && x.ref.src === k && keys.has(exprKey(y))));
      const asil = g => g.k === 'lit' && g.lt === 'num' ? (sel.items[+g.v - 1] || {}).expr : g.k === 'col' && g.parts.length === 1 && dialect !== 'oracle' && dialect !== 'tsql' ? (sel.items.find(it => it.alias && it.expr && it.alias.toLowerCase() === g.parts[0].toLowerCase()) || { expr: g }).expr : g; // GROUP BY id, seçim listesindeki "siparis.id AS id"yi gösterir
      const grupKaynak = new Set(flatGroup(sel.groupBy).map(asil).filter(g => g && g.k === 'col' && g.ref).flatMap(g => g.ref.srcs || [g.ref.src]));
      const anahtarli = flatGroup(sel.groupBy).map(asil).some(g => g && g.k === 'col' && /(^|_)(id|key|no|kod|kodu|code|uuid)$|[a-z]I[dD]$/i.test(g.parts[g.parts.length - 1])); // GROUP BY durum anahtar olamaz: önemli kalır
      const belki = missing.length && (['postgres', 'mysql', 'sqlite'].includes(dialect) || belirsiz) && eksik.every(c => (c.ref.srcs || [c.ref.src]).some(k => k && ((dialect === 'mysql' && grupEsi(k)) || (anahtarli && k.kind === 'table' && !(k.node.schemaKeys || []).length && !k.known && grupKaynak.has(k)))));
      if (missing.length && !clickhouse) {
        const p = { cols: [...new Set(missing)].join(', '), lenient: dialect === 'mysql' || dialect === 'sqlite', ...(dialect === 'postgres' ? { pg: true } : {}) }, g0 = sel.groupBy[0], gz = sel.groupBy[sel.groupBy.length - 1];
        const duz = g0 && !sel.rollup && sel.groupBy.every(g => g.k === 'col' || g.k === 'lit' || (g.k === 'fn' && !/^(ROLLUP|CUBE|SETS|GROUPING SETS)$/.test(g.u)));
        const adla = belki && eksik.every(c => (c.ref.srcs || [c.ref.src]).some(k => k && k.kind === 'table' && flatGroup(sel.groupBy).map(asil).some(g => g && g.k === 'col' && g.ref && (g.ref.srcs || [g.ref.src]).includes(k) && kendiAdi(k.name, g.parts[g.parts.length - 1])))); // GROUP BY customer.customer_id: tablonun kendi kimliği, sütunları ona bağlıdır
        // SQLite, MySQL: HAVING COUNT(yil) = 1 ise grupta tek satır vardır, hangi değerin geleceği bellidir
        const tekli = p.lenient && conjuncts(sel.having).some(c => c.k === 'bin' && c.op === '=' && [[c.l, c.r], [c.r, c.l]].some(([x, y]) => x.k === 'fn' && x.u === 'COUNT' && !x.distinct && y.k === 'lit' && String(y.v) === '1'));
        add('groupByMissing', tekli ? 'info' : belki || (res.jinja && /\{\{(?!\s*(?:ref|source|var|config|this)\b)\s*[\w.]+\s*\([\s\S]*?\}\}/.test(res.raw || '')) ? (belirsiz || res.jinja || adla ? 'info' : 'mid') : 'high', at, duz && g0.s != null ? yaz(p, g0.s, gz.end, `${sql.slice(g0.s, gz.end)}, ${[...new Set(eksik.map(src))].join(', ')}`, false) : p);
      }
    }
    // 5b. SELECT DISTINCT … ORDER BY ifade: ifade seçim listesinde aynen yoksa hata verir
    if (sel && sel.distinct && !sel.groupBy.length && b.orderBy && b.orderBy.length && ['tsql', 'postgres', 'oracle', 'bigquery'].includes(dialect) && !sel.items.some(it => it.star)) {
      const have = new Set(sel.items.filter(it => it.expr).map(it => exprKey(it.expr)));
      const yalinMetin = e => src(e).replace(/\b\w+\.(?=\w)/g, '').replace(/\s+/g, '').toLowerCase(), haveText = new Set(sel.items.filter(it => it.expr).map(it => yalinMetin(it.expr))); // SELECT DISTINCT t.a*8 … ORDER BY a*8
      // Oracle ve BigQuery: seçilen ifadelerden kurulan ifadeye de izin verir (SELECT DISTINCT ad … ORDER BY LOWER(ad)); SQL Server ve PostgreSQL hata verir
      const parcaSecili = e => have.has(exprKey(e)) || (e.k !== 'col' && haveText.has(yalinMetin(e))) || (e.k === 'col' ? !!(e.ref && e.ref.alias) : children(e).every(parcaSecili));
      const bad = sel.distinctOn ? [] : b.orderBy.filter(o => !isIntLit(o.e) && !(o.e.k === 'col' && o.e.ref && (o.e.ref.alias || sel.items.some(it => it.alias && o.e.parts.length === 1 && it.alias.toLowerCase() === o.e.parts[0].toLowerCase()))) && colsOf(o.e).length && !have.has(exprKey(o.e)) && !haveText.has(yalinMetin(o.e)) && !(o.e.k !== 'col' && colsOf(o.e).every(c => c.ref && c.ref.alias)) && !(['oracle', 'bigquery'].includes(dialect) && parcaSecili(o.e)));
      if (bad.length) add('groupByMissing', 'high', at, { cols: [...new Set(bad.map(o => snip(o.e, 80)))].join(', '), distinct: true });
    }
    // 6. Join koşulunda OR ya da fonksiyon
    for (const j of b.joins) {
      if (!j.on) continue;
      if (j.on.k === 'bin' && j.on.op === 'OR') add('joinOr', j.right.every(kucukKaynak) || !dizinli(j.on) ? 'info' : 'mid', { ...at, line: j.line, s: j.s, node: j.right[0] ? j.right[0].node.id : at.node }, { right: j.right.map(name).join(', '), cond: snip(j.on) });
      for (const c of conjuncts(j.on)) {
        if (c.k !== 'bin' || c.op !== '=') continue;
        const ls = srcsOf(c.l), rs = srcsOf(c.r);
        if (!ls.size || !rs.size) continue;
        const gunCast = z => dialect === 'tsql' && z.k === 'cast' && z.type && /^date$/i.test(String(z.type.name || z.type).trim()) && z.e && z.e.k === 'col'; // CAST(tarihsaat AS date) = takvim.gun: SQL Server dizini kullanır
        const bosKarsila = z => z.k === 'fn' && /^(COALESCE|ISNULL|IFNULL|NVL)$/.test(z.u); if (bosKarsila(c.l) && bosKarsila(c.r)) continue; // NULL'u NULL'a eşlemek için yazılır
        const wrapped = (side) => (side.k === 'fn' || side.k === 'cast') && !gunCast(side);
        // ON UPPER(e.kod) = sozluk.kod: bağlanan tablonun sütunu yalın, dizini kullanılır; işlev yalnız okunan satıra uygulanıyor
        const yalinHedef = [[c.l, ls], [c.r, rs]].some(([z, k]) => z.k === 'col' && [...k].every(q => j.right.includes(q)));
        if (['bigquery', 'snowflake', 'databricks'].includes(dialect) || res.jinja) break; // sütun deposunda dizin yok, join zaten bütün sütunu okur
        if (wrapped(c.l) || wrapped(c.r)) { add('joinFunc', yalinHedef || [...ls, ...rs].some(kucukKaynak) || !dizinli(c) ? 'info' : 'mid', { ...at, line: c.line, s: c.s }, { cond: snip(c) }); break; }
      }
    }
    // 7. WHERE'de fonksiyon içindeki sütun; baştan % ile LIKE
    if (where) {
      for (const c of conjuncts(where)) {
        const cmp = c.k === 'bin' && (COMP.has(c.op) || c.op === 'LIKE') ? [c.l, c.r] : c.k === 'between' ? [c.e, c.lo, c.hi] : c.k === 'in' && c.list ? [c.e, ...c.list] : null;
        if (!cmp) continue;
        const [side, ...others] = cmp;
        const tryFlag = (s, rest) => {
          if (!(s.k === 'fn' || s.k === 'cast')) return false;
          // SQL Server istisnası: CAST(tarihsaat AS date) = … dizin aramasını bozmaz (iyi bilinen "dinamik arama" kuralı)
          if (dialect === 'tsql' && s.k === 'cast' && s.type && /^date$/i.test(String(s.type.name || s.type).trim())) return false;
          const inner = colsOf(s).filter(x => x.ref && x.ref.src && x.ref.src.kind === 'table' && !x.ref.outer);
          if (!inner.length || rest.some(hasCols)) return false;
          if (c.k === 'bin' && c.op === 'LIKE' && c.r && c.r.k === 'lit' && /^%/.test(String(c.r.v))) return false; // baştan % zaten dizini kullandırmaz, işlevi kaldırmak bir şey kazandırmaz
          if (s.k === 'fn' && inner.length === 1 && res.dizinli && res.dizinli(inner[0], s.u)) return false; // CREATE INDEX … (LOWER(ad)): bu yazım dizini kullanır
          if (dialect === 'postgres' && s.k === 'fn' && /^(LOWER|UPPER)$/.test(s.u) && inner.some(x => /range/i.test((res.colType && res.colType(x)) || x.parts[x.parts.length - 1]))) return false; // lower(aralık): metin değil, aralığın alt ucu
          if (dialect === 'tsql' && s.k === 'fn' && s.u === 'FORMAT') return false; // formatSlow aynı yeri söylüyor
          let toplam = false; walk(s, y => { if (y.k === 'fn' && (y.over || AGG.has(y.u))) toplam = true; }); if (toplam) return false; // COUNT(*) OVER (…) > 1: süzülen sütun değil, hesap
          if (c.k === 'bin' && (c.op === '<>' || c.op === '!=')) return false; // eşit değil koşulu işlevsiz de dizinde aranmaz
          if (new Set(colsOf(s).map(x => x.ref && x.ref.src)).size > 1 || colsOf(s).some(x => x.ref && x.ref.outer)) return false; // iki tablonun sütunu aynı işlevde: tek sütunun dizini zaten kullanılamaz
          if (inner.every(x => /^(pg_catalog\.)?pg_\w+$|^information_schema\./i.test(x.ref.src.name || ''))) return false; // sistem kataloğu: dizinini biz kurmayız
          if (inner.every(x => sistemTablosu(x.ref.src) || geciciTablo(x.ref.src) || /^(inserted|deleted)$/i.test(x.ref.src.name || ''))) return false;
          // BigQuery ve dbt: dizin yoktur; DATE(saat) bölüm süzmesini bozmaz
          if ((dialect === 'bigquery' || res.jinja) && ((s.k === 'fn' && /^(DATE|TIMESTAMP|DATETIME|DATE_TRUNC|TIMESTAMP_TRUNC)$/.test(s.u)) || s.k === 'cast')) return false;
          if (s.k === 'fn' && (/^(HOUR|MINUTE|DAYOFWEEK|WEEKDAY|DAYNAME|DATENAME)$/.test(s.u) || /^(DATEPART|DATE_PART|EXTRACT)\s*\(\s*'?(hour|hh|minute|mi|weekday|dw|dow|isodow|month|mm|day|dd)\b/i.test(src(s)))) return false; // her günün 9'u, her yılın ocak ayı: tek aralıkla yazılamaz
          // Yazımı değiştirmekle dizin kazanılamayan denetimler: bayrak biti, JSON içeriği, karakter kodu, iki sütunun farkı
          if (s.k === 'fn' && (/^(BITAND|BIT_AND|BITSHIFTRIGHT|BITSHIFTLEFT|UNICODE|ASCII|ORD|CHECKSUM|HASHBYTES|ISNUMERIC|ISDATE|ISJSON)$|^(JSONB?_|TRY_)/.test(s.u) || new Set(colsOf(s).map(x => low(x.parts.join('.')))).size > 1)) return false;
          if (dialect === 'oracle' && s.k === 'fn' && /^(CONTAINS|CATSEARCH|MATCHES)$/.test(s.u)) return false; // Oracle Text: işlevin kendisi metin dizinini kullanır
          const yk = res.jinja ? null : yalinKosul(c, { src, dialect, tur: k => res.colType && res.colType(k), duzTarih: dialect === 'tsql' ? PLAIN_DATE : /^(date|datetime|timestamp)(\s*\(\d\))?(\s+without time zone)?$/i, metinTuru: TEXT_TYPE });
          add('nonSargable', !dizinli(s) || (!yk && !(s.k === 'cast' ? !res.jinja && dialect !== 'postgres' : ARALIKLI.test(s.u))) ? 'info' : 'mid', { ...at, line: c.line, s: c.s }, fx({ cond: snip(c), fn: s.k === 'fn' ? s.u : 'CAST', col: inner[0].parts.join('.'), year: s.k === 'fn' && s.u === 'YEAR' && others[0] && others[0].k === 'lit' ? others[0].v : null }, yk ? src(c) : null, yk ? yk.to : null, c, !!yk && yk.safe));
          return true;
        };
        // tutar * 500 > 5000: sütun hesabın içinde kaldığı için dizini kullanılamaz
        const hesap = (s, rest) => {
          if (s.k !== 'bin' || !/^[+\-*/]$/.test(s.op) || rest.some(hasCols) || c.op === '<>' || c.op === '!=') return;
          const sut = s.l.k === 'col' ? s.l : s.r.k === 'col' ? s.r : null, say = sut === s.l ? s.r : s.l;
          if (!sut || say.k !== 'lit' || say.lt !== 'num' || +say.v === 0 || !sut.ref || !sut.ref.src || sut.ref.src.kind !== 'table' || sut.ref.outer || !rest.every(z => (z.k === 'lit' && z.lt === 'num') || z.k === 'param')) return;
          if (dialect === 'tsql' && (sistemTablosu(sut.ref.src) || geciciTablo(sut.ref.src))) return;
          add('nonSargable', 'info', { ...at, line: c.line, s: c.s }, { cond: snip(c), fn: s.op, col: sut.parts.join('.'), calc: true });
        };
        if (!tryFlag(side, others) && cmp.length === 2) tryFlag(others[0], [side]);
        hesap(side, others); if (cmp.length === 2 && c.k === 'bin') hesap(others[0], [side]);
        if (c.k === 'bin' && c.op === 'LIKE' && c.r && c.r.k === 'lit' && c.r.lt === 'str' && /^[%_]/.test(c.r.v) && c.l.k === 'col') add('leadingWildcard', 'info', { ...at, line: c.line, s: c.s }, { cond: snip(c) });
        // 8. Tarih-saat sütununda BETWEEN / <= gün sonu
        const dateOnly = e => e && e.k === 'lit' && (e.lt === 'date' || e.lt === 'str') && (/^\d{4}-\d{2}-\d{2}$/.test(e.v) || /^\d{8}$/.test(e.v) || /^\d{2}\.\d{2}\.\d{4}$/.test(e.v));
        // Sütun adı yalnız gün tutuyorsa (gun, _PARTITIONDATE) atlanır; saat ipucu varsa orta, yoksa bilgi
        const dsev = col => { const n = col.parts[col.parts.length - 1]; if (DATE_ONLY_NAME.test(n) || (['bigquery', 'databricks', 'snowflake'].includes(dialect) && /_(date|dt)$/i.test(n))) return null; if (dialect !== 'oracle' && res.colType && /^date$/i.test(res.colType(col) || '')) return null; return TIME_NAME.test(n) ? 'mid' : 'info'; };
        if (c.k === 'between' && c.e.k === 'col' && dateOnly(c.hi) && !c.not) { const sv = dsev(c.e); const nd = nextDay(c.hi.v), hi = src(c.hi), ndl = nd ? hi.replace(c.hi.v, nd) : null; /* DATE '…' ve N'…' öneki korunur */ if (sv) add('betweenDate', sv, { ...at, line: c.line, s: c.s }, chk(fx({ cond: snip(c), col: c.e.parts.join('.'), hi: c.hi.v }, nd ? src(c) : null, nd ? `${src(c.e)} >= ${src(c.lo)} AND ${src(c.e)} < ${ndl}` : null, c), nd && fromText(sel) ? `SELECT COUNT(*) AS disarida_kalan_satir\nFROM ${fromText(sel)}\nWHERE ${src(c.e)} > ${hi} AND ${src(c.e)} < ${ndl}` : null)); }
        else if (c.k === 'bin' && c.op === '<=' && c.l.k === 'col' && dateOnly(c.r)) { const sv = dsev(c.l); if (sv) add('betweenDate', sv, { ...at, line: c.line, s: c.s }, { cond: snip(c), col: c.l.parts.join('.'), hi: c.r.v, le: true }); }
      }
    }
    // 9. DISTINCT + join
    if (sel && sel.distinct && !sel.distinctOn && b.joins.some(j => j.kind !== 'CROSS' && !j.yari)) add('distinctJoin', 'info', at, { n: b.joins.length });
    // 10. Hiçbir sütunu kullanılmayan join
    for (const j of b.joins) {
      if (j.kind === 'CROSS' || /APPLY/.test(j.kind) || j.yari) continue; // SEMI / ANTI süzmek için yazılır: sütunu zaten kullanılamaz
      if ((res.parsed.statements[b.stmt] || {}).ortak) continue; // DELETE t1, t2 FROM t1 JOIN t2: join ikinci hedefi bulur
      for (const s of j.right) {
        if (dialect === 'tsql' && /^(inserted|deleted)$/i.test(s.name || '')) continue; // tetikleyicide değişen satırlara süzme: join'in kendisi amaçtır
        if (geciciTablo(s) && j.on && hepDogru(j.on)) continue; // LEFT JOIN #t ON 1 = 1: toplu işleme kipini açtırma kalıbı
        const otherJoins = s.joinUses ? [...s.joinUses].filter(x => x !== j) : [];
        if (s.otherUse || s.starUsed || otherJoins.length || s.node.id === b.consumer) continue; // özyinelemeli adımın kendine bağı: kaldırılırsa özyineleme biter
        add('unusedJoin', 'info' /* sonucu değiştirmez, yalnız boşuna okunur; satırı çoğaltıyorsa çift sayım kuralı söyler */, { ...at, line: j.line, s: j.s, node: s.node.id }, tekEslesir(j, s, conjuncts) ? sil({ table: name(s), join: `${j.kind} JOIN` }, j.solSon, j.end, true) : { table: name(s), join: `${j.kind} JOIN` });
      }
    }
    // 11. NOLOCK
    const nl = [];
    for (const s of b.scope.sources) {
      if (sistemTablosu(s) || geciciTablo(s)) continue; // sistem görünümünde ve yalnız bu bağlantının gördüğü geçici tabloda bir şey bozmaz
      if (s.hints && s.hints.some(h => h === 'NOLOCK' || h === 'READUNCOMMITTED')) nl.push(s);
    }
    if (nl.length) add('nolock', 'mid', { ...at, line: nl[0].line, s: nl[0].s, node: nl[0].node.id }, { table: [...new Set(nl.map(name))].join(', ') }); // sorgu başına tek uyarı, tabloların hepsi yazılır
    // 12. TOP/LIMIT var, ORDER BY yok
    const limited = (sel && sel.top && !sel.top.percent) || b.limit;
    const subRole = node && node.subRole;
    // GROUP BY'sız toplama zaten tek satırdır; UNION'ın son kolundaki LIMIT bütün sonuca uygulanır (aşağıda)
    const oneRow = sel && !sel.groupBy.length && !sel.groupByAll && sel.items.length > 0 && sel.items.every(it => it.expr && !it.star && ['agg', 'const'].includes(classify(it.expr))) && sel.items.some(it => classify(it.expr) === 'agg');
    // TOP (2147483647): sınır değil, iyileştiriciye verilen bir ipucu. ROW_NUMBER() OVER (ORDER BY (SELECT NULL)), NEWID(): sayı ya da örnek veri üretimi, hangi satır olduğu önemsiz
    const topSay = sel && sel.top && dialect === 'tsql' ? /^TOP\s*\(?\s*(\d+)/i.exec(sql.slice(sel.top.s, sel.top.s + 60)) : null;
    const sayiListesi = s => ['derived', 'cte'].includes(s.kind) && s.node && /ROW_NUMBER\s*\(\s*\)\s*OVER\s*\(\s*ORDER\s+BY\s*\(\s*SELECT/i.test(sql.slice(s.s, s.end || s.s + 200)); // FROM (SELECT ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n …) t: örnek satır üretimi
    const uretim = !!sel && dialect === 'tsql' && !!sel.top && (b.scope.sources.length > 0 && b.scope.sources.every(sayiListesi)) || !!sel && dialect === 'tsql' && !!sel.top && sel.items.some(it => { let v = false; if (it.expr) walk(it.expr, x => { if (x.k === 'fn' && (x.u === 'NEWID' || (x.u === 'ROW_NUMBER' && x.over && !(x.over.order || []).some(o => hasCols(o.e))))) v = true; }); return v; });
    // SELECT TOP 1000 'sabit' FROM a, b: satırların hepsi aynı, hangisinin geldiği önemsiz (deneme verisi üretimi)
    // (SELECT ad FROM secenek WHERE id = s.secenek_id LIMIT 1): kimliğiyle aranan tek kayıt
    const kimlikle = !!sel && !!where && conjuncts(where).some(c => c.k === 'bin' && c.op === '=' && [c.l, c.r].some(x => x.k === 'col' && x.parts[x.parts.length - 1].toLowerCase() === 'id' && x.ref && !x.ref.outer));
    const ayniSatir = !!sel && sel.items.length > 0 && sel.items.every(it => it.expr && !it.star && !hasCols(it.expr) && !subqueries(it.expr).length);
    // SELECT TOP 10 * FROM t: tabloya göz atmak için yazılır
    const goz = /^SELECT\s+TOP\s*\(?\s*\d+\s*\)?\s+\*\s+FROM\s+\$\([^;\s]+\s*(;|$)/i.test(sql.slice(b.s, b.s + 200)) || !!sel && b.role === 'top' && !where && !b.joins.length && b.scope.sources.length === 1 && sel.items.length === 1 && !!sel.items[0].star;
    // Sırası içeride verilmiş ara adım (page: ORDER BY … LIMIT 101); TOP (1) @ileti = …: uyan herhangi bir satır yeter; dışarıya bağlı olmayan tek satırlık alt sorgu
    const tekLimit = (!!topSay && +topSay[1] === 1) || (b.limit && /^\s*(?:LIMIT\s+1\b(?!\s*,)|FETCH\s+FIRST\s+(?:1\s+)?ROW)/i.test(sql.slice(b.limit.s, b.limit.s + 40)));
    const disBag = !!sel && b.role !== 'top' && (() => { let v = false; for (const e of [sel.where, ...b.joins.map(j => j.on)]) if (e) walk(e, c => { if (c.k === 'col' && c.ref && c.ref.outer) v = true; }); return v; })();
    const varMi = dialect === 'postgres' && (() => { const z = sql.slice(b.s, b.s + 2500), m = /^[^;]*?\bINTO\s+(?:STRICT\s+)?(\w+)[^;]*;\s*(?:--[^\n]*\n\s*)*IF\s+\(?\s*(?:NOT\s+)?(\w+)/i.exec(z); return !!m && (/^found$/i.test(m[2]) || m[2].toLowerCase() === m[1].toLowerCase()); })(); // SELECT x INTO v … LIMIT 1; IF v IS NOT NULL: var mı diye bakar
    const herhangi = varMi || !!sel && (/\bFOR\s+(?:NO\s+KEY\s+)?(?:UPDATE|SHARE)\b/i.test(sql.slice(b.s, b.s + 1500).split(';')[0]) /* sıradaki işi kilitleyip alma */ || (b.scope.sources.length === 1 && b.scope.sources[0].kind === 'func' && /^(generate_series|generate_subscripts|unnest|string_split|regexp_split_to_table)$/i.test(String(b.scope.sources[0].name || '').split('.').pop())) || (b.scope.sources.length === 1 && ['cte', 'derived'].includes(b.scope.sources[0].kind) && (() => { const o = bodyOf(res, b.scope.sources[0]); return !!(o && o.orderBy && o.orderBy.length); })())
      || (tekLimit && (sel.items.some(it => it.assignVar && it.expr && (() => { let m = false; walk(it.expr, z => { if (isStrLit(z)) m = true; }); return m; })()) /* @ileti = 'Bulunamadı: ' + ad: örnek satır yeter */ || (['sub', 'scalar'].includes(b.role) || subRole === 'alt sorgu') && !disBag)));
    // SELECT a, b FROM t WHERE … LIMIT 10: tek tablodan, toplamasız, ekrana yazılan örnek satırlar. Görünüm, INSERT, ara adım ve toplamlı sorgu orta düzeyde kalır
    const ornek = !!sel && b.role === 'top' && node && node.kind === 'result' && !b.joins.length && b.scope.sources.length === 1 && !b.hasAgg && !sel.groupBy.length && !sel.distinct && res.statements.length > 3 && !(topSay && +topSay[1] === 1);
    // SELECT TOP 1 @x = ad FROM #liste WHERE bitti = 0: listeyi döngüyle tüketmek için sıradakini alır, hangisi olduğu önemsiz
    const kuyruk = !!topSay && +topSay[1] === 1 && b.scope.sources.length === 1 && geciciTablo(b.scope.sources[0]) && /^SELECT\s+TOP\s*\(?\s*1\s*\)?\s+@/i.test(sql.slice(b.s, b.s + 60));
    // Tek değer beklenen alt sorgu, bağlandığı sütunlar tablonun hiçbir anahtarını tutmuyor: ikinci eşleşmede sorgu durur. Anahtar şemadan ya da CREATE TABLE'dan gelir
    if (subRole === 'alt sorgu' && sel && !limited && !sel.distinct && !sel.groupBy.length && !oneRow && !b.joins.length && b.scope.sources.length === 1 && b.scope.sources[0].kind === 'table' && sel.items.length === 1) {
      const s = b.scope.sources[0], tutan = conjuncts(where).filter(c => c.k === 'bin' && c.op === '=').flatMap(c => [[c.l, c.r], [c.r, c.l]]).filter(([x, y]) => x.k === 'col' && x.ref && x.ref.src === s && !colsOf(y).some(z => z.ref && z.ref.src === s)).map(([x]) => x), k = tutan.length ? uniqueBy(res, s, tutan, (blk, e) => exprKey(e)) : null;
      const kapanis = (() => { let d = 0; for (let q = b.s; q < sql.length && q < b.s + 6000; q++) { if (sql[q] === '(') d++; else if (sql[q] === ')' && --d < 0) return q; } return b.s + 6000; })(); // … FOR XML PATH(''): satırlar tek metinde birleşir
      if (k && k.sure && !k.one && !/\bFOR\s+(?:XML|JSON)\b/i.test(sql.slice(b.s, kapanis)) && !res.jinja && !/\b(?:ANY|ALL|SOME)\s*\(\s*$/i.test(sql.slice(Math.max(0, b.s - 40), b.s))) add('scalarManyRows', dialect !== 'tsql' && tutan.some(x => /name|code|kod|title|slug|email|(^|_)ad[iı]?$/i.test(x.parts[x.parts.length - 1])) /* adla tek kayıt aranıyor; şemada tekil olduğu yazılmamış */ ? 'info' : 'mid', at, { table: name(s), expr: snip(sel.items[0].expr || {}, 60), keys: tutan.map(x => x.parts[x.parts.length - 1]).join(', ') });
    }
    const sifirSatir = (topSay && +topSay[1] === 0) || (b.limit && /^\s*(LIMIT|FETCH\s+(FIRST|NEXT))\s+0\b/i.test(sql.slice(b.limit.s, b.limit.s + 40))); // TOP (0): yalnız sütun yapısını kopyalar, satır gelmez
    if (limited && !sifirSatir && !oneRow && !(b.orderBy && b.orderBy.length) && !ayniSatir && !(kimlikle && b.role !== 'top') && subRole !== 'EXISTS' && !(topSay && +topSay[1] >= 2147483647) && !uretim && !kuyruk && !(b.scope.sources.length && b.scope.sources.every(x => /(^|\.)(numbers?|nums|tally|sayilar)\]?$/i.test(x.name || '')))) add('topNoOrder', goz || ornek || herhangi || (!!topSay && +topSay[1] === 1 && !where && b.scope.sources.length === 1 && geciciTablo(b.scope.sources[0])) || (b.scope.sources.length > 0 && b.scope.sources.every(s => sistemTablosu(s) || /^\[?sys\]?\./i.test(String(s.name || '')))) ? 'info' : 'mid', { ...at, line: sel && sel.top ? sel.top.line : b.line, s: b.s }, { kw: sel && sel.top ? 'TOP' : (b.limit && b.limit.kind) || 'LIMIT' });
    // 12b. Oracle ROWNUM sıralamadan önce uygulanır: WHERE ROWNUM <= 5 ORDER BY maas DESC en yüksek 5 maaşı getirmez
    const rn = dialect === 'oracle' && sel ? conjuncts(where).find(c => c.k === 'bin' && COMP.has(c.op) && [c.l, c.r].some(isRownum)) : null;
    if (rn && !/ROWNUM\s*(?:>=\s*[01]|>\s*0)\s*$/i.test(src(rn) || '') /* AND ROWNUM >= 1: hiçbir satırı elemez, görünümün birleştirilmesini önleyen alışkanlık */ && subRole !== 'EXISTS' && !oneRow && !(b.role !== 'top' && b.scope.sources.length && b.scope.sources.every(sistemTablosu))) {
      const before = !!(b.orderBy && b.orderBy.length);
      const orderedSrc = b.scope.sources.length === 1 && ['cte', 'derived'].includes(b.scope.sources[0].kind) && (res.blocks.some(x => x.consumer === b.scope.sources[0].node.id && x.orderBy.length) || (res.setOrders || []).some(o => o.node === b.scope.sources[0].node.id && o.orderBy.length));
      if (!orderedSrc) add('topNoOrder', !before && /^\s*ROWNUM\s*(?:=|<=)\s*1\s*$|^\s*ROWNUM\s*<\s*2\s*$/i.test(src(rn) || '') || /ROWNUM\s*<=?\s*\d{5,}/i.test(src(rn) || '') ? 'info' : 'mid', { ...at, line: rn.line, s: rn.s }, { kw: 'ROWNUM', ...(before ? { before } : {}) });
    }
    // 13. SELECT *
    // dbt deyimi: içe aktarma CTE'si (select * from {{ ref('x') }}) ve son 'select * from final' bulgu sayılmaz
    const yildiz = p => {
      const y = yildizAc(sel, b, dialect); if (!y) return p;
      // INSERT INTO h SELECT *: hedefin sütunları da biliniyorsa iki liste birlikte yazılır
      const ps = b.role === 'insert' && res.parsed.statements[b.stmt], tb = ps && ps.target && !(ps.columns || []).length && ps.query && ps.query.body === sel && ps.target.end != null && res.tableOf(ps.target.parts || [ps.target.name]);
      const ad = tb && tb.columns.length === y.n + sel.items.length - 1 ? tb.columns.map(c => adYaz(c, dialect)) : [null], h = tb ? sql.slice(ps.target.s, ps.target.end).trimEnd() : '';
      return ad.every(Boolean) ? yaz(p, ps.target.s, y.at.end, `${h} (${ad.join(', ')})${sql.slice(ps.target.s + h.length, y.at.s)}${y.to}`, true) : yaz(p, y.at.s, y.at.end, y.to, true);
    };
    const dbtIdiom = res.jinja && sel && sel.items.length === 1 && b.scope.sources.length === 1;
    if (sel && sel.items.some(it => it.star) && subRole !== 'EXISTS' && !dbtIdiom) {
      // CLONE / COPY ve INSERT ALL'ın sütunları yazılmış kaynağı: metinde SELECT * yoktur (27 Aralık 2026)
      if (sel.items.every(it => !it.star || it.star.whole)) { /* bulgu değil */ }
      else if (b.role === 'insert' && (['ctas', 'select_into'].includes((res.statements[b.stmt] || {}).kind) || /^\s*CREATE\b/i.test(sql.slice((res.statements[b.stmt] || {}).s || 0)))) { /* hedef tablo bu sorgudan kuruluyor: sütunlar kayamaz */ }
      else if (b.role === 'insert' && node && b.scope.sources.length === 1 && low(b.scope.sources[0].name || '') === low(node.name || '')) { /* INSERT INTO t SELECT * FROM t: sütun sırası aynıdır */ }
      else if (b.role === 'insert') add('selectStarInsert', (node && geciciTablo({ name: node.name })) || (b.scope.sources.length > 0 && b.scope.sources.every(s => (s.kind === 'derived' && s.colNames && s.colNames.size > 0 && !s.starUnknown && !/SELECT\s+(DISTINCT\s+)?([\w\[\]]+\.)?\*/i.test(sql.slice(s.s, s.end || s.s))) /* sütunlar iç sorguda yazılı */ || /^\s*OPEN(JSON|ROWSET|XML)\b/i.test(sql.slice(s.s, s.s + 20)) || s.kind === 'func' || kopyaTablo(node && node.name, s))) ? 'info' : 'mid', at, yildiz({ target: node && node.name }));
      // Bu adımı okuyan her sorgu sütunları adıyla seçiyorsa yıldız dışarı çıkmaz: SELECT a, b FROM (SELECT *, ROW_NUMBER() … AS sira FROM t) x WHERE sira = 1
      else if (b.role !== 'view' && disariCikmaz(b)) { /* bulgu değil */ }
      else if (b.role !== 'view' && b.scope.sources.length && b.scope.sources.every(s => (s.kind === 'cte' || s.kind === 'derived') && s.known && s.colList.length)) { /* sütunlar önceki adımda tek tek yazılı: kendiliğinden değişmez */ }
      else if (b.role !== 'view' && b.scope.sources.length === 1 && /^dual$/i.test(b.scope.sources[0].name || '')) { /* INSERT ALL … SELECT * FROM DUAL */ }
      else if (b.role === 'view' || b.role === 'cte' || b.role === 'derived') add('selectStar', 'info', at, yildiz({ where: b.role, name: node && node.name }));
    }
    // 14. Alt sorguda TOP'suz ORDER BY
    if ((b.role === 'cte' || b.role === 'derived' || b.role === 'view' || b.role === 'sub') && b.orderBy && b.orderBy.length && !limited && !(sel && sel.distinctOn) && !rownumOver(res, b, dialect)) {
      const o0 = b.orderBy[0], oz = b.orderBy[b.orderBy.length - 1], on = o0.s != null ? /\s*\bORDER\s+BY\s*$/i.exec(sql.slice(0, o0.s)) : null, son = oz.end != null ? oz.end : oz.e && oz.e.end;
      add('orderInSub', 'info', at, on ? sil({ where: b.role, name: node && node.name }, on.index, son, false) : { where: b.role, name: node && node.name });
    }

    // --- 0.4.0: 9 yeni kural ---
    const colType = res.colType || null; // şema türleri (0.4.0 ikinci adım)
    const nullable = res.colNullable || null;
    const guarded = new Set(); // CASE WHEN payda <> 0 içinde kalan bölmeler
    for (const [role, e] of exprs) {
      walk(e, x => {
        if (x.k === 'case' || (x.k === 'fn' && (x.u === 'IF' || x.u === 'IIF' || x.u === 'DECODE'))) walk(x, y => { if (y !== x && y.k === 'bin' && y.op === '/') guarded.add(y); });
      });
    }
    const grouped = !!(sel && sel.groupBy && sel.groupBy.length);
    // SELECT'teki ifade GROUP BY'da (ya da DISTINCT + ORDER BY'da) aynen geçiyorsa tek yeri değiştiren öneri sorguyu bozar: verilmez
    const grouped0 = sel && (sel.groupBy.length || sel.items.some(it => it.expr && classify(it.expr) === 'agg'));
    const tied = sel ? [...flatGroup(sel.groupBy), ...(sel.distinctOn || []), ...(sel.distinct || grouped0 ? b.orderBy.map(o => o.e) : [])] : [];
    const fixKept = (x, role) => {
      if (role === 'WHERE' || role === 'JOIN' || !tied.length) return false;
      const k = exprKey(x); let hit = false;
      for (const g of tied) walk(g, y => { if (exprKey(y) === k) hit = true; });
      return hit;
    };
    const noFix = (x, role, p) => { if (p.fix && fixKept(x, role)) delete p.fix; return p; };
    const chainSeen = new WeakSet();
    // Köken: payda bir CTE/alt sorgu sütunuysa ve o sütun gruplanmış COUNT(*) ise sıfır olamaz
    const countStarCol = (d) => {
      if (d.k !== 'col' || !d.ref || !d.ref.keys || d.ref.keys.length !== 1) return false;
      const c = res.cols.get(d.ref.keys[0]);
      return !!(c && c.expr && /^COUNT(_BIG)?\s*\(\s*\*\s*\)$/i.test(String(c.expr).trim()));
    };
    for (const [role, e] of exprs) {
      walk(e, x => {
        // 16. Sıfıra bölme: payda bir sütun/toplama ve korunmamış (MySQL/SQLite NULL döndürür, hata vermez)
        if (x.k === 'bin' && x.op === '/' && !['mysql', 'sqlite'].includes(dialect) && !guarded.has(x)) {
          const d = x.r;
          const countDen = (d.k === 'fn' && COUNT_FNS.has(d.u) && !d.over && (grouped || d.args.some(a => a.k === 'star'))) || countStarCol(d);
          // WHERE adet > 0 … / SUM(adet): süzgeç sıfırı zaten dışarıda bırakıyor
          const pay = d.k === 'col' ? d : d.k === 'fn' && !d.over && ['SUM', 'AVG', 'MIN', 'MAX'].includes(d.u) && d.args[0] && d.args[0].k === 'col' ? d.args[0] : null, adi = c => String(c.parts[c.parts.length - 1]).toLowerCase();
          const suzulu = !!pay && conjuncts(where).some(c => c.k === 'bin' && c.l.k === 'col' && adi(c.l) === adi(pay) && (!c.l.ref || !c.l.ref.src || !pay.ref || !pay.ref.src || c.l.ref.srcs || c.l.ref.src === pay.ref.src) && isIntLit(c.r) && ((c.op === '>' && +c.r.v >= 0) || (c.op === '>=' && +c.r.v > 0) || (['<>', '!='].includes(c.op) && +c.r.v === 0 && d.k === 'col')));
          if (!suzulu && !zeroSafe(d) && hasCols(d) && !countDen && !(d.k === 'fn' && (d.over || d.u === 'COUNT'))) {
            // Toplam, fark ve süre farkı kolayca sıfır olur (orta); tek sütun bölen bilgi düzeyinde
            const easyZero = (d.k === 'fn' && ['SUM', 'DATEDIFF', 'TIMESTAMP_DIFF', 'DATE_DIFF', 'DATETIME_DIFF'].includes(d.u)) || (d.k === 'bin' && d.op === '-');
            const ft = fromText(sel); const isAgg = d.k === 'fn' && AGG.has(d.u);
            const q = !ft ? null : isAgg && grouped ? `SELECT COUNT(*) AS sifir_paydali_grup\nFROM (SELECT 1 AS x FROM ${ft}${where ? ' WHERE ' + src(where) : ''} GROUP BY ${sel.groupBy.map(src).join(', ')} HAVING ${src(d)} = 0) g`
              : isAgg ? `SELECT ${src(d)} AS payda\nFROM ${ft}${where ? '\nWHERE ' + src(where) : ''}` : `SELECT COUNT(*) AS sifir_paydali_satir\nFROM ${ft}\nWHERE ${where ? '(' + src(where) + ') AND ' : ''}${src(d)} = 0`;
            add('divZero', easyZero ? 'mid' : 'info', { ...at, line: x.line, s: x.s }, chk(fixKept(x, role) ? { expr: snip(x), den: snip(d, 60) } : fx({ expr: snip(x), den: snip(d, 60) }, src(x), replaceIn(x, [[d, `NULLIF(${d.paren ? src(d).slice(1, -1) : src(d)}, 0)`]]), x, true), q));
          }
        }
        // 17. Tamsayı bölmesi: T-SQL, PostgreSQL, SQLite'ta int / int kesirli kısmı atar
        if (x.k === 'bin' && x.op === '/' && ['tsql', 'postgres', 'sqlite'].includes(dialect) && !(isIntLit(x.l) && isIntLit(x.r))) {
          // Sabite bölme (DATEDIFF(...)/365, dakika/60) çoğu zaman bilinçli tam sayı (bilgi); sayıma bölünen oran (orta)
          const ss = sabitSayi(x.l), pp = sabitSayi(x.r); if (ss != null && pp && ss % pp === 0) { /* 12 / (2 * 3): kalan yok */ }
          else if (intLike(x.l, colType) && intLike(x.r, colType) && !metinSay(x)) add('intDivision', isIntLit(x.r) || belirsiz || (isIntLit(x.l) && x.r.k === 'fn' && x.r.u === 'COUNT' && sel && sel.items.length === 1 && sel.items[0].expr === x) /* SELECT 1/COUNT(*): kayıt yoksa hata versin diye yazılan doğrulama */ ? 'info' : 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x), constDen: isIntLit(x.r) }, src(x), replaceIn(x, [[x.l, `1.0 * ${src(x.l)}`]]), x));
          // Tür bilinmiyor: SUM(sütun) / COUNT(*) gibi oran — sütun tamsayıysa sonuç 0 olur (bilgi)
          else if (!colType && intLike(x.r) && x.l.k === 'fn' && x.l.u === 'SUM' && x.l.args[0] && x.l.args[0].k === 'col') add('intDivision', 'info', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x), maybe: x.l.args[0].parts.join('.') }, src(x), replaceIn(x, [[x.l, `1.0 * ${src(x.l)}`]]), x));
        }
        // 18. NULL ile metin birleştirme: T-SQL "+", PostgreSQL/BigQuery "||", MySQL/BigQuery CONCAT() — bir parça NULL ise sonuç NULL
        if (x.k === 'bin' && ((x.op === '+' && dialect === 'tsql') || (x.op === '||' && (dialect === 'postgres' || dialect === 'bigquery' || dialect === 'sqlite' || dialect === 'snowflake' || dialect === 'databricks')))) {
          if (chainSeen.has(x)) return;
          const parts = []; const flat = (y) => { if (y.k === 'bin' && y.op === x.op && !y.paren) { chainSeen.add(y); flat(y.l); flat(y.r); } else parts.push(y); };
          flat(x);
          if (parts.some(isStrLit)) {
            const risky = parts.filter(p => p.k === 'col' && p.ref && p.ref.keys && !(nullable && nullable(p) === false));
            if (risky.length >= 2 || (risky.length >= 1 && parts.filter(p => p.k === 'col').length >= 2)) add('nullConcat', nullable && risky.some(p => nullable(p) === true && !geciciTablo(p.ref.src)) ? 'mid' : 'info', { ...at, line: x.line, s: x.s }, chk(noFix(x, role, fx({ expr: snip(x, 90), cols: risky.map(p => p.parts.join('.')).join(', '), op: x.op }, src(x), replaceIn(x, risky.map(p => [p, `${nz}(${src(p)}, '')`])), x)), fromText(sel) ? `SELECT COUNT(*) AS bos_gorunecek_satir\nFROM ${fromText(sel)}\nWHERE ${where ? '(' + src(where) + ') AND ' : ''}(${risky.map(p => src(p) + ' IS NULL').join(' OR ')})` : null));
          }
        }
        if (x.k === 'fn' && x.u === 'CONCAT' && (dialect === 'mysql' || dialect === 'bigquery' || dialect === 'snowflake' || dialect === 'databricks')) {
          const risky = x.args.filter(p => p.k === 'col' && p.ref && p.ref.keys && !(nullable && nullable(p) === false));
          if (risky.length >= 2) add('nullConcat', nullable && risky.some(p => nullable(p) === true && !geciciTablo(p.ref.src)) ? 'mid' : 'info', { ...at, line: x.line, s: x.s }, noFix(x, role, fx({ expr: snip(x, 90), cols: risky.map(p => p.parts.join('.')).join(', '), op: 'CONCAT' }, src(x), replaceIn(x, risky.map(p => [p, `${nz}(${src(p)}, '')`])), x)));
        }
        // 19. LAST_VALUE + ORDER BY, çerçeve yazılmamış: varsayılan çerçeve geçerli satırda biter
        if (x.k === 'fn' && (x.u === 'LAST_VALUE' || x.u === 'NTH_VALUE') && x.over && x.over.order && x.over.order.length && !x.over.frame && !x.over.named && !/\bIGNORE\s+NULLS\b/i.test(src(x))) { // IGNORE NULLS: son dolu değeri taşıma kalıbı, bilerek geçerli satırda biter
          { const t0 = src(x); add('lastValueFrame', 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x, 90), fn: x.u }, t0, /\)\s*$/.test(t0) ? t0.replace(/\)\s*$/, ' ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)') : null, x)); }
        }
        // 31. Yürüyen toplam, çerçeve yazılmamış: varsayılan RANGE eşit sıradaki satırları birlikte toplar (T-SQL)
        if (dialect === 'tsql' && x.k === 'fn' && (x.u === 'SUM' || x.u === 'COUNT' || x.u === 'AVG' || x.u === 'COUNT_BIG') && x.over && x.over.order && x.over.order.length && !x.over.frame && !x.over.named) {
          const son = x.over.order.map(o => o.e).filter(e => e && e.k === 'col'), tekil = son.some(e => /(^|_)(id|key|no|guid|rn|rownum|row_num)$|[a-z](ID|Id|Key|No)$/i.test(e.parts[e.parts.length - 1]));
          const t0 = src(x); if (son.length && !tekil) add('rangeFrame', 'info', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x, 90), fn: x.u }, t0, /\)\s*$/.test(t0) ? t0.replace(/\)\s*$/, ' ROWS UNBOUNDED PRECEDING)') : null, x));
        }
        // 20. AND/OR önceliği: "a = 1 OR a = 2 AND b = 3" — AND önce bağlanır; aynı sütun OR'un iki yanında
        if (x.k === 'bin' && x.op === 'OR' && !x.onceliksiz && !x.zincirIci) {
          for (const [side, other] of [[x.l, x.r], [x.r, x.l]]) {
            if (side.k !== 'bin' || side.op !== 'AND' || side.paren) continue;
            const otherCols = new Set(colsOf(other).map(c => c.ref && c.ref.keys ? c.ref.keys.join('|') : c.parts.join('.').toLowerCase().replace(TR_FOLD, trFold)));
            const kollar = []; const ve = z => { if (z.k === 'bin' && z.op === 'OR' && (z === x || !z.paren)) { ve(z.l); ve(z.r); } else kollar.push(z); }; ve(x); if (kollar.filter(z => z.k === 'bin' && z.op === 'AND').length > 1) continue; // (a AND b OR c AND d): her kol ayrı bir durumu anlatır
            const andFirst = conjuncts(side)[0];
            if (conjuncts(side).every(q => /\bIS\s+(NOT\s+)?NULL\s*\)*$/i.test((src(q) || '').trim()))) continue; // a <> b OR a IS NULL AND b IS NOT NULL: değişti mi kalıbı
            const shared = colsOf(andFirst).some(c => otherCols.has(c.ref && c.ref.keys ? c.ref.keys.join('|') : c.parts.join('.').toLowerCase().replace(TR_FOLD, trFold)));
            if (shared) { const cj = conjuncts(side); add('andOrPrecedence', 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x, 110) }, src(x), ((t) => x.paren ? `(${t})` : t)(`(${src(other)} OR ${src(cj[0])}) AND ${cj.slice(1).map(src).join(' AND ')}`), x)); break; }
          }
        }
        // 21. COUNT(sütun) NULL'ları saymaz (bilgi; şemada NOT NULL ise susar)
        if (x.k === 'fn' && x.u === 'COUNT' && !x.distinct && !x.over && x.args.length === 1 && x.args[0].k === 'col' && x.args[0].ref && x.args[0].ref.keys) {
          const c = x.args[0];
          const nl = nullable ? nullable(c) : null;
          const outerSide = c.ref.src && b.joins.some(j => (j.kind === 'LEFT' && j.right.includes(c.ref.src)) || (j.kind === 'RIGHT' && j.left.includes(c.ref.src)));
          const suzulmus = conjuncts(where).some(q => (q.k === 'bin' && (COMP.has(q.op) || q.op === 'LIKE') && [q.l, q.r].some(z => z.k === 'col' && z.ref && z.ref.keys && z.ref.keys[0] === c.ref.keys[0])) || (q.k === 'is' && q.not && q.what === 'NULL' && q.e && q.e.k === 'col' && q.e.ref && q.e.ref.keys && q.e.ref.keys[0] === c.ref.keys[0])); // WHERE koltuk <> 0: NULL satır zaten elendi
          if (suzulmus || (sel && sel.items.some(it => { let v = false; if (it.expr) walk(it.expr, y => { if (y.k === 'fn' && /^COUNT(_BIG)?$/.test(y.u) && !y.over && y.args.length === 1 && (y.args[0].k === 'star' || isIntLit(y.args[0]))) v = true; }); return v; }))) return; // COUNT(*) da yazılmış: farkı bilerek kullanıyor
          // COUNT(*) ile yan yana yazılan COUNT(x) dolu olanları bilerek sayar; dış birleşimin koşulundaki sütun da eşleşenleri sayar
          if (sel && sel.items.some(it => it.expr && it.expr.k === 'fn' && it.expr.u === 'COUNT' && it.expr.args.length === 1 && (it.expr.args[0].k === 'star' || (it.expr.args[0].k === 'lit' && it.expr.args[0].lt === 'num')))) return;
          if (c.ref.src && b.joins.some(j => ['LEFT', 'RIGHT', 'FULL'].includes(j.kind) && j.on && srcsOf(j.on).has(c.ref.src) && colsOf(j.on).some(z => z.ref && z.ref.keys && z.ref.keys[0] === c.ref.keys[0]))) return;
          const whole = sel && sel.items.some(it => it.expr === x); // oran içindeki COUNT(x)/COUNT(*) bilinçlidir
          if (nl === true || (nl === null && whole && !outerSide && !/(id|_no|kod|kodu|key|_sk|pk|numara|no)$/i.test(c.parts[c.parts.length - 1]))) add('countColumn', nl === true && !/(id|_no|kod|kodu|key|_sk)$/i.test(c.parts[c.parts.length - 1]) ? 'mid' : 'info', { ...at, line: x.line, s: x.s }, chk(fx({ expr: snip(x), col: c.parts.join('.') }, src(x), 'COUNT(*)', x), fromText(sel) ? `SELECT COUNT(*) AS satir, COUNT(${src(c)}) AS dolu\nFROM ${fromText(sel)}${where ? '\nWHERE ' + src(where) : ''}` : null));
        }
        // --- şema türüyle çalışan kurallar (şema yapıştırılmadıysa susar) ---
        // 25. AVG(tamsayı sütun): T-SQL'de ortalama da tamsayı döner (2,7 → 2); SQLite kesirli verir (dayanak: tests/turler.test.mjs)
        if (colType && x.k === 'fn' && x.u === 'AVG' && !x.over && x.args[0] && dialect === 'tsql') {
          const t = colType(x.args[0]);
          const tamsayiya = /\bCAST\s*\(\s*$/i.test(sql.slice(Math.max(0, x.s - 12), x.s)) && /^\s*AS\s+(BIG|SMALL|TINY)?INT\b/i.test(sql.slice(x.end, x.end + 20)); // CAST(AVG(puan) AS INT): tamsayı isteniyor
          if (t && INT_TYPE.test(t) && !tamsayiya && !belirsiz) add('avgInt', 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x), col: x.args[0].parts.join('.'), type: t }, src(x), `AVG(CAST(${src(x.args[0])} AS decimal(18, 2)))`, x));
        }
        // 26. Gizli tür dönüşümü: metin sütunu sayıyla, varchar sütunu N'…' ile ya da farklı türde sütunla karşılaştırma
        if (colType && x.k === 'bin' && COMP.has(x.op) && (role === 'WHERE' || role === 'JOIN')) {
          for (const [a, o] of [[x.l, x.r], [x.r, x.l]]) {
            if (a.k !== 'col') continue;
            const ta = colType(a); if (!ta) continue;
            if (TEXT_TYPE.test(ta) && o.k === 'lit' && o.lt === 'num') { add('implicitConv', 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x), col: a.parts.join('.'), type: ta, kind: 'num' }, src(x), replaceIn(x, [[o, `'${src(o)}'`]]), x)); break; }
            if (dialect === 'tsql' && /^(var)?char\b|^varchar|^char|^text$/i.test(ta) && o.k === 'lit' && o.lt === 'str' && /^N'/i.test(sql.slice(o.s, o.s + 2))) { add('implicitConv', 'mid', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x), col: a.parts.join('.'), type: ta, kind: 'nchar' }, src(x), replaceIn(x, [[o, src(o).replace(/^[Nn]/, '')]]), x)); break; }
            if (o.k === 'col' && a === x.l) {
              const tb = colType(o);
              if (tb && family(ta) && family(tb) && family(ta) !== family(tb)) { add('implicitConv', 'mid', { ...at, line: x.line, s: x.s }, { expr: snip(x), col: a.parts.join('.') + ' / ' + o.parts.join('.'), type: ta + ' / ' + tb, kind: 'cols' }); break; }
            }
          }
        }
        // 27. ROW_NUMBER sırası tekil değil: eşit değerlerde hangi satırın 1 olacağı her çalıştırmada değişebilir
        if (x.k === 'fn' && x.u === 'ROW_NUMBER' && x.over && x.over.order && x.over.order.length && res.colKeysOf) {
          const cols = [...(x.over.partition || []), ...x.over.order.map(o => o.e)].filter(e => e.k === 'col');
          const info = x.over.order.map(o => res.colKeysOf(o.e)).find(Boolean);
          if (info && info.keys.length) {
            const used = new Set(cols.map(c => { const k = res.colKeysOf(c); return k && k.node === info.node ? k.col : null; }).filter(Boolean));
            if (!info.keys.some(k => k.cols.every(c => used.has(c)))) { const t0 = src(x); const q = (x.over.order[0].e.parts || []).slice(0, -1).join('.'); const keyTxt = (info.keys[0].orig || info.keys[0].cols).map(c => (q ? q + '.' : '') + c).join(', '); add('rowNumberTie', 'info', { ...at, line: x.line, s: x.s }, fx({ expr: snip(x, 100), key: info.keys[0].cols.join(', ') }, t0, /\)\s*$/.test(t0) ? t0.replace(/\)\s*$/, `, ${keyTxt})`) : null, x)); }
          }
        }
        // 24. FORMAT(): T-SQL'de satır başına .NET çağrısı; WHERE/JOIN/GROUP BY'da hem yavaş hem dizin dışı
        if (x.k === 'fn' && x.u === 'FORMAT' && dialect === 'tsql' && (role === 'WHERE' || role === 'JOIN') && x.args.some(hasCols)) add('formatSlow', 'mid', { ...at, line: x.line, s: x.s }, { expr: snip(x), where: role });
      });
    }
    if (sel && dialect === 'tsql') for (const g of sel.groupBy || []) walk(g, x => { if (x.k === 'fn' && x.u === 'FORMAT') add('formatSlow', 'mid', { ...at, line: x.line, s: x.s }, { expr: snip(x), where: 'GROUP BY' }); });
    // 22. DISTINCT + GROUP BY: DISTINCT bir şey değiştirmez
    // yalnız gruplama sütunlarının hepsi seçildiyse: SELECT DISTINCT a … GROUP BY a, b satır azaltır
    if (sel && sel.distinct && !sel.distinctOn && sel.groupBy && sel.groupBy.length && !sel.rollup && !sel.groupBy.some(g => g.k === 'fn' && /^(ROLLUP|CUBE|GROUPING SETS)$/i.test(g.u || ''))) {
      const secili = new Set(sel.items.filter(it => it.expr && !it.star).map(it => exprKey(it.expr))), adlar = new Set(sel.items.filter(it => it.alias).map(it => it.alias.toLowerCase()));
      if (flatGroup(sel.groupBy).every(g => isIntLit(g) || secili.has(exprKey(g)) || (g.k === 'col' && g.parts.length === 1 && g.ref && g.ref.alias && adlar.has(g.parts[0].toLowerCase())))) add('distinctGroupBy', 'info', at, sil({}, sel.distinctAt && sel.distinctAt.s, sel.distinctAt && sel.distinctAt.end, true));
    }
    // 23. ORDER BY 2: sütun sırası değişince sessizce başka sütuna göre sıralar (yalnız en dış sorgu)
    if (b.orderBy && b.orderBy.length && (b.role === 'top' || b.role === 'insert' || b.role === 'view') && b.orderBy.some(o => isIntLit(o.e))) {
      const byText = orderByName(b, sel, src);
      const first = b.orderBy[0], lastO = b.orderBy[b.orderBy.length - 1];
      add('orderByOrdinal', 'info', at, fx({ n: b.orderBy.filter(o => isIntLit(o.e)).map(o => o.e.v).join(', ') }, byText ? sql.slice(first.s, lastO.end) : null, byText, first, true));
    }
    // Tabloyu bu betik dolduruyor ve her dolduruş bağlanan sütuna göre GROUP BY'lı: satırlar o sütun için zaten toplanmış. Anahtarı yazılmadığı için
    // tekilliği kanıtlanamaz (öteki grup sütunları satırı bölebilir), ama "kesin çoğalır" da denmez
    const ozetTablo = m => { if (!m.rcol || !m.rcol.parts) return false; const hedef = low(m.src.name), sutun = low(m.rcol.parts[m.rcol.parts.length - 1]), L = res.statements.filter(st => st.kind === 'insert' && low(st.target || '') === hedef); if (!L.length) return false;
      return L.every(st => { const ps = res.parsed.statements[st.index], g = ps && ps.query && ps.query.body; if (!g || g.type !== 'select' || !(g.groupBy || []).length) return false; const i = (ps.columns || []).findIndex(c => low(String(c.name || c)) === sutun), it = i >= 0 ? g.items[i] : null; return !!it && !!it.expr && g.groupBy.some(x => exprKey(x) === exprKey(it.expr)); }); };
    // 28. Çift sayım (fan-out): toplanan sütunun satırları başka bir kaynakla çoğalıyor. Şema varsa kesin: bağlanan sütunlar
    // kaynağın hiçbir anahtarını kapsamıyor. Şema yoksa ad kalıbı (siparis_detay.siparis_id = siparis.id). Bkz. fanout.js
    if (sel && b.scope.sources.length && (sel.groupBy.length || sel.items.some(it => it.expr && classify(it.expr) === 'agg'))) {
      const sums = [];
      for (const it of sel.items) if (it.expr) walk(it.expr, y => {
        if (y.k !== 'fn' || y.distinct || y.over || !y.args[0]) return;
        // COUNT(s.id): kimliği saymak kaydı saymaktır; çoğalan satırda fazla çıkar (DISTINCT yazılmalı)
        if (y.u === 'SUM' || y.u === 'AVG' || (y.u === 'COUNT' && plainCol(y.args[0]) && isIdCol(y.args[0]))) sums.push(y);
      });
      const groups = new Map();
      for (const y of sums) {
        const ms = fanOf(res, b, [y.args[0]], flatGroup(sel.groupBy).map(g => (g.k === 'lit' && g.lt === 'num' && (sel.items[+g.v - 1] || {}).expr) || g), exprKey);
        if (ms.unknown && !ms.length) unchecked.add(b.stmt);
        // LEFT JOIN t … WHERE t.id IS NULL: eşleşmeyen satır bir kez gelir
        const disla = new Set(b.joins.filter(j => j.kind === 'LEFT').flatMap(j => j.right)); for (let i = ms.length - 1; i >= 0; i--) if (disla.has(ms[i].src) && conjuncts(where).some(c => c.k === 'is' && !c.not && c.what === 'NULL' && c.e && c.e.k === 'col' && c.e.ref && c.e.ref.src === ms[i].src)) ms.splice(i, 1);
        // COUNT(a.id) … GROUP BY a.id: grup anahtarını saymak satır saymaktır
        if (y.u === 'COUNT' && flatGroup(sel.groupBy).some(g => exprKey(g) === exprKey(y.args[0]))) continue;
        if (!ms.length) continue;
        const k = ms.map(m => m.src.node.id + (m.src.alias || '')).join('|') + '>' + ms.start.map(name).join(', ');
        if (!groups.has(k)) groups.set(k, { ms, ys: [] }); groups.get(k).ys.push(y);
      }
      for (const { ms, ys } of groups.values()) {
        const start = ms.start, m0 = ms.find(m => m.sure) || ms[0], R = m0.src, sure = m0.sure, j = b.joins.find(x => x.right.includes(R) || x.left.includes(R));
        const rcol = !m0.rcol ? null : m0.rcol.s != null ? src(m0.rcol) : `${R.alias || R.name}.${m0.rcol.parts[0]}`, onlyCount = ys.every(y => y.u === 'COUNT');
        add('fanOut', ms.every(m => sistemTablosu(m.src)) || (!sure && ys.every(y => y.u === 'AVG') && flatGroup(sel.groupBy).some(g => g.k === 'col' && g.ref && ms.some(m => m.src === g.ref.src))) /* proje başına çalışanların ortalaması: ara tablo üzerinden */ || (!sure && ys.every(y => y.u === 'SUM' && plainCol(y.args[0]) && BIRIM.test(y.args[0].parts[y.args[0].parts.length - 1]))) /* birim değerin (fiyat, ağırlık) satır satır toplanması çoğu kez istenen hesaptır */ ? 'info' : sure && !onlyCount && ms.some(m => m.sure && m.src.kind === 'table' && !ozetTablo(m)) ? 'high' : 'mid', { ...at, line: j ? j.line : b.line, s: j ? j.s : b.s, node: R.node.id }, chk({ right: ms.map(m => name(m.src)).join(', '), left: start.map(name).join(', '), sums: ys.map(y => snip(y, 60)).join(', '), sure, ...(m0.cross ? { cross: true } : start.includes(m0.from) ? {} : { through: name(m0.from) }), ...(ms.step ? { step: ms.step } : {}), ...(onlyCount ? { count: true } : {}) }, srcRef(R) && rcol ? `SELECT ${rcol}, COUNT(*) AS eslesen_satir\nFROM ${srcRef(R)}\nGROUP BY ${rcol}\nHAVING COUNT(*) > 1` : null));
      }
    }
    // 31. LEFT JOIN + COUNT(*): karşılığı olmayan satır da bir kez gelir, 0 yerine 1 sayılır (SQH-05). Yalnız boş kalabilen taraf satırı
    // çoğaltıyorsa söylenir: siparişten müşteriye giden sözlük join'inde COUNT(*) siparişi sayar ve doğrudur. GROUP BY o taraftaysa ya da
    // aynı sorguda COUNT(o tarafın sütunu) da varsa yazan farkı biliyordur.
    if (sel && sel.groupBy.length && !sel.groupByAll) {
      const stars = []; for (const it of sel.items) if (it.expr) walk(it.expr, y => { if (y.k === 'fn' && (y.u === 'COUNT' || y.u === 'COUNT_BIG') && !y.over && !y.distinct && y.args.length === 1 && (y.args[0].k === 'star' || isIntLit(y.args[0]))) stars.push(y); });
      if (!stars.length && sel.having && !/\bFILTER\s*\(/i.test(src(sel.having))) walk(sel.having, y => { if (y.k === 'bin' && /^(>=|>|=)$/.test(y.op) && y.l.k === 'fn' && /^COUNT(_BIG)?$/.test(y.l.u) && !y.l.distinct && y.l.args.length === 1 && (y.l.args[0].k === 'star' || isIntLit(y.l.args[0])) && y.r.k === 'lit' && /^(0|1)$/.test(String(y.r.v)) && !(y.op === '>' && y.r.v === '1') && !(y.op === '=' && y.r.v === '0')) stars.push(y.l); }); // HAVING COUNT(*) >= 1: karşılığı olmayan da 1 sayılır, hiçbir grup elenmez
      if (stars.length) for (const j of b.joins) { if (j.yari) continue;
        const side = j.kind === 'LEFT' ? j.right : j.kind === 'RIGHT' ? j.left : [], R = side[0];
        if (side.length !== 1 || !['table', 'cte', 'derived'].includes(R.kind) || (outerLoss.get(b) || []).some(h => h.hit.includes(R))) continue;
        const pair = conjuncts(j.on).filter(c => c.k === 'bin' && c.op === '=' && plainCol(c.l) && plainCol(c.r)).map(c => c.l.ref.src === R ? [c.l, c.r] : c.r.ref.src === R ? [c.r, c.l] : null).find(p => p && p[1].ref.src !== R);
        if (!pair || flatGroup(sel.groupBy).some(g => srcsOf(g).has(R))) continue;
        let known = false; for (const it of sel.items) if (it.expr) walk(it.expr, y => { if ((y.k === 'fn' && y.u === 'COUNT' && y.args[0] && y.args[0].k !== 'star' && srcsOf(y.args[0]).has(R)) || (y.k === 'is' && y.what === 'NULL' && srcsOf(y.e).has(R))) known = true; });
        if (known || !fanOf(res, b, [pair[1]], flatGroup(sel.groupBy), exprKey).some(m => m.src === R)) continue;
        const L = pair[1].ref.src, lt = srcRef(L), rt = srcRef(R), y = stars[0], col = src(pair[0]);
        add('countStarOuter', 'mid', { ...at, line: y.line || j.line, s: y.s ?? j.s, node: R.node.id }, chk(fx({ right: name(R), left: name(L), expr: snip(y), join: `${j.kind} JOIN`, col }, src(y), col ? `${y.u}(${col})` : null, y),
          lt && rt ? `SELECT COUNT(*) AS eslesmeyen_satir\nFROM ${lt}\nWHERE NOT EXISTS (SELECT 1 FROM ${rt} WHERE ${onText(j.on)})` : null));
      }
    }
    // 29. Şemada olmayan sütun; alt sorguda yazım hatası yüzünden sessizce dıştaki tabloya bağlanan ad
    {
      const all = [...exprs.map(x => x[1]), ...(sel ? [...sel.groupBy, ...b.orderBy.map(o => o.e)] : [])];
      const bad = new Map(), knownAll = b.scope.sources.length > 0 && b.scope.sources.every(fromSchema);
      for (const e of all) walk(e, x => {
        if (x.k !== 'col' || !x.ref || x.ref.outer || x.ref.alias) return;
        const n = x.parts[x.parts.length - 1]; if (PSEUDO_COL.test(n)) return;
        if (x.ref.src && !x.ref.srcs && fromSchema(x.ref.src) && x.ref.keys) { const c = res.cols.get(x.ref.keys[0]); if (c && c.inSchema === false) bad.set(c.key, { x, col: `${x.ref.src.name}.${n}` }); }
        else if (x.ref.unresolved && x.parts.length === 1 && knownAll && !/^@/.test(n) && !(res.parsed.plVars && res.parsed.plVars.size) && !(res.parsed.scriptVars && res.parsed.scriptVars.has(n.toLowerCase().replace(TR_FOLD, trFold)))) bad.set(n, { x, col: n });
      });
      for (const { x, col } of bad.values()) { const n = x.parts[x.parts.length - 1], S = x.ref.src && !x.ref.srcs ? [x.ref.src] : b.scope.sources; if (dialect === 'postgres' && x.parts.length === 1 && b.scope.sources.some(s => fold(s.alias || s.name) === fold(n))) continue; /* SELECT u FROM users u: satırın tamamı */ const yakin = yakinAd(n, S.flatMap(s => (s.node && s.node.schema) || [])); add('unknownColumn', 'mid', { ...at, line: x.line, s: x.s }, { col, table: b.scope.sources.map(s => s.name).join(', '), ...(yakin ? { yakin } : {}) }); }
      const only = b.role === 'sub' && sel && sel.items.length === 1 && sel.items[0].expr;
      if (only && only.k === 'col' && only.parts.length === 1 && only.ref && only.ref.outer && only.ref.src && knownAll && subRole === 'IN') add('unknownColumn', 'high', { ...at, line: only.line, s: only.s }, { col: only.parts[0], table: b.scope.sources.map(s => s.name).join(', '), outer: `${only.ref.src.alias || only.ref.src.name}.${only.parts[0]}` });
    }
    // 15. WHERE'siz UPDATE / DELETE
    if (b.dml && !b.dml.where && !/^settings$/i.test(String(node && node.name || '')) /* ClickHouse: TTL … DELETE SETTINGS … */ && !(/^UPDATE$/i.test(b.dml.kind) && res.statements[b.stmt] && !/\bSET\b/i.test(sql.slice(res.statements[b.stmt].s, res.statements[b.stmt].end))) /* "Update → UPDATE": SQL değil, metin */ && !(node && /^@/.test(node.name || '')) && (!res.statements[b.stmt] || readOk(res.statements[b.stmt]) || !/\bWHERE\b/i.test(sql.slice(res.statements[b.stmt].s, sql.indexOf(';', res.statements[b.stmt].s) < 0 ? undefined : sql.indexOf(';', res.statements[b.stmt].s)))) && !b.joins.length && b.scope.sources.length <= 1 && !(b.scope.sources[0] && ['cte', 'subquery', 'derived'].includes(b.scope.sources[0].kind)) && !(!b.scope.sources.length && !(node && /[\p{L}\p{N}_]/u.test(node.name || ''))) && !/\bCREATE\s+POLICY\b[^;]*$/i.test(sql.slice(Math.max(0, (b.s || 0) - 400), b.s || 0)) && !(node && /^[^\p{L}\p{N}_"`\[{#@$&:]/u.test(node.name || ''))) { const tmp = node && (/^(dbo\.)?[#@]/i.test(node.name || '') || /staging|(^|[._])stg[._]|(^|[._])stage[._]|_stage$|^stg\./i.test(node.name || '')); const adKalip = node && node.name ? String(node.name).replace(/[\[\]"`]/g, '').split('.').map(z => '[\\["`]?' + z.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\]"`]?').join('\\s*\\.\\s*') : null, sonra = sql.slice(b.s), son_ = x => String(x.parts[x.parts.length - 1]).toLowerCase();
      const yeniden = !tmp && adKalip && /^DELETE$/i.test(b.dml.kind) && new RegExp('\\bINSERT\\s+(INTO\\s+)?' + adKalip + '(?![\\w.])', 'i').test(sonra); // boşaltıp aynı betikte yeniden doldurma: bilerek yazılır
      // SET ad = LTRIM(ad): bütün sütunu kendi değerinden düzeltme. SET bayrak = 0 ve hemen ardından UPDATE … WHERE: sıfırlayıp yeniden işaretleme
      const st0 = res.statements[b.stmt], setler = b.dml.sets || [], donusum = /^UPDATE$/i.test(b.dml.kind) && setler.length > 0 && setler.every(q => q.col && q.col.parts && q.e && q.e.k !== 'col' && !(q.e.k === 'bin' && ['+', '-', '*', '/'].includes(q.e.op) && [q.e.l, q.e.r].some(z => z.k === 'lit' && z.lt === 'num')) && colsOf(q.e).some(c => c.parts && son_(c) === son_(q.col)));
      const sifirla = !donusum && adKalip && /^UPDATE$/i.test(b.dml.kind) && st0 && setler.length > 0 && setler.every(q => q.e && q.e.k === 'lit') && new RegExp('^\\s*;?\\s*(GO\\s+)?UPDATE\\s+' + adKalip + '(?:\\s+(?:AS\\s+)?\\w+)?\\s+SET\\s[^;]{0,1500}?\\bWHERE\\b', 'i').test(sql.slice(st0.end));
      // Aynı betikte kurulan, sütunu değiştirilen ya da kaldırılan tablo: geçiş (migration) betiğinde bütün satırlar bilerek yazılır
      const gecis = !tmp && adKalip && new RegExp('\\b(?:CREATE|ALTER|DROP)\\s+(?:TEMP\\w*\\s+|UNLOGGED\\s+|GLOBAL\\s+|LOCAL\\s+)*TABLE\\s+(?:IF\\s+(?:NOT\\s+)?EXISTS\\s+)?(?:ONLY\\s+)?' + adKalip + '(?![\\w.])', 'i').test(sql);
      // Yordamda önce döngüyle okunup sonra boşaltılan kuyruk: FOR k IN SELECT … FROM kuyruk LOOP … END LOOP; DELETE FROM kuyruk
      const kuyrukIslendi = !!adKalip && !!st0 && /^DELETE$/i.test(b.dml.kind) && new RegExp('\\b(?:FOR\\b[^;]{0,400}|CURSOR\\b[^;]{0,400})\\bFROM\\s+' + adKalip + '(?![\\w.])', 'i').test(sql.slice(0, st0.s)) && /\bEND\s+LOOP\b|\bFETCH\b/i.test(sql.slice(0, st0.s));
      const tasi = !!st0 && /^\s*(?:,|WITH)?\s*"?\w*"?\s*(?:AS\s*)?\(?\s*DELETE\b[^;]*?\bRETURNING\b/i.test(sql.slice(st0.s, st0.end)); // WITH tasinan AS (DELETE … RETURNING *) INSERT …: kayıtlar başka tabloya taşınır
      add('dmlNoWhere', tmp || (/^UPDATE$/i.test(b.dml.kind) && /(^|[._])(config|plan_table|settings?|ayar(lar)?|parametre(ler)?|singleton)$/i.test(String(node && node.name || '').replace(/[\[\]"`]/g, ''))) /* tek satırlık ayar tablosu */ || kuyrukIslendi || yeniden || donusum || sifirla || gecis || tasi || (/^DELETE$/i.test(b.dml.kind) && bosaltilan >= 4) ? 'info' : 'high', at, chk({ op: b.dml.kind.toUpperCase(), table: node && node.name, temp: tmp }, node && node.name && !tmp ? `SELECT COUNT(*) AS etkilenecek_satir FROM ${node.name}` : null)); }
  }
  // 12c. LIMIT bütün UNION sonucuna uygulanıyor, ORDER BY yok
  for (const o of res.setOrders || []) {
    const n = res.nodes.get(o.node); if (!o.set || !o.limit || o.orderBy.length || (n && n.subRole === 'EXISTS')) continue;
    add('topNoOrder', 'mid', { stmt: n.stmt, line: o.limit.line || n.line, s: o.limit.s, node: o.node }, { kw: o.limit.kind || 'LIMIT' });
  }
  isHatalari(res, { sql, src, snip, add, conjuncts, name, readOk, dialect, sablonlu, atlanan, tekSatir: x => isSingleRow(res, x), toplam: /^(SUM|COUNT|COUNT_BIG|AVG|MIN|MAX|STRING_AGG|LISTAGG|GROUP_CONCAT)$/, low: x => String(x).toLowerCase().replace(TR_FOLD, trFold), sistem: sistemTablosu, tekAnahtar: b => { const s = b.scope.sources[0], K = conjuncts(b.sel.where).filter(c => c.k === 'bin' && c.op === '=').flatMap(c => [[c.l, c.r], [c.r, c.l]]).filter(([x, y]) => x.k === 'col' && x.ref && x.ref.src === s && !colsOf(y).some(z => z.ref && z.ref.src === s)).map(([x]) => x), k = K.length ? uniqueBy(res, s, K, (blk, e) => exprKey(e)) : null; return !!(k && k.one); } });
  // 30. Sütun sayısı tutmuyor: UNION kolları ve INSERT listesi. Okunamayan parçası olan ifadede söylenmez.
  const dongulu = st => !!(res.jinja && res.raw && st && /\{%-?\s*(?:for|call)\b/.test(res.raw.slice(st.s, st.end))); // döngü gövdesi bir kez okunur: sütun sayısı bilinmez
  // SELECT a, {{ sutunlar('x') }} FROM t: adı verilmemiş makro birden çok sütun üretebilir, sayı bilinmez
  const coklu = st => !!(res.jinja && res.raw && st && /(?:\bselect|,)\s*\{\{-?\s*(?!(?:ref|source|var|env_var|config|this)\b)[\w.]+\s*\((?:[^}]|\}(?!\}))*\}\}\s*(?:,|from\b|union\b|\)|$)/i.test(res.raw.slice(st.s, st.end)));
  for (const o of res.setOps || []) if (!dongulu(res.statements[o.stmt]) && !coklu(res.statements[o.stmt]) && o.widths && o.widths[0] !== o.widths[1] && o.widths[0] && o.widths[1] && readOk(res.statements[o.stmt])) add('colCount', 'high', { stmt: o.stmt, line: o.line, s: o.s, node: o.node }, { what: 'set', op: o.op + (o.all ? ' ALL' : ''), a: o.widths[0], b: o.widths[1] });
  for (const st of res.statements) {
    const ps = st.kind === 'insert' && res.parsed.statements[st.index]; if (!ps || !ps.columns || !ps.columns.length || !ps.query || !ps.query.body || !readOk(st) || /\([^()]*\.[^()]*\)/.test(sql.slice(ps.s, ps.query.s)) || /^OPENQUERY$/i.test(String(st.target))) continue; // INSERT INTO t (f1, f3.il): alt alan tek sütundur
    if (coklu(st) || (dialect === 'oracle' && /\bVALUES\s+(?!\()[\w$#"]/i.test(sql.slice(ps.s, ps.end)))) continue; // Oracle: INSERT INTO t (a, b) VALUES kayıt
    const w = widthsOf(ps.query.body).find(x => x !== ps.columns.length);
    if (w !== undefined) add('colCount', 'high', { stmt: st.index, line: st.line, s: st.s, node: st.result }, { what: 'insert', table: st.target, a: ps.columns.length, b: w });
  }
  // Kullanılmayan CTE. İfadenin bir parçası okunamadıysa ve CTE'nin adı bir yerde daha geçiyorsa söylenmez: okunamayan yerde kullanılıyor olabilir
  // {{ tekille('a') }} ya da {{ m(cte_name='a') }}: adım makroya adıyla veriliyor, kullanılıyor
  const makroMetni = res.jinja && res.raw ? (res.raw.match(/\{\{[^]*?\}\}/g) || []).join('\n').toLowerCase() : '';
  const adGeciyor = u => { const st = res.statements[u.stmt], ad = String(u.cte.name || '').toLowerCase(); return (sql.slice(st.s, st.end).toLowerCase().match(/[\w$#@ğüşıöç]+/g) || []).filter(z => z === ad).length > 1; };
  // WITH a AS (…), b AS (UPDATE … FROM a … RETURNING …): a'yı yazan adım okuyor
  const yazanOkuyor = u => { const st = res.statements[u.stmt], z = sql.indexOf(';', st.s), m = sql.slice(st.s, z < 0 ? undefined : z); return /\bRETURNING\b/i.test(m) && new RegExp('\\b(?:FROM|JOIN|USING)\\s+' + String(u.cte.name || '').replace(/[^\w]/g, '\\$&') + '\\b', 'i').test(m); };
  for (const u of res.unusedCtes || []) if (!yazanOkuyor(u) && !(res.jinja && /NULL/.test(u.cte.name || '')) /* flattened_{{ app }} */ && !(u.cte.def.query && u.cte.def.query.returning) /* veri yazan CTE okunmasa da çalışır */ && !(res.issues.length && (adGeciyor(u) || new RegExp('\\b(?:FROM|JOIN)\\s+' + String(u.cte.name || '-').replace(/[^\w]/g, '.') + '\\b', 'i').test(sql))) && !/^as$/i.test(u.cte.name || '') /* {{ paket }} as (…): adı şablondan gelen CTE */ && (!res.statements[u.stmt] || ((readOk(res.statements[u.stmt]) || !adGeciyor(u)) && !new RegExp('\\bDATA\\s*=\\s*' + String(u.cte.name || '-').replace(/[^\w]/g, '.') + '\\b', 'i').test(sql.slice(res.statements[u.stmt].s, res.statements[u.stmt].end)))) && !(u.cte.name && [`'${u.cte.name}'`, `"${u.cte.name}"`].some(x => makroMetni.includes(x.toLowerCase())))) add('unusedCte', 'info' /* sonucu etkilemez */, { stmt: u.stmt, line: u.cte.def.line, s: u.cte.def.s, node: u.cte.node.id }, u.cte.def.kes ? sil({ name: u.cte.name }, u.cte.def.kes.s, u.cte.def.kes.end, true) : { name: u.cte.name });
  // UNION (ALL'sız). UNION DISTINCT açıkça yazılmışsa tekilleştirme istenmiştir, söylenmez
  for (const u of res.unionDistinct || []) if (!/^UNION\s+DISTINCT\b/i.test(sql.slice(u.s, u.s + 40))) add('unionDistinct', 'info', { stmt: u.stmt, line: u.line, s: u.s, node: u.node }, /^UNION\b(?!\s+DISTINCT)/i.test(sql.slice(u.s, u.s + 20)) ? yaz({}, u.s, u.s + 5, sql.slice(u.s, u.s + 5) + ' ALL', false) : {});
  // Belirsiz sütunlar: blok başına tek bulgu
  const amb = new Map();
  for (const a of res.ambiguous || []) { if (/^%\d+$/.test(a.name)) continue; /* SAP sorgu parametresi [%0] */ const k = a.stmt + '|' + a.block; if (!amb.has(k)) amb.set(k, { ...a, names: new Set(), guessed: 0 }); const g = amb.get(k); if (!g.names.has(a.name) && a.guessed) g.guessed++; g.names.add(a.name); }
  for (const a of amb.values()) add('ambiguousCol', 'info', { stmt: a.stmt, line: a.line, s: a.s, node: a.node }, { cols: [...a.names].slice(0, 8).join(', '), more: Math.max(0, a.names.size - 8), guessed: a.guessed });
  // READ UNCOMMITTED yalıtım düzeyi
  for (const st of res.statements) {
    // MERGE … WHEN NOT MATCHED BY SOURCE THEN DELETE: kaynakta olmayan her hedef satırı silinir; kaynak süzülmüşse süzgeç dışı kalan satırlar da gider
    if (st.kind === 'merge' && st.deleteBySource) {
      const ps = res.parsed && res.parsed.statements[st.index];
      const tg = ps && ps.target, sc = ps && ps.from && ps.from[0], on = ps && ps.where;
      const q = tg && sc && on && tg.s != null && sc.s != null ? `SELECT COUNT(*) AS silinecek_satir\nFROM ${src(tg)}\nWHERE NOT EXISTS (SELECT 1 FROM ${src(sc)} WHERE ${src(on)})` : null;
      add('mergeDeleteBySource', st.sourceFiltered ? 'high' : 'mid', { stmt: st.index, line: st.line, s: st.s, node: st.result }, chk({ table: st.target, filtered: !!st.sourceFiltered }, q));
    }
    if (st.kind === 'other' && /ISOLATION\s+LEVEL\s+READ\s+UNCOMMITTED/i.test(sql.slice(st.s, st.end))) add('nolock', /\bsys\.(?:dm_|sysprocesses|all_objects|databases)|\bsysprocesses\b/i.test(sql) ? 'info' : 'mid', { stmt: st.index, line: st.line, s: st.s, node: null }, { table: 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED' });
  }
  if (dialect === 'tsql') {
    const metin = new Map(); // CAST'in içindeki tek sütun: şemaya göre türü, bilinmiyorsa null
    if (res.colType) for (const b of res.blocks) if (b.sel) for (const e of [...b.sel.items.map(it => it.expr), b.sel.where].filter(Boolean)) walk(e, x => { if (x.k === 'cast' && x.e && x.e.k === 'col') { const ty = res.colType(x.e); if (ty && x.e.end != null) metin.set(x.e.end, /char|text|xml|json|uniqueid/i.test(ty) ? (/\(\s*([12]?\d|30)\s*\)/.test(ty) ? 'kisa' : 'metin') : /money|float|real/i.test(ty) || /(decimal|numeric)\s*\(\s*\d+\s*,\s*[1-9]/i.test(ty) ? 'kesir' : 'sayi'); } });
    tsqlRules(res, add, { fx, readOk, kisa: x => { const y = x.replace(/\s+/g, ' ').trim(); return y.length > 90 ? y.slice(0, 89) + '…' : y; }, colKind: s0 => { for (const [e, v] of metin) if (e > s0 && e - s0 < 140 && !/[^\w\[\]"$#\u0080-\uffff ]/.test(sql.slice(s0, e))) return v; return null; } });
  }
  // Haritalanmayan yerdeki bulgu (DDL, yordam koşulu) ardından gelen ilk sorguya yazılır, yoksa öncekine
  const disYer = t => { const S = res.statements, okur = i => !!(S[i] && res.nodes && [...res.nodes.values()].some(n => n.stmt === S[i].index)); let j = S.findIndex((s, i) => !s.assembled && s.end > t.s && okur(i)); if (j < 0) for (j = S.length - 1; j > 0 && !okur(j); j--); if (j < 0 || !okur(j)) j = Math.max(0, S.findIndex(s => s.end > t.s)); return { stmt: j, line: t.line, s: t.s, node: null, dis: true }; };
  const soylenenNull = new Set(F.filter(f => f.rule === 'eqNull').map(f => pos.get(f)));
  if (res.statements.length) kosulNull(res, (r, s, a, p) => { if (!soylenenNull.has(a.s)) add(r, s, a, p); }, { at: disYer, fx });
  // PostgreSQL geçiş betiği. Lehçe tahminse yalnız PostgreSQL işareti varken
  if (dialect === 'postgres' && !res.jinja && (!res.tahmin || (res.detected && res.detected.scores && res.detected.scores.postgres > 0)) && /\b(?:ALTER|CREATE|DROP|REINDEX|VACUUM|CLUSTER|TRUNCATE)\b|\bBEGIN\s*(?:;|TRANSACTION\b|WORK\b)|[\w$]{60}/i.test(sql)) {
    const soylendi = new Set();
    gocKurallari(res, add, { fx, ilk: k => !soylendi.has(k) && !!soylendi.add(k), at: disYer });
  }
  // UPDATE t SET a = 1, a = 2: aynı sütuna iki değer. MySQL ve SQLite sonuncuyu alır, ötekiler hata verir
  for (const b of res.blocks) if (b.dml && /^UPDATE$/i.test(b.dml.kind) && (b.dml.sets || []).length > 1) { // MERGE'in UPDATE ve INSERT kolları aynı sütunu ayrı ayrı yazar
    const gor = new Map(); for (const q of b.dml.sets) { if (!q.col || !q.col.parts || q.col.k !== 'col' || q.col.idx) continue; const ham = src(q.col) || ''; if (/[\[("`]/.test(ham.replace(/^\[[^\]]*\]/, '')) && dialect !== 'tsql') continue; const k = q.col.parts.join('.').toLowerCase().replace(TR_FOLD, trFold); if (gor.has(k)) { add('dupAssign', 'high', { stmt: b.stmt, line: q.col.line || b.line, s: q.col.s ?? b.s, node: b.consumer }, { col: q.col.parts.join('.'), son: dialect === 'mysql' || dialect === 'sqlite' }); break; } gor.set(k, q); }
  }
  // Yinelenenleri ayıkla: aynı yerin (kural, ifade, konum, parametre) iki kez gezilmesi. Konum satır değil karakterdir: satırla ayıklanınca
  // tek satıra yazılmış sorguda iki ayrı UNION tek bulgu oluyor, bulgu sayısı ve puan yazım düzenine göre değişiyordu (27 Aralık 2026).
  // SQL Server izi olmayan metinde (Oracle, Snowflake, dbt) ona özgü yazım uyarıları verilmez
  const YALNIZ_TSQL = new Set(['triggerResult', 'cursorOptions', 'deprecatedSyntax', 'oldTypes', 'typeNoLength', 'decimalNoScale', 'dateLanguage', 'settingOff', 'unicodeLiteral', 'constFunc', 'spPrefix', 'ansiNullsOff']);
  const seen = new Map(); const out = [];
  for (const f of F) {
    if (belirsiz && YALNIZ_TSQL.has(f.rule)) continue;
    if (res.statements[f.stmt] && res.statements[f.stmt].assembled && !res.statements[f.stmt].assembled.full && !disMetin.has(f)) continue; // metnin bir kısmı bilinmiyor: "WHERE yok" gibi bir bulgu bilinmeyeni yok sayardı
    const fix = f.params.fix;
    if (fix && res.statements[f.stmt] && res.statements[f.stmt].dynamic) { if (fix.metin) delete f.params.fix; else { fix.safe = false; fix.dinamik = true; } } // tırnak içindeki SQL'e yazılmaz
    const k = [f.rule, f.stmt, f.line, pos.get(f), JSON.stringify(f.params, (n, v) => n === 'at' ? undefined : v)].join('|');
    if (seen.has(k)) { const f0 = seen.get(k).params.fix; if (f0 && fix) f0.at.push(...fix.at.filter(x => !f0.at.includes(x))); continue; }
    seen.set(k, f); out.push(f);
  }
  out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.stmt - b.stmt || a.line - b.line);
  out.forEach((f, i) => f.id = 'f' + i);
  res.uncheckedFan = unchecked;
  return out;
}

// Tanımsız sayılmayan sözde sütunlar
const PSEUDO_COL = /^(\$|_|metadata\$|sys_)|^(rowid|oid|ctid|xmin|xmax|cmin|cmax|tableoid|rownum|level|rowguidcol|identitycol|excluded|inserted|deleted)$/i;
const isRownum = e => e && e.k === 'fn' && e.u === 'ROWNUM' && e.niladic;
// Oracle'ın doğru "ilk N" kalıbı: SELECT … FROM (SELECT … ORDER BY x) WHERE ROWNUM <= 5 — içteki ORDER BY etkilidir
function rownumOver(res, b, dialect) {
  if (dialect !== 'oracle') return false;
  return res.blocks.some(x => x.sel && x.scope.sources.some(s => s.node.id === b.consumer) && conjuncts(x.sel.where).some(c => { let hit = false; walk(c, y => { if (isRownum(y)) hit = true; }); return hit; }));
}
// Sonuç gövdesinin kol kol sütun sayısı (yıldız ve değişken ataması varsa o kol atlanır)
function widthsOf(body) {
  while (body && (body.type === 'query' || body.type === 'set')) body = body.type === 'query' ? body.body : body.left;
  if (!body) return []; // kolların birbirine uyumu ayrıca denetlenir
  if (body.type === 'values') return body.rows.filter(r => !r.some(e => e && e.k === 'star')).map(r => r.length); // VALUES (NEW.*): sayısı bilinmez
  return body.items && body.items.length && !body.items.some(it => it.star || it.assignVar) ? [body.items.length] : [];
}
// ORDER BY 2 → ad. Yalnız kesin olduğunda: yıldız yok, ad çıktıda bir kez geçiyor, tırnaklı ad aynen korunuyor. Değilse null.
function orderByName(b, sel, src) {
  if (!sel || sel.items.some(it => it.star || it.assignVar)) return null;
  const nm = it => String(it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : '')).toLowerCase().replace(TR_FOLD, trFold);
  const out = [];
  for (const o of b.orderBy) {
    if (!isIntLit(o.e)) { out.push(src(o)); continue; }
    const it = sel.items[+o.e.v - 1]; if (!it || !it.expr) return null;
    let t;
    if (it.alias) { t = it.aliasAt ? src(it.aliasAt) : null; if (!t || t[0] === "'" || sel.items.filter(x => nm(x) === nm(it)).length > 1) return null; }
    else if (it.expr.k === 'col') { t = src(it.expr); if (sel.items.filter(x => x !== it && nm(x) === nm(it)).length) return null; }
    else if (colsOf(it.expr).length) t = src(it.expr); else return null; // sabit: ORDER BY 1 yine sıra numarası olurdu
    out.push(t + src(o).slice(o.e.end - o.s));
  }
  return out.join(', ');
}

// Dış join'in NULL satırlarını sonradan eleyen koşullar. Bakılan yerler: aynı bloğun WHERE'i, sonraki INNER/RIGHT JOIN'lerin
// ON koşulu ve bu bloğu tek başına okuyan dış sorgular. Döner: [{ j, cond, hit, effect, via?, scope? }]
function outerJoinLoss(res, b, dialect, sablonlu = () => false) {
  const out = [], reported = new Set();
  const where = b.sel ? b.sel.where : b.dml ? b.dml.where : null;
  const joins = [...b.joins, ...(b.plusJoins || [])];
  const cache = new Map(); // koşul → kaynakları (çok join × çok koşulda yeniden gezilmesin)
  const info = c => { if (!cache.has(c)) { let plus = false, deep = false; walk(c, x => { if (x.k === 'col' && x.outerPlus) plus = true; if (x.k === 'exists') deep = true; }); cache.set(c, { plus, deep, srcs: srcsOf(c) }); } return cache.get(c); };
  const whereC = conjuncts(where), onC = b.joins.map(j => conjuncts(j.on));
  joins.forEach((j, idx) => {
    const sides = j.yari ? [] : j.kind === 'LEFT' || j.kind === 'OUTER APPLY' ? [[j.right, 'INNER']] : j.kind === 'RIGHT' ? [[j.left, 'INNER']] : j.kind === 'FULL' ? [[j.left, 'LEFT'], [j.right, 'RIGHT']] : [];
    const found = [];
    for (const [side, effect] of sides) {
      if (!side.length) continue;
      const N = new Set(side), hits = [];
      const test = (c, opts = {}, extra = {}) => {
        if (sablonlu(c)) return; // makronun ürettiği koşul bilinmez
        const inf = info(c); if (inf.plus || (!opts.through && !inf.deep && !side.some(s => inf.srcs.has(s)))) return;
        if (!rejectsNulls(c, N, { dialect, ...opts })) return;
        let hit = [...inf.srcs].filter(s => N.has(s)); if (!hit.length) hit = opts.through || inf.deep ? side.slice(0, 1) : [];
        hit = hit.filter(s => !reported.has(s)); if (!hit.length) return;
        if (effect === 'INNER') hit.forEach(s => reported.add(s));
        hits.push({ j, cond: c, hit, effect, ...extra });
      };
      for (const c of whereC) test(c);
      if (!hits.length && !j.plus) for (let k = idx + 1; k < b.joins.length; k++) { const j2 = b.joins[k];
        const inLeft = side.every(s => j2.left.includes(s)), inRight = side.every(s => j2.right.includes(s));
        if (j2.on && ((j2.kind === 'INNER' && (inLeft || inRight)) || (j2.kind === 'RIGHT' && inLeft))) for (const c of onC[k]) test(c, {}, { via: 'join' });
      }
      if (!hits.length && effect === 'INNER' && b.sel && b.sel.having) for (const c of conjuncts(b.sel.having)) test(c, { groups: true }, { via: 'having' });
      if (!hits.length && b.sel) outerScopes(res, b, N, (c, through, scope, only) => only ? rejectsNulls(c, N, { dialect, through }) : test(c, { through }, { via: 'outer', scope }));
      found.push(hits);
    }
    if (sides.length < 2) { for (const h of found) out.push(...(h || [])); return; }
    // FULL JOIN: yalnız bir tarafın boş satırları eleniyorsa sonuç LEFT ya da RIGHT JOIN'e, ikisi birden eleniyorsa INNER'a eşittir
    const [l, r] = [found[0] && found[0][0], found[1] && found[1][0]];
    if (l && r) out.push({ ...l, effect: 'INNER', hit: [...new Set([...l.hit, ...r.hit])] }); else if (l || r) out.push(l || r);
  });
  return out;
}
// b'nin sonucunu tek başına okuyan dış blokların süzgeçleri; through: dıştaki sütunun içteki ifadesi
function outerScopes(res, b, N, visit) {
  const inner = new Map(); // düğüm → blok
  const through = (x) => {
    const n = x.ref.src && x.ref.src.node; const blk = n && inner.get(n.id); if (!blk || !x.ref.keys) return null;
    const items = blk.sel.items, i = n.order.indexOf(x.ref.keys[0]); if (i < 0) return null;
    if (!items.some(it => it.star)) return items[i] && items[i].expr;
    const c = res.cols.get(x.ref.keys[0]);
    if (!c || c.kind !== 'direct' || c.deps.length !== 1) return null;
    const dn = (res.cols.get(c.deps[0].key) || {}).node, ss = blk.scope.sources.filter(s => s.node.id === dn);
    return ss.length === 1 && N.has(ss[0]) ? NUL : null;
  };
  let cur = b;
  for (let hop = 0; hop < 5; hop++) {
    const node = res.nodes.get(cur.consumer);
    if (!node || !['cte', 'derived'].includes(node.kind) || node.recursive || !cur.sel || cur.limit || cur.sel.top) return;
    if ((blokDizini(res).besleyen.get(node.id) || []).length !== 1) return; // UNION kolu
    const users = blokDizini(res).okuyan.get(node.id) || [];
    if (!users.length || users.some(u => u.scope.sources.filter(s => s.node.id === node.id).length !== 1)) return;
    inner.set(node.id, cur);
    if (users.length > 1) { // birkaç yerde okunuyor: ancak her kullanımda süzülüyorsa boş satır hiçbir sonuçta kalmaz
      const firsts = users.map(u => conjuncts(u.sel ? u.sel.where : u.dml ? u.dml.where : null).find(c => visit(c, through, '', true)));
      if (firsts.every(Boolean)) visit(firsts[0], through, node.name || '');
      return;
    }
    const u = users[0], me = u.scope.sources.find(s => s.node.id === node.id), scope = me.alias || me.name || '';
    const w = u.sel ? u.sel.where : u.dml ? u.dml.where : null;
    for (const c of conjuncts(w)) visit(c, through, scope);
    for (const j2 of u.joins) if (j2.on && ((j2.kind === 'INNER' && (j2.left.includes(me) || j2.right.includes(me))) || (j2.kind === 'RIGHT' && j2.left.includes(me)))) for (const c of conjuncts(j2.on)) visit(c, through, scope);
    cur = u;
  }
}

// INSERT INTO x SELECT * FROM x_new / stg_x / x_old: aynı yapıda kurulan ikiz tablo
const IKIZ = /^(new|old|tmp|temp|bak|backup|yedek|yeni|delta|full|stg|stage|staging|copy|kopya)$/;
const kopyaTablo = (hedef, s) => { const k = x => String(x || '').toLowerCase().replace(/[\[\]"`]/g, '').split('.').pop(), h = k(hedef), a = k(s.name); if (s.kind !== 'table' || h === a || Math.min(h.length, a.length) < 4 || /_(old|eski)$|^(old|eski)_/.test(a) /* eski tablo çoğu kez başka yapıdadır */) return false;
  const [u, z] = h.length > a.length ? [h, a] : [a, h]; if ((u.startsWith(z + '_') && IKIZ.test(u.slice(z.length + 1))) || (u.endsWith('_' + z) && IKIZ.test(u.slice(0, -z.length - 1)))) return true;
  const kok = x => { const q = x.lastIndexOf('_'); return q > 2 && IKIZ.test(x.slice(q + 1)) ? x.slice(0, q) : null; }; return !!kok(h) && kok(h) === kok(a); };
const plainCol = c => c.k === 'col' && !!c.ref && !!c.ref.src && !c.ref.srcs && !c.ref.outer;
// sys.objects, tempdb.sys.tables, INFORMATION_SCHEMA.COLUMNS, msdb'nin kendi tabloları
const sistemTablosu = s => !!s && s.kind === 'table' && /(^|\.)(sys|information_schema|pg_catalog)\.|^pg_(?:class|attribute|type|proc|namespace|constraint|index|roles|policies|policy|depend|operator|settings|stat_\w+|tables|views|indexes|extension|enum|trigger|description|database|locks|am|opclass|inherits|sequence|authid|user|cast|aggregate|language|attrdef|collation|event_trigger|publication\w*|matviews)$|^msdb\.|^(?:sys\.)?g?v_?\$|^(dbo\.)?sys(objects|columns|indexes|processes|databases|types|users|comments|depends)$/i.test(String(s.name || '').replace(/[\[\]"]/g, ''));
// Sistem görünümü, geçici tablo, tablo değişkeni ve elle yazılmış VALUES listesi: küçük ve kısa ömürlü. Hız ve "çoğalabilir" uyarıları burada bilgi düzeyindedir
const kucukKaynak = s => sistemTablosu(s) || geciciTablo(s) || (!!s && (s.kind === 'values' || s.kind === 'function' || s.kind === 'func'));
// NOT IN (SELECT name FROM sys.objects): sistem görünümünün kimlik ve ad sütunu NULL olamaz
const sistemAdi = (q, b) => { const it = q.body && q.body.items, e = it && it.length === 1 && it[0].expr; return !!(b && e && e.k === 'col' && b.scope.sources.length && b.scope.sources.every(sistemTablosu) && !b.joins.some(j => j.kind !== 'INNER') && /^(name|object_id|schema_id|column_id|index_id|database_id|session_id|spid|user_type_id|table_name|table_schema|column_name)$/i.test(e.parts[e.parts.length - 1])); };
const geciciTablo = s => !!s && /^((tempdb\.\w*|dbo)\.)?[#@]/i.test(String(s.name || '').replace(/[\[\]"]/g, ''));
const isIdCol = c => /^id$|_id$|[a-zçğıöşü]I[dD]$|^ID$/.test(c.parts[c.parts.length - 1]);
// Verilen ifadelerin satırlarını blok içindeki öteki kaynaklar çoğaltıyor mu? Ara adımda (CTE, alt sorgu) çoğalıp dışarıda
// toplanan sütun için adımın içine girilir; dıştaki gruplama sütunları içeride sabit sayılır.
function fanOf(res, b, args, group, exprKey, hop = 0) {
  const none = Object.assign([], { start: [] });
  const cs = args.flatMap(a => colsOf(a)); if (!cs.length || !cs.every(plainCol) || args.some(counts)) return none;
  const start = [...new Set(cs.map(c => c.ref.src))];
  const conds = [...b.joins.filter(j => ['INNER', 'LEFT', 'RIGHT', 'FULL'].includes(j.kind)).flatMap(j => conjuncts(j.on)), ...(b.plusJoins || []).flatMap(j => j.conds), ...conjuncts(b.sel.where)].filter(c => c.k === 'bin' && c.op === '=');
  const eqs = conds.filter(c => plainCol(c.l) && plainCol(c.r) && c.l.ref.src !== c.r.ref.src).map(c => [c.l, c.r]);
  // USING (sütun): iki taraftaki aynı adlı sütunların eşitliğidir
  const low = s => String(s).toLowerCase().replace(TR_FOLD, trFold);
  for (const j of b.joins) for (const u of j.using || []) for (const R of j.right) for (const L of j.left) if (!L.known || L.colNames.has(low(u))) eqs.push([{ k: 'col', parts: [u], ref: { src: R } }, { k: 'col', parts: [u], ref: { src: L } }]);
  const consts = [...conds.flatMap(c => [[c.l, c.r], [c.r, c.l]]).filter(([c, v]) => plainCol(c) && (v.k === 'lit' || v.k === 'param')).map(x => x[0]), ...group.filter(plainCol)];
  // r.eposta = COALESCE(a.e1, a.e2): r'nin sütunu öteki kaynakların ifadesiyle bağlanmış, satırı seçer
  for (const c of conds) for (const [x, y] of [[c.l, c.r], [c.r, c.l]]) if (plainCol(x) && !plainCol(y) && y.k !== 'lit' && y.k !== 'param' && colsOf(y).length && colsOf(y).every(z => z.ref && z.ref.src && z.ref.src !== x.ref.src)) consts.push(x);
  const ms = eqs.length ? multipliers(res, start, eqs, consts, (blk, e) => exprKey(e)) : [];
  // CROSS JOIN: karşı tarafın bütün satırlarıyla çarpılır (tek satırlık kaynak ve LATERAL hariç)
  const linked = new Set(eqs.flatMap(([x, y]) => [x.ref.src, y.ref.src]));
  for (const j of b.joins) if (j.kind === 'CROSS' && !j.right.some(s => s.srcItem && s.srcItem.lateral)) {
    const other = start.every(s => j.left.includes(s)) ? j.right : start.every(s => j.right.includes(s)) ? j.left : [];
    for (const s of other) if (['table', 'cte', 'derived'].includes(s.kind) && !linked.has(s) && !isSingleRow(res, s) && !group.some(g => plainCol(g) && g.ref.src === s) /* eşik tablosuyla çarpılıp eşiğe göre gruplanmış: her grup bir kez sayar */ && !ms.some(m => m.src === s)) ms.push({ src: s, sure: false, cross: true, from: start[0] });
  }
  ms.start = start;
  if (ms.length || hop > 4 || start.length !== 1 || !['cte', 'derived'].includes(start[0].kind)) return ms;
  const S = start[0], blk = bodyOf(res, S);
  if (!blk || blk.limit || blk.sel.top || blk.sel.distinct || blk.sel.groupBy.length || blk.sel.qualify || blk.sel.items.some(it => it.star || !it.expr || it.expr.over || classify(it.expr) === 'agg')) return ms;
  const inside = c => { const i = S.node.order.indexOf(c.ref.keys && c.ref.keys[0]); return i >= 0 && blk.sel.items[i] ? blk.sel.items[i].expr : null; };
  const es = cs.map(inside); if (es.some(e => !e)) return ms;
  const inn = fanOf(res, blk, es, group.filter(c => plainCol(c) && c.ref.src === S).map(inside).filter(e => e && plainCol(e)), exprKey, hop + 1);
  if (inn.length) { if (!inn.step) inn.step = S.alias || S.name; return inn; }
  if (inn.unknown) ms.unknown = true;
  return ms;
}
// SUM(CASE WHEN … THEN 1 ELSE 0 END) tutar değil satır sayar: COUNT gibi, çift sayım kuralına girmez
const counts = e => e.k === 'case' && [...e.whens.map(w => w.then), e.else].filter(Boolean).every(x => x.k === 'lit');
// Veri sözlüğünde tek satır döndüren Oracle görünümleri
const TEK_SATIR_GORUNUM = /^(sys\.)?(v\$(instance|database|timer)|global_name|dual)$/i;
/** Yalnız tam sayı sabitlerinden oluşan işlemin değeri; değilse null */
const sabitSayi = e => { if (isIntLit(e)) return Number(e.v); if (!e || e.k !== 'bin' || !/^[+\-*]$/.test(e.op)) return null; const a = sabitSayi(e.l), b = sabitSayi(e.r); return a == null || b == null ? null : e.op === '+' ? a + b : e.op === '-' ? a - b : a * b; };
const AYAR_GORUNUM = /(^|\.)(v_?\$(system_)?parameter2?|nls_\w+_parameters|pg_settings|configurations|database_properties)$/i;
function isSingleRow(res, src, derin = 0) {
  // CREATE TEMP TABLE sayi AS (SELECT COUNT(*) AS n FROM t): bu betikte tek satırla kurulan tablo
  if (src && src.kind === 'table' && src.node && src.node.producedBy) { const L = res.blocks.filter(b => b.consumer === src.node.producedBy); if (L.length === 1 && L[0].sel && !L[0].sel.groupBy.length && L[0].sel.items.length && L[0].sel.items.every(it => it.expr && classify(it.expr) === 'agg')) return true; }
  if (src.kind === 'table' && TEK_SATIR_GORUNUM.test(src.name || '')) return true;
  if (src.kind === 'values') { const it = src.srcItem; return !!(it && it.values && it.values.rows.length === 1); }
  if (src.kind !== 'derived' && src.kind !== 'cte') return false;
  const b = (blokDizini(res).besleyen.get(src.node.id) || [])[0];
  if (b && b.sel && ((b.sel.top && res.sql && /^top\s*\(?\s*1\s*\)?$/i.test(res.sql.slice(b.sel.top.s, b.sel.top.end).trim())) || (b.limit && /\b(limit\s+1|first\s+1\s+rows?|first\s+row|next\s+1\s+rows?)\b(?!\s*,)/i.test(res.sql ? res.sql.slice(b.sel.s, (b.sel.end || 0) + 60) : '')))) return true; // LIMIT 1, TOP 1
  if (b && b.sel && !b.scope.sources.length && !(res.setOps || []).some(o => o.node === src.node.id)) return true; // (SELECT @t := 0) x
  return !!(b && b.sel && !(res.setOps || []).some(o => o.node === src.node.id) && !b.sel.groupBy.length && b.sel.items.length && b.sel.items.every(it => it.expr && (classify(it.expr) === 'agg' || classify(it.expr) === 'const')))
    || !!(derin < 5 && b && b.sel && !(res.setOps || []).some(o => o.node === src.node.id) && b.scope.sources.length && !b.sel.hier && b.scope.sources.every(s => ['cte', 'derived'].includes(s.kind) && s !== src && isSingleRow(res, s, derin + 1))); // SELECT ort FROM a; a tek satır
}
function subqueryExcludesNull(q, dialect) {
  const sel = q && q.body && q.body.type === 'select' ? q.body : null;
  if (!sel || sel.items.length !== 1 || !sel.items[0].expr) return false;
  const e = sel.items[0].expr;
  // COALESCE(m.x, 0): yedek değer sabitse alt sorgu NULL döndüremez. Oracle'da boş metin ('') NULL'dur, yedek sayılmaz
  if (e.k === 'fn' && ['COALESCE', 'IFNULL', 'ISNULL', 'NVL'].includes(e.u) && e.args.length > 1 && e.args.some(a => a.k === 'lit' && !nullLit(a) && !(dialect === 'oracle' && isStrLit(a) && a.v === ''))) return true;
  const target = e.k === 'col' ? e.parts[e.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold) : null;
  if (!target) return false;
  if (conjuncts(sel.where).some(c => c.k === 'is' && c.not && c.what === 'NULL' && c.e.k === 'col' && c.e.parts[c.e.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold) === target)) return true;
  // WHERE sid > 0, sid LIKE 'a%', sid BETWEEN 1 AND 9, sid IN (1, 2), sid = s.id: karşılaştırma NULL satırı zaten eler
  const o = c => !!c && c.k === 'col' && c.parts[c.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold) === target && (c.ref && e.ref && c.ref.src && e.ref.src ? c.ref.src === e.ref.src : c.parts.length === e.parts.length);
  return conjuncts(sel.where).some(c => (c.k === 'bin' && /^(=|<>|!=|<|>|<=|>=|LIKE|ILIKE)$/.test(c.op) && (o(c.l) || o(c.r)) && !nullLit(c.l) && !nullLit(c.r)) || (c.k === 'between' && o(c.e)) || (c.k === 'in' && o(c.e) && ((c.list && c.list.length) || (c.query && !c.not))));
}

// T-SQL'e özgü altı kural (30 Aralık 2026): T-SQL Analyzer ile aynı dosyalarda karşılaştırınca eksik çıkanlar.
// Belirteçler üzerinde çalışır: DECLARE, yordam parametresi ve tetikleyici gövdesi sorgu ağacına girmez.

const AD = t => (t ? (t.t === 'word' ? t.u : t.t === 'qid' ? t.v.toUpperCase() : '') : '');
const METIN = new Set(['VARCHAR', 'NVARCHAR', 'VARBINARY']);           // CHAR/BINARY boysuz yazılınca 1'dir; bilerek yazılan bayraklarda yaygın
const KESIR = new Set(['DECIMAL', 'NUMERIC', 'DEC']);
const UZUN_ISLEV = /^(ERROR_MESSAGE|OBJECT_DEFINITION|STRING_AGG|NEWID)$/;
const METIN_ADI = /(name|desc|description|message|text|title|address|path|comment|note|email|url|adi|ad|unvan|aciklama|adres|mesaj|metin)$/i;
const TUTAR_ADI = /(amount|price|cost|rate|balance|ratio|tutar|fiyat|oran|bakiye|maliyet)$/i;
const TOPLU = new Set(['COUNT', 'COUNT_BIG', 'SUM', 'MIN', 'MAX', 'AVG', 'STRING_AGG', 'EXISTS']);

function tsqlRules(res, add, h) {
  const { sql } = res, tk = tokenize(sql, 'tsql');
  const op = (t, v) => !!t && t.t === 'op' && t.v === v;
  const kapanis = i => { let d = 0; for (let j = i; j < tk.length; j++) { if (op(tk[j], '(')) d++; else if (op(tk[j], ')') && --d === 0) return j; } return -1; };
  let si = 0;
  // Parçalardan kurulan dinamik ifadenin konumu metnin yazıldığı satırlardır, sıralı değildir: aramaya girmez
  const sirali = res.statements.filter(s => !s.assembled);
  const yer = t => { while (si + 1 < sirali.length && sirali[si + 1].s <= t.s) si++; const st = sirali[si]; return st ? res.statements.indexOf(st) : 0; };
  // DECLARE ve yordam başlığı haritalanmaz, puana da girmez: bulgu ardından gelen ilk sorguya yazılır (yoksa öncekine)
  const okur = i => { const st = res.statements[i]; return !!st && res.nodes && [...res.nodes.values()].some(n => n.stmt === st.index); };
  const bagla = new Map();
  const ifade = t => { const i = yer(t); if (!bagla.has(i)) { let j = i; while (j < res.statements.length && !okur(j)) j++; if (j >= res.statements.length) { j = i; while (j >= 0 && !okur(j)) j--; } bagla.set(i, j < 0 ? i : j); } return bagla.get(i); };
  const at = t => ({ stmt: ifade(t), line: t.line, s: t.s, node: null, dis: true });
  tsqlRules3(res, add, { ...h, at: t => { si = 0; return at(t); } }); si = 0;
  tsqlDosya(res, add, { ...h, at: t => { si = 0; return at(t); } }); si = 0;
  tsqlRules2(res, add, { ...h, at: t => { si = 0; return at(t); } }); si = 0;
  // CREATE PROCEDURE sp_x: SQL Server sp_ ile başlayan adı önce master'da arar; oradaki aynı adlı yordam çalışır
  for (let i = 0; i < tk.length - 2; i++) if (/^(PROC|PROCEDURE)$/.test(AD(tk[i])) && /^(CREATE|ALTER)$/.test(AD(tk[i - 1]) || '') ) { let j = i + 1; while (op(tk[j + 1], '.')) j += 2; if (tk[j] && /^(word|qid|str)$/.test(tk[j].t) && /^sp_/i.test(tk[j].v) && AD(tk[i - 1]) === 'CREATE' && !tk.slice(i, j).some(x => /^(master|sys)$/i.test(x.v))) { add('spPrefix', 'info', at(tk[j]), { name: tk[j].v }); break; } }
  let tetik = false, imlec = false;
  // Lehçe tahminse yalnız T-SQL işareti varken: PostgreSQL, Snowflake ve Databricks'te uzunluksuz varchar sınırsızdır
  const puan = res.tahmin && res.detected && res.detected.scores, tsqlKesin = !puan || (!/\bCREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b|\bDOUBLE\b(?!\s+PRECISION)|\bBOOLEAN\b|\bLIMIT\s+\d|\{\{/i.test(sql) && Object.entries(puan).every(([k, v]) => k === 'tsql' ? v > 0 : v < puan.tsql));
  const tanimlar = res.statements.filter(s => s.kind === 'create_table'), tabloTanimi = t => tanimlar.some(s => s.s <= t.s && t.s < s.end);
  const islenen = new Set(), degisken = new Map(); // değişken → 'metin' (30'dan uzun olabilir) | 'kisa' | 'sayi' | 'kesir'
  const tur = (i, dnm) => { // i: tür adı; boyu/ölçeği yazılmamışsa bildirir
    const u = AD(tk[i]), n = tk[i + 1];
    if (op(n, '(') || op(n, '.')) return;
    if (METIN.has(u) && dnm.n) add('typeNoLength', dnm.sev, at(tk[i]), { type: tk[i].v.toLowerCase(), n: dnm.n, what: dnm.ne });
    else if (KESIR.has(u) && dnm.kesir) add('decimalNoScale', 'mid', at(tk[i]), { type: tk[i].v.toLowerCase(), what: dnm.ne });
  };
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], u = AD(t);
    if (t.t === 'go') { tetik = imlec = false; degisken.clear(); continue; }
    if (t.t === 'param' && /^@@identity$/i.test(t.v)) { add('atIdentity', 'mid', at(t), h.fx({}, sql.slice(t.s, t.e), 'SCOPE_IDENTITY()', t)); continue; }
    if (u === 'TRIGGER' && ['CREATE', 'ALTER'].includes(AD(tk[i - 1]))) { tetik = true; continue; }
    // CAST(x AS varchar) · TRY_CAST · CONVERT(varchar, x)
    if (['CAST', 'TRY_CAST', 'CONVERT', 'TRY_CONVERT'].includes(u) && t.t === 'word' && op(tk[i + 1], '(')) {
      const k = kapanis(i + 1); if (k < 0) continue;
      const cast = u.endsWith('CAST');
      let ty = -1;
      if (!cast) ty = i + 2; else for (let j = k - 1, d = 0; j > i + 1; j--) { if (op(tk[j], ')')) d++; else if (op(tk[j], '(')) d--; else if (!d && AD(tk[j]) === 'AS') { ty = j + 1; break; } }
      if (ty < 0) continue;
      islenen.add(ty); // (@x AS nvarchar) içindeki @x parametre tanımı değildir
      if (op(tk[ty + 1], '(')) continue;
      const ic = cast ? tk.slice(i + 2, ty - 1) : tk.slice(ty + 2, k), son = ic[ic.length - 1];
      const tek = ic.length === 1 || (ic.length <= 5 && ic.every((x, j) => (j % 2 ? op(x, '.') : x.t === 'word' || x.t === 'qid')));
      if (!tek || !son) { if (ic.some(x => x.t === 'word' && UZUN_ISLEV.test(x.u)) && !ic.some(x => op(x, '(') && /^(LEN|LEFT|RIGHT|DATALENGTH|CHARINDEX)$/.test(AD(tk[tk.indexOf(x) - 1])))) tur(ty, { sev: 'mid', n: 30, ne: 'cast' }); continue; }
      // Türü bilinen değer: metinse kesilir, sayı ya da tarihse 30 karakter yeter. Bilinmiyorsa yalnız adı metin ya da tutar diyorsa söylenir.
      const deg = son.t === 'param' ? degisken.get(son.v.toLowerCase()) : son.t === 'str' ? (son.v.length > 30 ? 'metin' : 'kisa') : son.t === 'num' ? (son.v.includes('.') ? 'kesir' : 'sayi') : h.colKind(son.s);
      const ad = son.t === 'word' || son.t === 'qid' || son.t === 'param' ? son.v : '';
      if (deg === 'metin') tur(ty, { sev: 'mid', n: 30, ne: 'cast' });
      else if (deg === 'kesir') tur(ty, { sev: 'mid', ne: 'cast', kesir: true });
      else if (!deg && METIN.has(AD(tk[ty])) && METIN_ADI.test(ad)) tur(ty, { sev: 'info', n: 30, ne: 'cast' });
      else if (!deg && TUTAR_ADI.test(ad)) tur(ty, { sev: 'mid', ne: 'cast', kesir: true });
      continue;
    }
    // CREATE TABLE t (ad varchar, …): sütunun boyu 1
    if (t.t === 'word' && METIN.has(u) && !op(tk[i + 1], '(') && !op(tk[i + 1], '.') && tk[i - 1] && /^(word|qid)$/.test(tk[i - 1].t) && (op(tk[i - 2], '(') || op(tk[i - 2], ',')) && tsqlKesin && tabloTanimi(t)) { tur(i, { sev: 'mid', n: 1, ne: 'column' }); continue; }
    // DECLARE @a varchar · @a varchar = '…' (parametre): boy 1
    if (t.t === 'param' && t.v[0] === '@' && t.v[1] !== '@') {
      const j = AD(tk[i + 1]) === 'AS' ? i + 2 : i + 1;
      if (islenen.has(j)) continue;
      const boy = op(tk[j + 1], '(') && tk[j + 2] ? tk[j + 2] : null, y = AD(tk[j]);
      if (/^(N?VARCHAR|N?CHAR|N?TEXT|SYSNAME|XML)$/.test(y)) degisken.set(t.v.toLowerCase(), boy && boy.t === 'num' && +boy.v <= 30 || (!boy && /CHAR$/.test(y)) ? 'kisa' : 'metin');
      else if (/^(DECIMAL|NUMERIC|DEC)$/.test(y)) degisken.set(t.v.toLowerCase(), boy && op(tk[j + 3], ',') ? 'kesir' : 'sayi');
      else if (/^(MONEY|SMALLMONEY|FLOAT|REAL)$/.test(y)) degisken.set(t.v.toLowerCase(), 'kesir');
      else if (/^(TINYINT|SMALLINT|INT|INTEGER|BIGINT|BIT|DATE|DATETIME|DATETIME2|SMALLDATETIME|TIME|DATETIMEOFFSET|UNIQUEIDENTIFIER)$/.test(y)) degisken.set(t.v.toLowerCase(), y === 'UNIQUEIDENTIFIER' ? 'metin' : 'sayi');
      if (METIN.has(y) || KESIR.has(AD(tk[j]))) tur(j, { sev: 'high', n: 1, ne: 'var', kesir: true });
    }
    // Tetikleyicide SELECT @x = sütun FROM inserted: çok satırlı güncellemede yalnız bir satır işlenir
    if (tetik && u === 'CURSOR') imlec = true;
    if (tetik && !imlec && u === 'SELECT') {
      let d = 0, atama = null, toplu = false, dal = -1, sinir = false;
      for (let j = i + 1; j < tk.length && j < i + 400; j++) {
        const x = tk[j], xu = AD(x);
        if (x.t === 'go' || op(x, ';')) break;
        if (op(x, '(')) d++; else if (op(x, ')')) { if (--d < 0) break; }
        else if (!d && x.t === 'word' && xu === 'FROM' && dal < 0) dal = j;
        else if (!d && x.t === 'word' && dal < 0 && TOPLU.has(xu) && op(tk[j + 1], '(')) toplu = true;
        else if (!d && dal < 0 && x.t === 'param' && op(tk[j + 1], '=') && !atama) atama = x;
        else if (!d && dal > 0 && x.t === 'word' && ['SELECT', 'UPDATE', 'INSERT', 'DELETE', 'IF', 'SET', 'EXEC', 'END', 'DECLARE'].includes(xu)) break;
        else if (!d && dal > 0 && x.t === 'word' && ['WHERE'].includes(xu)) sinir = true;
        else if (!d && dal > 0 && ['INSERTED', 'DELETED'].includes(xu) && ['FROM', 'JOIN'].includes(AD(tk[j - 1])) && atama && !toplu && !sinir) { add('triggerOneRow', 'mid', at(atama), { v: atama.v, table: xu.toLowerCase() }); break; }
      }
    }
  }
  // INSERT INTO t VALUES (…) / SELECT …: sütun adı yok. Geçici tablo ve tablo değişkeni aynı betikte kurulur, sırası bellidir
  for (const st of res.statements) {
    const ps = st.kind === 'insert' && res.parsed.statements[st.index];
    if (!ps || ps.columns && ps.columns.length || ps.execProc || !ps.query || !ps.query.body || st.dynamic || !st.target || /^[#@]|\.\.#/.test(String(st.target)) || !h.readOk(st)) continue;
    if (/\bDEFAULT\s+VALUES\b/i.test(sql.slice(st.s, st.end)) || (ps.query.body.items || []).some(it => it.star)) continue; // SELECT *: selectStarInsert söyler
    // Hedefin sütunları şemada ve sayısı yazılan değerlerle aynıysa liste hazır verilir. Sayı tutmuyorsa (IDENTITY, hesaplanan sütun) hangisinin atlandığı bilinmez
    const g = ps.query.body, en = g.type === 'values' ? (g.rows.every(r => r.length === g.rows[0].length) ? g.rows[0].length : 0) : g.type === 'select' ? g.items.length : 0, tb = res.tableOf && res.tableOf(ps.target.parts || [ps.target.name]);
    const ad = en && tb && tb.columns.length === en ? tb.columns.map(c => adYaz(c, res.dialect)) : [null], bas = ps.target.s, son = ps.target.end, p = { table: st.target };
    const metin = bas != null && son != null && !res.jinja && ad.every(Boolean) ? sql.slice(bas, son) : '';
    add('insertNoColumns', 'info', { stmt: st.index, line: st.line, s: st.s, node: st.result }, metin.trim() ? { ...p, fix: { from: metin, to: `${metin.trimEnd()} (${ad.join(', ')})${metin.slice(metin.trimEnd().length)}`, safe: true, at: [bas] } } : p);
  }
}

// T-SQL ikinci grup (30 Aralık 2026): yanlış sonuç, yarım kalan işlem ve güvenlik. Her kural gerçek dosyalarda denenip
// zararsız yerde çok söyleyen yazımları dışarıda bırakacak biçimde daraltıldı; biçim kuralı yoktur.
const KARSI = new Set(['=', '<', '>', '<>', '!=', '<=', '>=', '!<', '!>']);
const TOPLAM = /^(COUNT|COUNT_BIG|SUM|MIN|MAX|AVG|STRING_AGG|JSON_ARRAYAGG|JSON_OBJECTAGG|STDEV|STDEVP|VAR|VARP|CHECKSUM_AGG|APPROX_COUNT_DISTINCT|GROUPING|ROW_NUMBER)$/;
const TEK_SATIR_ADI = /(config|setting|param|option|ayar|control|version|system|dual|context|vars?$)/i; // tek satırlık ayar tabloları
const SIMDI = /^(GETDATE|SYSDATETIME|GETUTCDATE|SYSUTCDATETIME|CURRENT_TIMESTAMP)$/;
const TARIH_TURU = /^(DATE|DATETIME|DATETIME2|SMALLDATETIME)$/;

function tsqlRules2(res, add, h) {
  const { sql } = res, hepsi = tokenize(sql, 'tsql'), at = h.at;
  const op = (t, v) => !!t && t.t === 'op' && t.v === v, adMi = t => !!t && (t.t === 'word' || t.t === 'qid');
  const satirBasi = t => { const b = sql.lastIndexOf('\n', t.s - 1) + 1, on = sql.slice(b, t.s); return /^[ \t]*$/.test(on) ? on : null; };
  const partiler = []; { let p = []; for (const t of hepsi) if (t.t === 'go') { partiler.push(p); p = []; } else p.push(t); partiler.push(p); }
  const commitVar = hepsi.some(t => t.t === 'word' && (t.u === 'COMMIT' || t.u === 'ROLLBACK'));
  let unicode = null, unicodeSay = 0;
  for (const tk of partiler) {
    if (!tk.length) continue;
    const kap = i => { let d = 0; for (let j = i; j < tk.length; j++) { if (op(tk[j], '(')) d++; else if (op(tk[j], ')') && --d === 0) return j; } return -1; };
    const var_ = u => tk.some(t => t.t === 'word' && t.u === u);
    // Parti bir yordamsa parametreleri: ad → tür
    const y0 = tk.findIndex((t, i) => /^(PROC|PROCEDURE|FUNCTION)$/.test(AD(t)) && /^(CREATE|ALTER)$/.test(AD(tk[i - 1])));
    const y1 = y0 < 0 ? -1 : tk.findIndex((t, i) => i > y0 && AD(t) === 'AS' && tk[i - 1] && tk[i - 1].t !== 'param');
    const tanim = new Map(), param = new Set();
    tk.forEach((t, i) => {
      if (t.t !== 'param' || t.v[0] !== '@' || t.v[1] === '@') return;
      const j = AD(tk[i + 1]) === 'AS' ? i + 2 : i + 1, tur = AD(tk[j]);
      if (!/^(N?VARCHAR|N?CHAR|SYSNAME|N?TEXT|DATE|DATETIME|DATETIME2|SMALLDATETIME|FLOAT|REAL)$/.test(tur) || AD(tk[i - 1]) === 'CAST' || (op(tk[i - 1], '(') && /CAST$/.test(AD(tk[i - 2])))) return;
      const ad = t.v.toLowerCase(), boy = op(tk[j + 1], '(') && tk[j + 2] && tk[j + 2].t === 'num' ? +tk[j + 2].v : null;
      if (!tanim.has(ad)) tanim.set(ad, { tur, boy });
      if (y0 >= 0 && i > y0 && i < y1 && /CHAR$|SYSNAME|TEXT/.test(tur)) param.add(ad);
    });
    const calistirir = tk.some((t, i) => (/^(EXEC|EXECUTE)$/.test(AD(t)) && op(tk[i + 1], '(')) || AD(t) === 'SP_EXECUTESQL');
    // Çalıştırılan metin değişkenleri: EXEC(@sql), sp_executesql @sql. Parametre QUOTENAME/REPLACE'ten geçirilip yeniden atanmışsa temizdir
    const calisan = new Set();
    tk.forEach((t, i) => { if (/^(EXEC|EXECUTE)$/.test(AD(t)) && op(tk[i + 1], '(')) { const k = kap(i + 1); for (let j = i + 2; j < k; j++) if (tk[j].t === 'param') calisan.add(tk[j].v.toLowerCase()); } if (AD(t) === 'SP_EXECUTESQL') { const j = op(tk[i + 1], ']') ? i + 2 : i + 1, k = tk[j] && tk[j].t === 'param' && op(tk[j + 1], '=') ? j + 2 : j; if (tk[k] && tk[k].t === 'param') calisan.add(tk[k].v.toLowerCase()); } // ilk değer çalışan metindir, sonrakiler parametre
      if (t.t === 'param' && op(tk[i + 1], '=') && /^(QUOTENAME|REPLACE|PARSENAME)$/.test(AD(tk[i + 2]))) param.delete(t.v.toLowerCase()); });
    let atomik = var_('TRY') || var_('XACT_ABORT') || tk.some(t => t.t === 'param' && /^@@(error|trancount)$/i.test(t.v));
    const soylendi = new Set(), ilk = k => !soylendi.has(k) && !!soylendi.add(k); // partide bir kez söylenir
    const enj = calistirir && param.size ? enjeksiyon(tk, param, calisan, kap) : []; // yordam başına tek uyarı: parametrelerin hepsi aynı iletide
    if (enj.length) add('sqlInjection', 'mid', at(enj[0]), { v: [...new Map(enj.map(x => [x.v.toLowerCase(), x.v])).values()].join(', ') });

    for (let i = 0; i < tk.length; i++) {
      const t = tk[i], u = AD(t), n = tk[i + 1], o = tk[i - 1];
      // ISNULL(@kisa, 'daha uzun metin'): sonuç ilk değerin boyunda kesilir (COALESCE kesmez)
      if (t.t === 'word' && u === 'ISNULL' && op(n, '(') && tk[i + 2] && tk[i + 2].t === 'param' && op(tk[i + 3], ',') && tk[i + 4] && tk[i + 4].t === 'str' && op(tk[i + 5], ')')) {
        const v = tanim.get(tk[i + 2].v.toLowerCase());
        if (v && v.boy && /CHAR$/.test(v.tur) && tk[i + 4].v.length > v.boy) { const son = tk[i + 5].e; add('isnullTruncate', 'high', at(t), h.fx({ v: tk[i + 2].v, n: v.boy, lit: tk[i + 4].v.slice(0, 40), cut: tk[i + 4].v.slice(0, v.boy) }, sql.slice(t.s, son), 'COALESCE' + sql.slice(t.e, son), t)); }
      }
      // (SELECT sütun FROM t): tek değer beklenen yerde, WHERE/TOP/toplam yok
      if (op(t, '(') && AD(n) === 'SELECT' && o) {
        const oo = tk[i - 2], islev = op(o, '(') && /^(ISNULL|COALESCE|NULLIF|CAST|CONVERT)$/.test(AD(oo));
        const deger = (o.t === 'op' && (KARSI.has(o.v) || /^[+\-*/]$/.test(o.v))) || islev || ((op(o, ',') || AD(o) === 'SELECT') && derinSelect(tk, i));
        const k = deger ? kap(i) : -1;
        if (k > 0) {
          let d = 0, from = -1, kotu = false, virgul = 0;
          for (let j = i + 2; j < k; j++) {
            const x = tk[j], xu = AD(x);
            if (op(x, '(')) { if (from < 0 && TOPLAM.test(AD(tk[j - 1]))) kotu = true; d++; } else if (op(x, ')')) d--;
            else if (!d) { if (x.t === 'word' && /^(TOP|WHERE|UNION|EXCEPT|INTERSECT|GROUP|HAVING|JOIN|APPLY|FOR|DISTINCT)$/.test(xu)) kotu = true; else if (x.t === 'word' && xu === 'FROM') from = j; else if (from < 0 && op(x, ',')) virgul++; else if (from < 0 && op(x, '*') && AD(tk[j - 1]) === 'SELECT') kotu = true; }
            if (kotu) break;
          }
          const sonra = from > 0 ? tk.slice(from + 1, k) : [];
          if (!kotu && from > 0 && !virgul && adMi(sonra[0]) && !sonra.some(x => op(x, '(') || op(x, ',')) && !/^(#|sys$|inserted$|deleted$|information_schema$)/i.test(sonra[0].v) && !sonra.some(x => adMi(x) && TEK_SATIR_ADI.test(x.v))) {
            const tablo = tabloAdi(sonra); if (new RegExp('(^|[\\s,;])\\[?' + String(tablo).replace(/[^\w]/g, '.') + '\\]?\\s*(\\([^()]*\\)\\s*)?AS\\s*\\(', 'i').test(sql.slice(0, t.s))) return; // kaynak bir CTE: kaç satır verdiği adından anlaşılmaz
            if (!/^NULL$/i.test(tablo)) add('scalarManyRows', /(^|\.)sys\./i.test(tablo) ? 'info' : 'mid', at(n), { table: tablo, expr: h.kisa(sql.slice(t.s, tk[k].e)) });
          }
        }
      }
      // SELECT @x = sütun FROM t: WHERE/TOP yok, hangi satırın değeri kaldığı belli değil
      if (t.t === 'word' && u === 'SELECT' && n && n.t === 'param' && op(tk[i + 2], '=') && !op(o, '(') && AD(o) !== 'FOR') {
        let d = 0, from = -1, kotu = false, ayni = false, sutun = false, j = i + 3;
        for (; j < tk.length; j++) {
          const x = tk[j], xu = AD(x);
          if (op(x, ';')) break;
          if (op(x, '(')) { if (from < 0 && TOPLAM.test(AD(tk[j - 1]))) kotu = true; d++; } else if (op(x, ')')) { if (--d < 0) break; }
          else if (x.t === 'param' && from < 0 && x.v.toLowerCase() === n.v.toLowerCase()) ayni = true;
          else if (!d && x.t === 'word') {
            if (xu === 'FROM') from = j; else if (/^(WHERE|TOP|GROUP|HAVING|JOIN|UNION|APPLY|PIVOT)$/.test(xu)) { kotu = true; break; }
            else if ((from < 0 || j > from + 1) && /^(SELECT|SET|IF|ELSE|END|BEGIN|EXEC|EXECUTE|INSERT|UPDATE|DELETE|DECLARE|PRINT|RETURN|WHILE|RAISERROR|MERGE|OPEN|COMMIT|WITH|TRUNCATE|DROP|CREATE)$/.test(xu) && !(from < 0 && xu === 'END') && !(xu === 'WITH' && op(tk[j + 1], '('))) break; // WITH (NOLOCK) tablo ipucudur, yeni ifade değil
            else if (from < 0 && !op(tk[j + 1], '(') && xu !== 'NULL') sutun = true;
          } else if (!d && x.t === 'qid' && from < 0) sutun = true;
          else if (!d && from > 0 && op(x, ',')) kotu = true;
        }
        const s = from > 0 ? tk.slice(from + 1, j) : [];
        if (from > 0 && !kotu && !ayni && sutun && adMi(s[0]) && !s.some(x => adMi(x) && /^(sys|information_schema)$/i.test(x.v)) && !/^(#|sys$|inserted$|deleted$|information_schema$|openjson|openquery|openrowset)/i.test(s[0].v) && !op(tk[from + 2], '(') && !s.some(x => op(x, '(') || (adMi(x) && TEK_SATIR_ADI.test(x.v))) && !tk.slice(0, i).some((x, q) => adMi(x) && x.v.toLowerCase() === s[0].v.toLowerCase() && ((AD(tk[q + 1]) === 'AS' && op(tk[q + 2], '(')) || (op(tk[q + 1], '(') && AD(tk[kap(q + 1) + 1]) === 'AS'))) /* WITH ad (sütun) AS (…) */) add('assignManyRows', 'mid', at(n), { v: n.v, table: tabloAdi(s), ...(s.some(x => x.t === 'word' && x.u === 'ORDER') ? { sirali: true } : {}) });
      }
      // '31.12.2026' / '01/02/2026': günün ve ayın yeri oturum diline bağlı
      if (t.t === 'str' && /^\d{1,2}[./-]\d{1,2}[./-]\d{4}(\s|$)/.test(t.v)) {
        const oo = tk[i - 2], v = oo && oo.t === 'param' ? tanim.get(oo.v.toLowerCase()) : null;
        const cevir = (op(o, '(') && /CAST$/.test(AD(oo)) && AD(n) === 'AS' && TARIH_TURU.test(AD(tk[i + 2]))) || (op(o, ',') && TARIH_TURU.test(AD(oo)) && /CONVERT$/.test(AD(tk[i - 4])) && op(n, ')'));
        const bitis = AD(o) === 'BETWEEN' || (AD(o) === 'AND' && oo && oo.t === 'str' && AD(tk[i - 3]) === 'BETWEEN');
        const karsi = o && o.t === 'op' && KARSI.has(o.v) && ((v && TARIH_TURU.test(v.tur)) || (TARIH_TURU.test(AD(oo)) && !op(tk[i - 1], ',')) || (adMi(oo) && /(date|time|tarih|zaman|gun|day)/i.test(oo.v)));
        const [a, b, y] = t.v.split(/[./\-\s]/); if (+a !== +b && (cevir || bitis || karsi)) { const iki = +a <= 12 && +b <= 12; add('dateLanguage', 'mid', at(t), { lit: t.v, two: iki, a: `${y}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`, b: `${y}-${a.padStart(2, '0')}-${b.padStart(2, '0')}` }); }
      }
      if (t.t === 'word' && u === 'BEGIN' && /^(TRAN|TRANSACTION)$/.test(AD(n))) {
        let yaz = 0; for (let j = i + 2; j < tk.length && !(tk[j].t === 'word' && tk[j].u === 'COMMIT'); j++) if (tk[j].t === 'word' && /^(INSERT|UPDATE|DELETE|MERGE)$/.test(tk[j].u) && !/^(ON|FOR|AFTER|OF|THEN)$/.test(AD(tk[j - 1])) && !op(tk[j + 1], '(')) yaz++;
        if (!commitVar) { if (ilk('commit')) add('tranNoCommit', 'mid', at(t), {}); }
        else if (!atomik && yaz >= 2 && var_('COMMIT')) if (ilk('catch')) add('tranNoCatch', 'mid', at(t), { n: yaz });
        // Aynı işlemde iki veritabanına yazma: UPDATE db1.dbo.t …; UPDATE db2.dbo.t …
        const vt = new Map(); for (let j = i + 2; j < tk.length && !(tk[j].t === 'word' && /^(COMMIT|ROLLBACK)$/.test(tk[j].u)); j++) {
          if (!(tk[j].t === 'word' && /^(INSERT|UPDATE|DELETE|MERGE)$/.test(tk[j].u))) continue;
          let k = j + 1; while (tk[k] && /^(INTO|FROM)$/.test(AD(tk[k]))) k++;
          if (adMi(tk[k]) && op(tk[k + 1], '.') && (op(tk[k + 2], '.') || (adMi(tk[k + 2]) && op(tk[k + 3], '.') && adMi(tk[k + 4]) && !op(tk[k + 5], '.'))) && !/^(tempdb)$/i.test(tk[k].v)) vt.set(tk[k].v.toLowerCase(), tk[k].v);
        }
        if (commitVar && vt.size > 1 && ilk('ikiVt')) add('crossDbTran', 'info', at(t), { dbs: [...vt.values()].slice(0, 4).join(', ') });
      }
      // IF koşul ⏎ ifade1 ⏎ ifade2: iki satır da içerden yazılmış ama BEGIN yok
      if (t.t === 'word' && (u === 'IF' || u === 'ELSE' || u === 'WHILE') && satirBasi(t) != null && !(u === 'IF' && /^[^;]{0,300}?\bTHEN\b/i.test(sql.slice(t.e, t.e + 320))) /* PL/SQL: IF … THEN … END IF */ && !(u === 'WHILE' && /^[^\n;]*\bDO\s*(?:\n|$)/i.test(sql.slice(t.e, t.e + 400))) /* MySQL: WHILE … DO … END WHILE */) {
        const g0 = satirBasi(t); let d = 0, a = -1; // IF @debug = 1 PRINT … ⏎ EXEC …: PRINT'le başlayan bilerek yazılmıştır
        for (let j = i + 1; j < tk.length; j++) { if (op(tk[j], '(')) d++; else if (op(tk[j], ')')) d--; else if (!d && tk[j].t === 'word' && /^(PRINT|SET|EXEC|EXECUTE|RAISERROR|DELETE|UPDATE|INSERT|BEGIN|SELECT|IF|RETURN|DECLARE|WITH|DROP|CREATE|TRUNCATE|THROW|GOTO|BREAK|ALTER|MERGE|FETCH|CONTINUE)$/.test(tk[j].u)) { a = j; break; } }
        const A = tk[a], g1 = A && /^(SET|EXEC|EXECUTE|DELETE|UPDATE|INSERT)$/.test(A.u) ? satirBasi(A) : null;
        if (g1 != null && g1.startsWith(g0) && g1.length > g0.length) {
          d = 0;
          for (let j = a + 1; j < tk.length; j++) {
            if (op(tk[j], '(')) d++; else if (op(tk[j], ')')) d--;
            const B = tk[j]; if (d || B.t !== 'word') continue;
            const g2 = satirBasi(B); if (g2 == null) continue;
            if (g2.length <= g0.length) break; // blok bitti
            if (/^(PRINT|SET|EXEC|EXECUTE|DELETE|UPDATE|INSERT|SELECT|RETURN|RAISERROR)$/.test(B.u) && g2 === g1 && !(B.u === 'SET' && A.u === 'UPDATE') && !(A.u === 'INSERT' && /^(SELECT|EXEC|EXECUTE)$/.test(B.u)) && !/^(UNION|ALL|EXCEPT|INTERSECT|AS|ELSE)$/.test(AD(tk[j - 1])) && !op(tk[j - 1], ',') && !/\n[ \t\r]*\n/.test(sql.slice(tk[j - 1].e, B.s))) { add('ifNoBegin', 'mid', at(B), { kw: u, a: h.kisa(sql.slice(A.s, tk[Math.min(a + 5, tk.length - 1)].e)), b: h.kisa(sql.slice(B.s, tk[Math.min(j + 5, tk.length - 1)].e)) }); }
            break;
          }
        }
      }
      // PASSWORD = 'gerçek değer'
      if (t.t === 'str') {
        const m = /\b(?:pwd|password)\s*=\s*([^;'"\s]+)/i.exec(t.v), deger = AD(tk[i - 2]) === 'PASSWORD' && op(o, '=') ? t.v : m ? m[1] : null;
        if (deger && deger.length >= 4 && !/[<>*{}]|\$\(|^@|^\?+$|^x+$|password|parola|sifre|secret|your|example|change/i.test(deger)) if (ilk('par' + deger)) add('hardPassword', 'mid', at(t), {});
        // Batı ve Türkçe dil sayfalarında olmayan harf, başında N yok. ğ, ş, İ söylenmez: Türkçe veritabanında bozulmaz
        if (sql[t.s] === "'" && /[\p{L}]/u.test(t.v.replace(/[\x00-\xffğĞıİşŞŒœŠšŽžŸƒ]/g, '')) && o && ((o.t === 'op' && (KARSI.has(o.v) || o.v === ',' || o.v === '(')) || AD(o) === 'LIKE')) { unicodeSay++; if (!unicode) unicode = t; }
      }
      // DECLARE @Password … = 'MySecret123', SET @ApiKey = 'sk-…'
      if (t.t === 'str' && op(o, '=')) {
        let g = i - 2; if (tk[g] && tk[g].t !== 'param') { if (op(tk[g], ')')) while (g > 0 && !op(tk[g], '(')) g--; if (op(tk[g], '(')) g--; g--; }
        const v = tk[g]; if (v && v.t === 'param' && /(password|passwd|pwd|parola|sifre|secret|api_?key|access_?key|auth_?token|access_?token)$/i.test(v.v) && t.v.length >= 6 && /\d/.test(t.v) && !/[\s<>*{}@%]|\$\(|^x+$|your|example|change/i.test(t.v) && (AD(tk[g - 1]) === 'DECLARE' || AD(tk[g - 1]) === 'SET' || op(tk[g - 1], ',')) && ilk('par' + t.v)) add('hardPassword', 'mid', at(t), {});
      }
      // IF @x = @x
      if (t.t === 'param' && n && n.t === 'op' && /^(=|<>|!=)$/.test(n.v) && tk[i + 2] && tk[i + 2].t === 'param' && tk[i + 2].v.toLowerCase() === t.v.toLowerCase() && !(tk[i + 3] && tk[i + 3].t === 'op' && /^[+\-*/%&|^.]/.test(tk[i + 3].v))) {
        if (/^(IF|AND|OR|WHERE|WHEN|WHILE|NOT)$/.test(AD(o)) || (op(o, '(') && /^(IF|AND|OR|WHERE|WHEN|WHILE|NOT)$/.test(AD(tk[i - 2])))) add('selfCompare', 'high', at(t), { expr: sql.slice(t.s, tk[i + 2].e), ne: n.v !== '=', v: true });
        else if (AD(o) === 'SET' && n.v === '=') add('noEffect', 'mid', at(t), { kind: 'assign', expr: sql.slice(t.s, tk[i + 2].e) });
      }
      // EXISTS (SELECT COUNT(*) …): GROUP BY'sız toplama hep bir satır verir, koşul hep doğru
      if (t.t === 'word' && u === 'EXISTS' && op(n, '(') && AD(tk[i + 2]) === 'SELECT' && tk[i + 3] && /^(COUNT|COUNT_BIG|SUM|MAX|MIN|AVG)$/.test(AD(tk[i + 3])) && op(tk[i + 4], '(')) {
        const k = kap(i + 1), c = kap(i + 4), f = AD(tk[c + 1]) === 'FROM' ? c + 1 : AD(tk[c + 2]) === 'FROM' ? c + 2 : AD(tk[c + 3]) === 'FROM' && AD(tk[c + 1]) === 'AS' ? c + 3 : -1; let d = 0;
        if (k > 0 && c > 0 && f > 0 && !tk.slice(f, k).some(x => { if (op(x, '(')) d++; else if (op(x, ')')) d--; return !d && x.t === 'word' && /^(GROUP|HAVING|UNION|EXCEPT|INTERSECT|OFFSET)$/.test(x.u); })) add('existsAggregate', 'high', at(t), { fn: AD(tk[i + 3]), not: AD(o) === 'NOT' });
      }
      if (t.t === 'word' && u === 'NOT' && AD(n) === 'NOT') add('noEffect', 'mid', at(t), { kind: 'not' });
      // HASHBYTES('MD5', …): kırılmış özet; SQL Server 2016'dan beri kullanımdan kalkıyor
      if (t.t === 'word' && u === 'HASHBYTES' && op(n, '(') && tk[i + 2] && tk[i + 2].t === 'str' && /^(MD2|MD4|MD5|SHA|SHA1)$/i.test(tk[i + 2].v)) if (ilk('ozet')) add('weakHash', 'info', at(t), { alg: tk[i + 2].v.toUpperCase() });
      // (SELECT COUNT(*) …) > 0: var mı diye bakmak için bütün satırlar sayılıyor
      if (op(t, '(') && AD(n) === 'SELECT' && /^COUNT(_BIG)?$/.test(AD(tk[i + 2])) && op(tk[i + 3], '(') && /^(IF|WHERE|AND|OR|WHEN|NOT|WHILE)$/.test(AD(o))) {
        const c = kap(i + 3), k = kap(i); if (k > 0 && AD(tk[c + 1]) === 'FROM' && tk[k + 1] && tk[k + 2] && ((/^(>|<>|!=|=)$/.test(tk[k + 1].v) && tk[k + 2].v === '0') || (tk[k + 1].v === '>=' && tk[k + 2].v === '1')) && !tk.slice(i + 1, k).some(x => /^(GROUP|HAVING)$/.test(AD(x)))) add('countExists', 'info', at(tk[i + 2]), { yok: tk[k + 1].v === '=' });
      }
      if (t.t === 'word' && u === 'CURSOR' && adMi(o) && AD(tk[i - 2]) === 'DECLARE') {
        const ad = o.v.toLowerCase(), gecen = f => tk.some((x, j) => AD(x) === f && ((adMi(tk[j + 1]) && tk[j + 1].v.toLowerCase() === ad) || (AD(tk[j + 1]) === 'GLOBAL' && adMi(tk[j + 2]) && tk[j + 2].v.toLowerCase() === ad)));
        if (gecen('OPEN') && !hepsi.some((x, j) => AD(x) === 'DEALLOCATE' && adMi(hepsi[j + 1]) && hepsi.slice(j + 1, j + 3).some(z => adMi(z) && z.v.toLowerCase() === ad)) && AD(n) !== 'LOCAL') add('cursorLeak', 'mid', at(o), { name: o.v });
        // FETCH … INTO değişken sayısı, imlecin sütun sayısını tutmuyor
        let f = -1; for (let j = i + 1; j < Math.min(tk.length, i + 14); j++) if (AD(tk[j]) === 'FOR' && AD(tk[j + 1]) === 'SELECT') { f = j + 2; break; }
        if (f > 0) {
          let d = 0, say = 1, bilinmez = false, j = f; for (; j < tk.length; j++) { const x = tk[j]; if (op(x, '(')) d++; else if (op(x, ')')) d--; else if (!d && op(x, ',')) say++; else if (!d && op(x, '*') && (op(tk[j - 1], '.') || op(tk[j - 1], ',') || /^(SELECT|DISTINCT)$/.test(AD(tk[j - 1])))) bilinmez = true; else if (!d && x.t === 'word' && x.u === 'FROM') break; }
          if (!bilinmez && j < tk.length) for (let q = j; q < tk.length && !(AD(tk[q]) === 'CURSOR' && adMi(tk[q - 1]) && tk[q - 1].v.toLowerCase() === ad); q++) if (AD(tk[q]) === 'FETCH') { // aynı adla yeniden kurulan imleç ayrı sayılır
            let r = q + 1; while (r < q + 8 && tk[r] && AD(tk[r]) !== 'INTO') r++; if (AD(tk[r]) !== 'INTO' || !adMi(tk[r - 1]) || tk[r - 1].v.toLowerCase() !== ad) continue; let c = 0, z = r + 1; while (tk[z] && tk[z].t === 'param') { c++; if (!op(tk[z + 1], ',')) break; z += 2; } if (c && c !== say) add('fetchMismatch', 'high', at(tk[q]), { name: o.v, cols: say, vars: c }); }
        }
      }
      if (t.t === 'word' && u === 'ROWCOUNT' && AD(o) === 'SET' && n && !(n.t === 'num' && +n.v === 0) && !tk.slice(i + 1).some((x, j, L) => AD(x) === 'ROWCOUNT' && AD(L[j - 1]) === 'SET' && L[j + 1] && L[j + 1].v === '0')) add('rowcountLeft', 'mid', at(t), { n: n.v });
      // DATEDIFF(YEAR, dogum_tarihi, GETDATE()): yaş değil, yılbaşı sayısı
      if (t.t === 'word' && u === 'DATEDIFF' && op(n, '(') && /^(YEAR|YY|YYYY)$/.test(AD(tk[i + 2]))) {
        const k = kap(i + 1), ic = tk.slice(i + 3, k); if (k > 0 && ic.some(x => (adMi(x) || x.t === 'param') && /(birth|dob$|dogum|doğum)/i.test(x.v)) && ic.some(x => SIMDI.test(AD(x)) || x.t === 'param') && !op(tk[k + 1], '-') && !tk.slice(Math.max(0, i - 6), i).some(x => AD(x) === 'DATEADD')) add('ageByYear', 'mid', at(t), { expr: h.kisa(sql.slice(t.s, tk[k].e)) });
      }
      // Tutar için FLOAT; TEXT/NTEXT/IMAGE
      if ((adMi(t) || t.t === 'param') && adMi(n) && (o && (op(o, '(') || op(o, ',') || /^(DECLARE|ADD)$/.test(AD(o))))) {
        const k = op(tk[i + 2], '(') ? tk[i + 5] : tk[i + 2], son = !k || op(k, ',') || op(k, ')') || op(k, '=') || op(k, ';') || /^(NOT|NULL|DEFAULT|CONSTRAINT|COLLATE|PRIMARY|IDENTITY|CHECK)$/.test(AD(k));
        if (son && /^(FLOAT|REAL)$/.test(AD(n)) && /(amount|price|balance|salary|tutar|fiyat|bakiye|maliyet|ucret|maas)$/i.test(t.v)) add('floatMoney', 'mid', at(t), { col: t.v, type: n.v.toLowerCase() });
        else if (son && /^(TEXT|NTEXT|IMAGE)$/.test(AD(n))) if (ilk('eski' + AD(n))) add('oldTypes', 'info', at(n), { type: n.v.toLowerCase(), to: AD(n) === 'IMAGE' ? 'varbinary(max)' : AD(n) === 'NTEXT' ? 'nvarchar(max)' : 'varchar(max)' });
      }
      if (t.t === 'word' && u === 'ANSI_NULLS' && AD(n) === 'OFF' && !tk.slice(Math.max(0, i - 6), i).some(x => AD(x) === 'DATABASE')) if (ilk('ansi')) add('ansiNullsOff', 'mid', at(t), {});
    }
  }
  if (unicode) add('unicodeLiteral', 'info', at(unicode), h.fx({ lit: unicode.v.slice(0, 40), n: unicodeSay }, sql.slice(unicode.s, unicode.e), 'N' + sql.slice(unicode.s, unicode.e), unicode));
}
// Yordam parametresi çalıştırılan metne ulaşıyor mu: atamalar izlenir (@ara → @sql, CONCAT, UPPER, DECLARE @sql … =).
// QUOTENAME, REPLACE(@p, …) ve sayıya çevirme temizler; REPLACE'in yerine koyduğu metin ve alt sorgunun SELECT listesi taşır; CASE koşulundaki parametre metne girmez.
const GECIRIR = /^(CONCAT|CONCAT_WS|UPPER|LOWER|LTRIM|RTRIM|TRIM|ISNULL|COALESCE|LEFT|RIGHT|SUBSTRING|N?VARCHAR|N?CHAR)$/;
const SQL_SOZ = /\b(select|where|from|and|or|order\s+by|exec|update|delete|insert|like|join|in)\b/i;
function enjeksiyon(tk, param, calisan, kap) {
  const op = (t, v) => !!t && t.t === 'op' && t.v === v, ad = t => t.v.toLowerCase(), METIN = /^(N?VARCHAR|N?CHAR|SYSNAME|N?TEXT)$/;
  // a..b arasındaki ifadenin metne taşıdığı parametreler
  const tasinan = (a, b) => {
    const out = [], yig = [{ gec: true }]; let kosul = 0, sql = false;
    for (let j = a; j < b; j++) {
      const x = tk[j], u = AD(x), son = yig[yig.length - 1], ust = son.gec;
      if (op(x, '(')) {
        const f = AD(tk[j - 1]), k = kap(j), alt = AD(tk[j + 1]) === 'SELECT'; let gec = ust;
        if (/^(TRY_)?CAST$/.test(f)) { let q = k - 1; while (q > j && AD(tk[q]) !== 'AS') q--; gec = ust && METIN.test(AD(tk[q + 1])); }
        else if (/^(TRY_)?CONVERT$/.test(f)) gec = ust && METIN.test(AD(tk[j + 1]));
        else if (f === 'REPLACE') { yig.push({ gec: false, rep: ust, sira: 0 }); continue; }
        else if (tk[j - 1] && (tk[j - 1].t === 'word' || tk[j - 1].t === 'qid') && !/^(THEN|ELSE|AS|EXEC|EXECUTE|SELECT)$/.test(f)) gec = ust && GECIRIR.test(f) && !op(tk[j - 2], '.');
        yig.push({ gec, alt });
      } else if (op(x, ')')) { if (yig.length > 1) yig.pop(); }
      else if (son.rep != null && op(x, ',')) son.gec = son.rep && ++son.sira === 2;
      else if (son.alt && u === 'FROM') son.gec = false;
      else if (u === 'WHEN' || (u === 'CASE' && AD(tk[j + 1]) !== 'WHEN')) kosul++;
      else if (u === 'THEN') kosul = 0;
      else if (x.t === 'str') { if (SQL_SOZ.test(x.v)) sql = true; }
      else if (x.t === 'param' && ust && !kosul) out.push(x);
    }
    return { out, sql };
  };
  const atama = [], bul = []; // { v, out, sql }
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i];
    if (/^(EXEC|EXECUTE)$/.test(AD(t)) && op(tk[i + 1], '(')) { const r = tasinan(i + 2, kap(i + 1)); if (r.sql) bul.push(...r.out.filter(x => param.has(ad(x)))); continue; }
    if (!op(t, '=') && !op(t, '+=')) continue;
    let g = i - 1; if (op(t, '=') && op(tk[g], '+')) g--;
    if (tk[g] && tk[g].t !== 'param') { // DECLARE @x NVARCHAR(100) = …
      if (op(tk[g], ')')) while (g > 0 && !op(tk[g], '(')) g--; if (op(tk[g], '(')) g--;
      if (AD(tk[g - 1]) === 'AS') g--; g--; if (!tk[g] || tk[g].t !== 'param' || !/^DECLARE$/.test(AD(tk[g - 1])) && !op(tk[g - 1], ',')) continue;
    } else if (!tk[g] || !/^(SET|SELECT)$/.test(AD(tk[g - 1])) && !op(tk[g - 1], ',')) continue;
    let d = 0, j = i + 1, c = 0;
    for (; j < tk.length; j++) { const x = tk[j], u = AD(x); if (op(x, '(')) d++; else if (op(x, ')')) { if (--d < 0) break; } else if (d) continue; else if (op(x, ',') || op(x, ';')) break; else if (u === 'CASE') c++; else if (u === 'END' && c) c--; else if (!c && x.t === 'word' && /^(FROM|WHERE|SELECT|SET|IF|ELSE|END|BEGIN|EXEC|EXECUTE|INSERT|UPDATE|DELETE|DECLARE|PRINT|RETURN|WHILE|RAISERROR|THROW|MERGE|OPEN|FETCH|WITH|COMMIT|OPTION|ORDER|GROUP|TRUNCATE|DROP|CREATE)$/.test(u)) break; }
    atama.push({ v: ad(tk[g]), ...tasinan(i + 1, j) });
  }
  // Çalışan metne giden değişkenler, geriye doğru
  const giden = new Set(calisan); for (let n = -1; n !== giden.size;) { n = giden.size; for (const a of atama) if (giden.has(a.v)) for (const x of a.out) if (!param.has(ad(x))) giden.add(ad(x)); }
  for (const a of atama) if (a.sql && giden.has(a.v)) bul.push(...a.out.filter(x => param.has(ad(x)) && ad(x) !== a.v)); // @sql = @sql + …: çalışacak metin zaten dışarıdan geliyor
  return bul.filter(x => !/quoted/i.test(x.v)).sort((x, y) => x.s - y.s);
}
// (SELECT …) bir SELECT listesinin parçası mı (VALUES, IN, FROM listesi değil)
function derinSelect(tk, i) {
  let d = 0; for (let j = i - 1; j >= 0 && j > i - 600; j--) { const x = tk[j]; if (x.t === 'op' && x.v === ')') d++; else if (x.t === 'op' && x.v === '(') { if (d === 0) return false; d--; } else if (!d && x.t === 'word') { if (x.u === 'SELECT') return true; if (/^(FROM|WHERE|VALUES|BY|IN|INTO|ON|EXEC)$/.test(x.u)) return false; } }
  return false;
}
const tabloAdi = s => { let a = ''; for (const x of s) { if (x.t === 'word' && /^(AS|WITH|ORDER|OPTION)$/.test(x.u)) break; if (x.t === 'op' && x.v === '.') a += '.'; else if (a && !a.endsWith('.')) break; else if (x.t === 'word' || x.t === 'qid') a += x.v; else break; } return a; };

// T-SQL üçüncü grup (31 Aralık 2026). Yaygın bir denetim aracının yayımladığı 128 kurallık listeyle karşılaştırınca
// eksik çıkanlardan, çalışırken hata veren ya da veriyi etkileyenler. Biçim ve adlandırma kuralları bilerek alınmadı.
// Belirteçler üzerinde çalışır: yordam çağrısı, imleç ve ALTER sorgu ağacına girmez.

const soz_ = (t, ...u) => !!t && t.t === 'word' && u.includes(t.u);
const imL = (t, v) => !!t && t.t === 'op' && t.v === v;
const adBu = t => !!t && (t.t === 'word' || t.t === 'qid');
const kucuk = x => String(x).toLowerCase();
const SAYISAL = /^(TINYINT|SMALLINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|DEC|MONEY|SMALLMONEY|FLOAT|REAL)$/;
// İfade başlatan sözcükler: EXEC çağrısı burada biter
const BASLAR = /^(SELECT|SET|IF|ELSE|END|BEGIN|EXEC|EXECUTE|INSERT|UPDATE|DELETE|DECLARE|PRINT|RETURN|WHILE|RAISERROR|THROW|MERGE|OPEN|CLOSE|FETCH|DEALLOCATE|COMMIT|ROLLBACK|WITH|TRUNCATE|DROP|CREATE|ALTER|GOTO|BREAK|CONTINUE|USE|GRANT|REVOKE|DENY|WAITFOR|SAVE|AS|CATCH|TRY)$/;
const KALKTI = { 'eq*': '*= / =*', compute: 'COMPUTE', fastfirstrow: 'FASTFIRSTROW', password: 'BACKUP … WITH PASSWORD', concurrency: 'DBCC CONCURRENCYVIOLATION', readonlyfg: 'MODIFY FILEGROUP … READONLY' };
const ESKI_TABLO = /^(SYSOBJECTS|SYSCOLUMNS|SYSINDEXES|SYSINDEXKEYS|SYSUSERS|SYSCOMMENTS|SYSDEPENDS|SYSFOREIGNKEYS|SYSREFERENCES|SYSTYPES|SYSPROCESSES|SYSDATABASES|SYSLOGINS|SYSFILES|SYSFILEGROUPS|SYSPERMISSIONS|SYSMEMBERS|SYSALTFILES|SYSLOCKINFO)$/;
const ESKI_YORDAM = { SP_ADDUSER: 'CREATE USER', SP_DROPUSER: 'DROP USER', SP_ADDLOGIN: 'CREATE LOGIN', SP_DROPLOGIN: 'DROP LOGIN', SP_GRANTLOGIN: 'CREATE LOGIN … FROM WINDOWS', SP_ADDROLE: 'CREATE ROLE', SP_DROPROLE: 'DROP ROLE', SP_ADDROLEMEMBER: 'ALTER ROLE … ADD MEMBER', SP_DROPROLEMEMBER: 'ALTER ROLE … DROP MEMBER', SP_ADDSRVROLEMEMBER: 'ALTER SERVER ROLE … ADD MEMBER', SP_DROPSRVROLEMEMBER: 'ALTER SERVER ROLE … DROP MEMBER', SP_GRANTDBACCESS: 'CREATE USER', SP_REVOKEDBACCESS: 'DROP USER', SP_ADDTYPE: 'CREATE TYPE', SP_DROPTYPE: 'DROP TYPE', SP_DBOPTION: 'ALTER DATABASE … SET', SP_ATTACH_DB: 'CREATE DATABASE … FOR ATTACH', SP_DBCMPTLEVEL: 'ALTER DATABASE … SET COMPATIBILITY_LEVEL', SP_BINDRULE: 'CHECK', SP_BINDEFAULT: 'DEFAULT', SP_CHANGEOBJECTOWNER: 'ALTER SCHEMA … TRANSFER' };

function tsqlRules3(res, add, h) {
  const { sql } = res, hepsi = tokenize(sql, 'tsql'), at = h.at;
  const soylendi = new Set(), ilk = k => !soylendi.has(k) && !!soylendi.add(k);
  const partiler = []; { let p = []; for (const t of hepsi) if (t.t === 'go') { partiler.push(p); p = []; } else p.push(t); partiler.push(p); }
  const satirda = (a, b) => /\n/.test(sql.slice(a.e, b.s));
  // Bu dosyada kurulan yordamlar: ad → parametreler. İki kez farklı kurulan ya da yalnız dinamik metinde geçen denetlenmez
  const yordam = new Map();
  const adOku = (tk, i) => { const parca = []; let j = i; for (;;) { if (adBu(tk[j])) { parca.push(kucuk(tk[j].v)); j++; } else if (imL(tk[j], '.') && parca.length) parca.push('dbo'); else break; if (imL(tk[j], '.')) j++; else break; } return { parca, son: j }; }; // ad, sema.ad, db..ad
  const anahtar = p => (p.length > 1 ? p.slice(-2) : ['dbo', p[0]]).join('.');
  partiler.forEach((tk, pi) => {
    tk.forEach((t, i) => {
      if (!soz_(t, 'PROC', 'PROCEDURE') || !(soz_(tk[i - 1], 'CREATE') || soz_(tk[i - 1], 'ALTER'))) return;
      const { parca, son } = adOku(tk, i + 1); if (!parca.length || parca.length > 2) return;
      const ps = []; let j = son, d = 0, bekle = true, tamam = false;
      for (; j < tk.length; j++) {
        const x = tk[j];
        if (imL(x, '(')) { if (!ps.length && !d) continue; d++; } else if (imL(x, ')')) { if (d) d--; } // CREATE PROC p (@a int): dıştaki ayraç parametre listesinindir
        else if (d) continue;
        else if (x.t === 'param' && bekle) { const tj = soz_(tk[j + 1], 'AS') ? j + 2 : j + 1; ps.push({ ad: kucuk(x.v), tur: AD(tk[tj]), varsayilan: false, cikis: false }); bekle = false; j = tj; }
        else if (imL(x, ',')) bekle = true;
        else if (imL(x, '=') && ps.length) ps[ps.length - 1].varsayilan = true;
        else if (soz_(x, 'OUT', 'OUTPUT') && ps.length) ps[ps.length - 1].cikis = true;
        else if (soz_(x, 'VARYING') && ps.length) ps[ps.length - 1].cikis = true;
        else if (soz_(x, 'AS')) { tamam = true; break; }
        else if (soz_(x, 'WITH', 'FOR')) { while (j < tk.length && !soz_(tk[j], 'AS')) { if (soz_(tk[j], 'EXECUTE', 'EXEC') && soz_(tk[j + 1], 'AS')) j += 2; j++; } tamam = j < tk.length; break; }
      }
      if (!tamam) return;
      const k = anahtar(parca), imza = JSON.stringify(ps), once = yordam.get(k);
      yordam.set(k, once && once.imza !== imza && !(once.bos || !ps.length) ? { belirsiz: true } : once && !ps.length ? once : { ps, imza, bos: !ps.length, parti: pi });
    });
  });

  for (const tk of partiler) {
    if (!tk.length) continue;
    const kap = i => { let d = 0; for (let j = i; j < tk.length; j++) { if (imL(tk[j], '(')) d++; else if (imL(tk[j], ')') && --d === 0) return j; } return tk.length; };
    const kur = tk.findIndex((t, i) => soz_(t, 'PROC', 'PROCEDURE', 'FUNCTION', 'TRIGGER', 'VIEW') && /^(CREATE|ALTER|OR)$/.test(AD(tk[i - 1])));
    const govde = kur < 0 ? -1 : tk.findIndex((t, i) => i > kur && soz_(t, 'AS') && tk[i - 1] && tk[i - 1].t !== 'param' && !soz_(tk[i - 1], 'EXECUTE', 'EXEC'));
    const tur = kur < 0 ? '' : AD(tk[kur]).slice(0, 4);
    const dinamik = tk.some((t, i) => (soz_(t, 'EXEC', 'EXECUTE') && imL(tk[i + 1], '(')) || AD(t) === 'SP_EXECUTESQL');
    const s0 = tk[0].s, s1 = tk[tk.length - 1].e;

    // Kullanılmayan değişken, parametre, tablo değişkeni. Ad metnin içinde (dinamik SQL) geçiyorsa kullanılıyor sayılır
    {
      const parti = sql.slice(s0, s1), say = new Map();
      for (const m of parti.matchAll(/@@?[\w$#\u0080-\uffff]+/g)) say.set(kucuk(m[0]), (say.get(kucuk(m[0])) || 0) + 1);
      let decl = false, d = 0; const olmayan = [], prm = [];
      for (let i = 0; i < tk.length; i++) {
        const t = tk[i];
        if (soz_(t, 'DECLARE')) { decl = true; d = 0; if (tk[i + 1] && tk[i + 1].t === 'param' && say.get(kucuk(tk[i + 1].v)) === 1) olmayan.push(tk[i + 1]); continue; }
        if (!decl) continue;
        if (imL(t, '(')) d++; else if (imL(t, ')')) d--; else if (imL(t, ';') || (!d && t.t === 'word' && BASLAR.test(t.u) && !soz_(t, 'AS'))) { decl = false; continue; }
        else if (!d && imL(t, ',') && tk[i + 1] && tk[i + 1].t === 'param' && say.get(kucuk(tk[i + 1].v)) === 1) olmayan.push(tk[i + 1]);
      }
      if (tur === 'PROC' && govde > 0) for (let i = kur; i < govde; i++) if (tk[i].t === 'param' && (adBu(tk[i - 1]) || imL(tk[i - 1], ',') || imL(tk[i - 1], '(')) && say.get(kucuk(tk[i].v)) === 1) prm.push(tk[i]);
      const adlar = l => l.slice(0, 6).map(x => x.v).join(', ') + (l.length > 6 ? ' …' : '');
      const bos = govde > 0 && tk.length - govde < 12; // gövdesi boş taslak yordam
      if (olmayan.length) add('unusedDecl', 'info', at(olmayan[0]), { names: adlar(olmayan), n: olmayan.length, kind: 'var' });
      if (prm.length && !bos) add('unusedDecl', 'info', at(prm[0]), { names: adlar(prm), n: prm.length, kind: 'param' });
    }

    // İmleç: tanımlanmadan ya da açılmadan kullanım. Yalnız yordam içinde (betikte başka partide tanımlanmış olabilir)
    if (tur === 'PROC' || tur === 'TRIG') {
      const tanimli = new Set(), acilan = new Set(), ayarli = new Map();
      tk.forEach((t, i) => { if (soz_(t, 'CURSOR') && tk[i - 1]) { const n = soz_(tk[i - 1], 'INSENSITIVE', 'SCROLL') ? (soz_(tk[i - 2], 'INSENSITIVE', 'SCROLL') ? tk[i - 3] : tk[i - 2]) : tk[i - 1]; if (adBu(n)) { tanimli.add(kucuk(n.v)); ayarli.set(kucuk(n.v), i); } } if (soz_(t, 'OPEN') && adBu(tk[i + 1])) acilan.add(kucuk((soz_(tk[i + 1], 'GLOBAL') ? tk[i + 2] : tk[i + 1] || {}).v)); });
      if (!dinamik) for (let i = Math.max(govde, 0); i < tk.length; i++) {
        const t = tk[i]; if (!soz_(t, 'OPEN', 'FETCH', 'CLOSE', 'DEALLOCATE')) continue;
        if (tk[i - 1] && (soz_(tk[i - 1], 'AND', 'OR', 'BY') || imL(tk[i - 1], '.') || imL(tk[i - 1], ','))) continue;
        let j = i + 1;
        if (soz_(t, 'OPEN') && soz_(tk[j], 'SYMMETRIC', 'MASTER', 'KEY')) continue; if (soz_(t, 'CLOSE') && soz_(tk[j], 'SYMMETRIC', 'ALL', 'MASTER')) continue;
        if (soz_(t, 'FETCH')) { if (soz_(tk[j], 'NEXT', 'PRIOR', 'FIRST', 'LAST', 'ABSOLUTE', 'RELATIVE')) { if (tk[j + 1] && (tk[j + 1].t === 'num' || (tk[j + 1].t === 'param' && !soz_(tk[j], 'NEXT')))) { if (soz_(tk[j + 2], 'ROWS', 'ROW')) continue; j++; } j++; } if (soz_(tk[j], 'ROWS', 'ROW')) continue; if (soz_(tk[j], 'FROM')) j++; }
        if (soz_(tk[j], 'GLOBAL')) continue;
        const n = tk[j]; if (!adBu(n) || (n.t === 'word' && BASLAR.test(n.u))) continue;
        const ad = kucuk(n.v);
        if (!tanimli.has(ad)) { if (ilk('imlec' + ad + s0)) add('cursorState', 'high', at(t), { name: n.v, kind: 'undeclared', cmd: t.u }); }
        else if (soz_(t, 'FETCH', 'CLOSE') && !acilan.has(ad)) { if (ilk('imlecac' + ad + s0)) add('cursorState', 'high', at(t), { name: n.v, kind: 'closed', cmd: t.u }); }
      }
      for (let i = 0; i < tk.length; i++) if (soz_(tk[i], 'CURRENT') && soz_(tk[i + 1], 'OF') && adBu(tk[i + 2])) {
        const k = ayarli.get(kucuk(tk[i + 2].v)); if (k == null) continue;
        const f = tk.findIndex((x, q) => q > k && soz_(x, 'FOR')); if (tk.slice(k, f).some(x => soz_(x, 'READ_ONLY', 'FAST_FORWARD', 'STATIC'))) add('cursorState', 'high', at(tk[i]), { name: tk[i + 2].v, kind: 'readonly', cmd: 'CURRENT OF' });
      }
    }
    // İmleç SELECT * ile kurulmuş, FETCH … INTO değişkenlere okuyor: tabloya sütun eklenince durur
    tk.forEach((t, i) => {
      if (!soz_(t, 'CURSOR') || !adBu(tk[i - 1])) return; let f = -1; for (let j = i + 1; j < i + 14 && tk[j]; j++) if (soz_(tk[j], 'FOR') && soz_(tk[j + 1], 'SELECT')) { f = j + 2; break; }
      if (f > 0 && imL(tk[f], '*') && soz_(tk[f + 1], 'FROM') && adBu(tk[f + 2]) && !/^[#@]/.test(tk[f + 2].v) && tk.some((x, q) => q > f && soz_(x, 'INTO') && tk[q + 1] && tk[q + 1].t === 'param' && adBu(tk[q - 1]) && kucuk(tk[q - 1].v) === kucuk(tk[i - 1].v))) add('cursorState', 'mid', at(tk[i - 1]), { name: tk[i - 1].v, kind: 'star', cmd: 'FETCH' });
    });

    // ROLLBACK var, BEGIN TRAN yok (yordamda): çağıranın işlemini de geri alır
    if (tur === 'PROC' && govde > 0 && !dinamik) {
      const r = tk.findIndex((t, i) => i > govde && soz_(t, 'ROLLBACK') && !(adBu(tk[i + 1]) && soz_(tk[i + 1], 'TRAN', 'TRANSACTION') && adBu(tk[i + 2]) && !BASLAR.test(AD(tk[i + 2]))));
      if (r > 0 && !tk.some((t, i) => (soz_(t, 'BEGIN', 'SAVE') && soz_(tk[i + 1], 'TRAN', 'TRANSACTION')) || (t.t === 'param' && kucuk(t.v) === '@@trancount') || soz_(t, 'XACT_STATE', 'IMPLICIT_TRANSACTIONS'))) add('rollbackNoBegin', 'mid', at(tk[r]), {});
    }

    for (let i = 0; i < tk.length; i++) {
      const t = tk[i], u = AD(t), n = tk[i + 1], o = tk[i - 1];
      // EXEC yordam …: imzası bu dosyada yazılı
      if (soz_(t, 'EXEC', 'EXECUTE') && n && !imL(n, '(') && !soz_(n, 'AS') && !soz_(o, 'WITH', 'GRANT', 'DENY', 'REVOKE', ',') && !imL(o, ',')) {
        const j0 = n.t === 'param' && imL(tk[i + 2], '=') ? i + 3 : i + 1;
        if (adBu(tk[j0])) {
          const { parca, son } = adOku(tk, j0), y = parca.length && parca.length <= 2 ? yordam.get(anahtar(parca)) : null;
          if (y && y.ps) {
            const arg = []; let j = son, bitti = false;
            while (j < tk.length && !bitti) {
              const x = tk[j]; if (imL(x, ';') || (x.t === 'word' && BASLAR.test(x.u))) break;
              const a = { t: x, ad: null, deger: null, cikis: false }; // [@ad =] değer [OUTPUT]
              if (x.t === 'param' && imL(tk[j + 1], '=')) { a.ad = kucuk(x.v); j += 2; }
              if (imL(tk[j], '-') || imL(tk[j], '+')) j++;
              a.deger = tk[j]; if (!a.deger || !['param', 'str', 'num', 'word', 'qid'].includes(a.deger.t)) { bitti = true; arg.length = 0; arg.bozuk = true; break; }
              j++; if (soz_(tk[j], 'OUT', 'OUTPUT')) { a.cikis = true; j++; }
              arg.push(a); if (imL(tk[j], ',')) { j++; continue; }
              if (tk[j] && !imL(tk[j], ';') && !imL(tk[j], ')') && !(tk[j].t === 'word' && BASLAR.test(tk[j].u)) && !(adBu(tk[j]) && satirda(tk[j - 1], tk[j]))) arg.bozuk = true;
              break;
            }
            if (!arg.bozuk) {
              const ad = parca.join('.'), say = (kind, tt, x = {}) => add('procCall', kind === 'output' || kind === 'varType' ? 'mid' : 'high', at(tt), { proc: ad, kind, ...x });
              const adsiz = arg.findIndex((a, q) => !a.ad && arg.slice(0, q).some(b => b.ad)), bilinmez = arg.find(a => a.ad && !y.ps.some(p => p.ad === a.ad));
              if (bilinmez) say('unknown', bilinmez.t, { arg: bilinmez.t.v });
              else if (adsiz >= 0) say('order', arg[adsiz].t);
              else if (arg.length > y.ps.length) say('many', t, { n: arg.length, m: y.ps.length });
              else {
                const verilen = new Map(arg.map((a, q) => [a.ad || (y.ps[q] || {}).ad, a]));
                const eksik = y.ps.filter(p => !p.varsayilan && !verilen.has(p.ad) && !/^(CURSOR)$/.test(p.tur) && SQLTUR.test(p.tur)); // tablo türü parametre verilmezse boş gelir
                if (eksik.length) say('missing', t, { arg: eksik.map(p => p.ad).join(', ') });
                for (const p of y.ps) {
                  const a = verilen.get(p.ad); if (!a) continue;
                  if (a.deger.t === 'str' && SAYISAL.test(p.tur) && a.deger.v.trim() && !/^[\s$]*[+-]?[\d.,]+(e[+-]?\d+)?\s*$/i.test(a.deger.v)) say('type', a.t, { arg: p.ad, type: kucuk(p.tur), val: h.kisa(a.deger.v).slice(0, 40) });
                  if (a.deger.t === 'param' && !a.cikis && /^(?:DECIMAL|NUMERIC|DEC|MONEY|SMALLMONEY|FLOAT|REAL|TINYINT|SMALLINT|INT|INTEGER|BIGINT|DATE|DATETIME|DATETIME2|SMALLDATETIME)$/.test(p.tur)) { // metin değişken sayı ya da tarih parametresine: çevrilemeyen ilk değerde durur
                    const k = tk.findIndex(x => x.t === 'param' && kucuk(x.v) === kucuk(a.deger.v)); // tanımlandığı yer; CAST(@yil AS char(4)) tanım değildir
                    if (k > 0 && k < i && !(imL(tk[k - 1], '(') && /CAST$/.test(AD(tk[k - 2]))) && /^N?(VAR)?CHAR$/.test(AD(tk[soz_(tk[k + 1], 'AS') ? k + 2 : k + 1]))) say('varType', a.t, { arg: p.ad, type: kucuk(p.tur), v: a.deger.v });
                  }
                  if (a.cikis && !p.cikis) say('notOutput', a.t, { arg: p.ad });
                  // Değişken yalnız DECLARE edilmiş (değer verilmemiş), çağrıdan sonra okunuyor: sonucu alması beklenmiş
                  const once = tk.slice(0, i).filter(x => x.t === 'param' && kucuk(x.v) === kucuk(a.deger.v)), dj = once.length === 1 ? tk.indexOf(once[0]) : -1;
                  if (!a.cikis && p.cikis && dj > 0 && soz_(tk[dj - 1], 'DECLARE') && !tk.slice(dj, i).some((x, q, L) => imL(x, '=') && !L.slice(0, q).some(z => imL(z, ',') || imL(z, ';'))) && tk.slice(j).some(x => x.t === 'param' && kucuk(x.v) === kucuk(a.deger.v))) say('output', a.t, { arg: p.ad, v: a.deger.v });
                }
              }
            }
          }
        }
      }
      // ALTER TABLE t ADD s tür NOT NULL (DEFAULT yok): tabloda satır varsa hata verir
      if (soz_(t, 'ALTER') && soz_(n, 'TABLE') && adBu(tk[i + 2])) {
        const { parca, son } = adOku(tk, i + 2);
        if (soz_(tk[son], 'ADD') && adBu(tk[son + 1]) && !/^#/.test(parca[parca.length - 1]) && !soz_(tk[son + 1], 'CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'DEFAULT', 'INDEX', 'PERIOD') && !imL(tk[son + 1], '(')) {
          let j = son + 1, d = 0, bas = son + 1; const bak = (a, b) => {
            const p = tk.slice(a, b); if (!adBu(p[0]) || soz_(p[0], 'CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'INDEX', 'PERIOD') || !adBu(p[1])) return;
            const nn = p.findIndex((x, q) => soz_(x, 'NOT') && soz_(p[q + 1], 'NULL') && !soz_(p[q - 1], 'IS'));
            if (nn > 0 && !p.some(x => soz_(x, 'DEFAULT', 'IDENTITY', 'ROWVERSION', 'TIMESTAMP', 'GENERATED', 'AS')) && !soz_(p[0], 'COLUMN') && ilk('nn' + parca.join('.') + kucuk(p[0].v))) add('addNotNull', 'mid', at(p[0]), { table: parca.join('.'), col: p[0].v });
          };
          for (; j < tk.length; j++) { const x = tk[j]; if (imL(x, '(')) d++; else if (imL(x, ')')) { if (--d < 0) break; } else if (!d && imL(x, ',')) { bak(bas, j); bas = j + 1; } else if (imL(x, ';') || (!d && x.t === 'word' && BASLAR.test(x.u) && !soz_(x, 'AS', 'WITH', 'SET'))) break; }
          const kurulan = hepsi.some((x, q) => hepsi[q].s < t.s && soz_(x, 'CREATE') && soz_(hepsi[q + 1], 'TABLE') && anahtar(adOku(hepsi, q + 2).parca.slice(-2)) === anahtar(parca.slice(-2)));
          if (!kurulan) bak(bas, j);
        }
        // WITH NOCHECK ADD CONSTRAINT … FOREIGN KEY: eldeki satırlar denetlenmez, iyileştirici kısıta güvenmez
        if (soz_(tk[son], 'WITH') && soz_(tk[son + 1], 'NOCHECK') && soz_(tk[son + 2], 'ADD')) {
          const c = soz_(tk[son + 3], 'CONSTRAINT') && adBu(tk[son + 4]) ? tk[son + 4] : null, ic = tk.slice(son + 3, son + 9);
          if (ic.some(x => soz_(x, 'FOREIGN', 'CHECK')) && !(c && hepsi.some((x, q) => soz_(x, 'CHECK') && soz_(hepsi[q + 1], 'CHECK') && soz_(hepsi[q + 2], 'CONSTRAINT') && hepsi[q + 3] && (soz_(hepsi[q + 3], 'ALL') || kucuk(hepsi[q + 3].v) === kucuk(c.v))))) add('noCheck', 'mid', at(tk[son + 1]), { table: parca.join('.'), name: c ? c.v : '' });
        }
      }
      // Aşağıdakiler bilgi düzeyindedir: sonuç doğru, iş gereksiz yavaş ya da okuyanı yanıltır
      if (tur === 'TRIG' && i > govde && soz_(t, 'PRINT') && !tk.slice(kur, govde).some((x, q, L) => soz_(x, 'ON') && soz_(L[q + 1], 'DATABASE', 'ALL')) && ilk('tprint' + s0)) add('triggerResult', 'info', at(t), { kind: 'print' });
      if (soz_(t, 'CURSOR') && soz_(tk[i - 2], 'DECLARE') && adBu(o)) {
        const f = tk.findIndex((x, q) => q > i && soz_(x, 'FOR')), sec = tk.slice(i + 1, f < 0 ? i + 1 : f), c = kucuk(o.v), guncel = tk.some((x, q) => soz_(x, 'CURRENT') && soz_(tk[q + 1], 'OF') && tk[q + 2] && kucuk(tk[q + 2].v) === c), geri = tk.some((x, q) => soz_(x, 'FETCH') && soz_(tk[q + 1], 'PRIOR', 'FIRST', 'LAST', 'ABSOLUTE', 'RELATIVE'));
        if (f > 0 && !guncel && !geri && !sec.some(x => soz_(x, 'FAST_FORWARD', 'STATIC', 'READ_ONLY', 'KEYSET', 'DYNAMIC', 'SCROLL')) && ilk('cop')) add('cursorOptions', 'info', at(o), { name: o.v });
      }
      if (soz_(t, 'SET') && !tk.slice(Math.max(0, i - 4), i).some(x => soz_(x, 'DATABASE')) && soz_(n, 'ANSI_PADDING', 'QUOTED_IDENTIFIER', 'CONCAT_NULL_YIELDS_NULL')) { // betiğin sonunda eski ayara dönen OFF sayılmaz: ardından bir şey kuruluyor olmalı
        const q = hepsi.indexOf(t); let j = q + 1, off = false; while (hepsi[j] && (hepsi[j].t === 'word' || (hepsi[j].t === 'op' && hepsi[j].v === ',')) && !soz_(hepsi[j], 'ON', 'OFF')) j++; off = soz_(hepsi[j], 'OFF');
        const ad = n.u, tekrar = hepsi.findIndex((x, z) => z > j && soz_(x, 'SET') && soz_(hepsi[z + 1], ad)), ara = hepsi.slice(j, tekrar < 0 ? undefined : tekrar);
        if (off && ara.some((x, z) => soz_(x, 'CREATE', 'ALTER') && soz_(ara[z + 1], 'TABLE', 'PROC', 'PROCEDURE', 'VIEW', 'FUNCTION', 'TRIGGER', 'INDEX')) && ilk('set' + ad)) add('settingOff', 'info', at(t), { name: ad });
        if (tur === 'PROC' && i > govde && ad === 'QUOTED_IDENTIFIER' && ilk('ici' + s0)) add('settingOff', 'info', at(t), { name: ad, kind: 'inside' });
      }
      if ((tur === 'PROC' || tur === 'TRIG') && i > govde && soz_(t, 'SET') && ((soz_(n, 'ANSI_WARNINGS', 'ANSI_PADDING', 'CONCAT_NULL_YIELDS_NULL') && soz_(tk[i + 2], 'OFF')) || (soz_(n, 'NUMERIC_ROUNDABORT') && soz_(tk[i + 2], 'ON'))) && ilk('ic' + n.u)) add('settingOff', 'info', at(t), { name: n.u, kind: 'run', to: tk[i + 2].u });
      // CREATE TABLE #gecici (… CONSTRAINT ad …): kısıt adı tempdb'de tektir, aynı anda ikinci oturum hata alır
      if (soz_(t, 'CREATE', 'ALTER') && soz_(n, 'TABLE') && adBu(tk[i + 2]) && /^#[^#]/.test(tk[i + 2].v)) {
        const bas = i + 3, bit = soz_(t, 'CREATE') ? (imL(tk[bas], '(') ? kap(bas) : bas) : Math.min(tk.length, bas + 6);
        for (let j = bas; j < bit; j++) if (soz_(tk[j], 'CONSTRAINT') && adBu(tk[j + 1]) && !soz_(tk[j - 1], 'DROP', 'CHECK', 'NOCHECK')) { if (soz_(tk[j + 2], 'FOREIGN', 'REFERENCES')) continue; add('tempConstraint', 'mid', at(tk[j + 1]), { table: tk[i + 2].v, name: tk[j + 1].v }); break; }
      }
      // CREATE TABLE #gecici (… REFERENCES …): SQL Server geçici tabloda yabancı anahtarı kurmaz
      if (soz_(t, 'CREATE') && soz_(n, 'TABLE') && adBu(tk[i + 2]) && /^#/.test(tk[i + 2].v) && imL(tk[i + 3], '(')) { const r = tk.slice(i + 4, kap(i + 3)).find(x => soz_(x, 'REFERENCES')); if (r) add('noEffect', 'info', at(r), { kind: 'fk', table: tk[i + 2].v }); }
      // CREATE TABLE: anahtar, tekil ya da kümelenmiş dizin yok (dosyanın hiçbir yerinde)
      if (soz_(t, 'CREATE') && soz_(n, 'TABLE') && adBu(tk[i + 2])) {
        const { parca, son } = adOku(tk, i + 2), ad = parca[parca.length - 1] || '', k = imL(tk[son], '(') ? kap(son) : -1;
        if (k > 0 && !/[{}]/.test(parca.join('')) && parca.length <= 2 && !/^[#@]|^(?:stg|staging|tmp|temp|log|audit|bak|backup)|(?:stg|staging|tmp|temp|_log|log|audit|_bak|backup|import|load|history)$/i.test(ad) && !/^(?:stg|staging|ext|tmp|temp)$/i.test(parca[0])) {
          const ic = tk.slice(son, k), sonra = tk.slice(k + 1, k + 40), bitis = sonra.findIndex(x => imL(x, ';') || (x.t === 'word' && BASLAR.test(x.u) && !soz_(x, 'WITH', 'AS'))), kuyruk = bitis < 0 ? sonra : sonra.slice(0, bitis);
          const anahtarli = ic.some(x => soz_(x, 'PRIMARY', 'UNIQUE', 'CLUSTERED', 'COLUMNSTORE')) || kuyruk.some(x => /^(AS|PRIMARY|ENGINE|WITH|DISTRIBUTION|HEAP|CLUSTERED|NODE|EDGE|LEDGER|MEMORY_OPTIMIZED|LOCATION|DATA_SOURCE)$/.test(AD(x)));
          const baska = hepsi.some((x, q) => (soz_(x, 'TABLE') && soz_(hepsi[q - 1], 'ALTER') || soz_(x, 'ON') && hepsi.slice(Math.max(0, q - 6), q).some(z => soz_(z, 'INDEX'))) && kucuk((adOku(hepsi, q + 1).parca.slice(-1)[0]) || '') === ad && (soz_(x, 'ON') ? hepsi.slice(Math.max(0, q - 7), q).some(z => soz_(z, 'CLUSTERED', 'UNIQUE', 'COLUMNSTORE')) : hepsi.slice(q, q + 24).some(z => soz_(z, 'PRIMARY', 'CLUSTERED', 'UNIQUE'))));
          if (!anahtarli && !baska && ilk('nokey')) add('noKey', 'info', at(tk[i + 2]), { table: parca.join('.') });
        }
      }
      // ISNUMERIC('1e4'), ISNUMERIC('$'): 1 döner ama CAST … AS int hata verir
      if (soz_(t, 'ISNUMERIC') && imL(n, '(') && ilk('isnum')) add('isNumeric', 'mid', at(t), { expr: h.kisa(sql.slice(t.s, (tk[kap(i + 1)] || t).e)) });
      if (u === 'XP_CMDSHELL' && (soz_(o, 'EXEC', 'EXECUTE') || imL(o, '.')) && ilk('xp')) add('xpCmdshell', 'mid', at(t), {});

      // Tetikleyici sonuç kümesi döndürüyor
      if (tur === 'TRIG' && i > govde && soz_(t, 'SELECT') && !imL(o, '(') && !imL(o, ')') && !soz_(o, 'UNION', 'ALL', 'EXCEPT', 'INTERSECT', 'FOR', 'AS', 'INSERT', 'INTO', 'EXISTS') && ilk('tetik' + s0)) {
        let d = 0, atama = false, ekleme = false; const ins = (() => { for (let j = i - 1; j > govde && !imL(tk[j], ';') && j > i - 60; j--) { if (soz_(tk[j], 'INSERT', 'WITH')) return true; if (tk[j].t === 'word' && BASLAR.test(tk[j].u) && !soz_(tk[j], 'AS')) return false; } return false; })();
        for (let j = i + 1; j < tk.length; j++) { if (imL(tk[j], '(')) d++; else if (imL(tk[j], ')')) { if (--d < 0) break; } else if (!d) { if (tk[j].t === 'param' && imL(tk[j + 1], '=')) { atama = true; break; } if (soz_(tk[j], 'INTO')) { ekleme = true; break; } if (imL(tk[j], ';') || soz_(tk[j], 'FROM')) break; } }
        if (!atama && !ekleme && !ins) add('triggerResult', 'mid', at(t), {}); else soylendi.delete('tetik' + s0);
      }

      // Kaldırılmış söz dizimi (yeni sürümde hata) ve kullanımdan kalkanlar
      const kalk = k => { if (ilk('k' + k)) add('removedSyntax', 'high', at(t), { what: KALKTI[k] || k, kind: k }); }, eski = (k, to) => { if (ilk('e' + k)) add('deprecatedSyntax', 'info', at(t), { what: k, to }); };
      if (t.t === 'op' && (t.v === '*=' || t.v === '=*') && adBu(o) && imL(tk[i - 2], '.') && adBu(n) && imL(tk[i + 2], '.') && tk.slice(Math.max(0, i - 80), i).some(x => soz_(x, 'WHERE'))) kalk('eq*');
      if (soz_(t, 'COMPUTE') && imL(tk[i + 2], '(') && soz_(n, 'SUM', 'AVG', 'COUNT', 'MIN', 'MAX')) kalk('compute');
      if (soz_(t, 'FASTFIRSTROW')) kalk('fastfirstrow');
      if (soz_(t, 'BACKUP') && soz_(n, 'DATABASE', 'LOG')) for (let j = i + 2; j < i + 60 && tk[j] && !imL(tk[j], ';') && !soz_(tk[j], 'BACKUP', 'RESTORE', 'GO'); j++) if (soz_(tk[j], 'PASSWORD', 'MEDIAPASSWORD') && imL(tk[j + 1], '=')) { kalk('password'); break; } else if (soz_(tk[j], 'TO') && soz_(tk[j + 1], 'TAPE')) eski('BACKUP … TO TAPE', 'TO DISK / TO URL');
      if (soz_(t, 'DBCC')) { if (soz_(n, 'CONCURRENCYVIOLATION')) kalk('concurrency'); else if (soz_(n, 'DBREINDEX')) eski('DBCC DBREINDEX', 'ALTER INDEX … REBUILD'); else if (soz_(n, 'INDEXDEFRAG')) eski('DBCC INDEXDEFRAG', 'ALTER INDEX … REORGANIZE'); else if (soz_(n, 'SHOWCONTIG')) eski('DBCC SHOWCONTIG', 'sys.dm_db_index_physical_stats'); }
      if (soz_(t, 'PROC', 'PROCEDURE') && soz_(o, 'CREATE', 'ALTER') && (() => { const { son } = adOku(tk, i + 1); return imL(tk[son], ';') && tk[son + 1] && tk[son + 1].t === 'num'; })()) eski('CREATE PROCEDURE ad;1', 'ayrı adlı yordamlar');
      if (t.t === 'op' && t.v === '::' && soz_(o, 'FROM', 'JOIN') && adBu(n) && /^fn_/i.test(n.v)) eski('::' + kucuk(n.v), 'sys.' + kucuk(n.v));
      if (soz_(t, 'GROUP') && soz_(n, 'BY') && soz_(tk[i + 2], 'ALL')) eski('GROUP BY ALL', 'GROUP BY');
      if (soz_(t, 'SETUSER') && (!o || imL(o, ';') || satirda(o, t))) eski('SETUSER', 'EXECUTE AS');
      if (soz_(t, 'READTEXT', 'WRITETEXT', 'UPDATETEXT') && adBu(n)) eski(t.u, soz_(t, 'READTEXT') ? 'SUBSTRING' : 'UPDATE … .WRITE()');
      // 0.14.0: RAISERROR düzeyi 18'i aşıyorsa WITH LOG zorunludur, yoksa ileti yerine 2754 hatası çıkar
      if (soz_(t, 'RAISERROR') && imL(n, '(')) { let d = 0, k = i + 1, vir = 0, duzey = null; for (; k < tk.length; k++) { const x = tk[k]; if (imL(x, '(')) d++; else if (imL(x, ')')) { if (!--d) break; } else if (imL(x, ',') && d === 1) { if (++vir === 1 && tk[k + 1] && tk[k + 1].t === 'num' && imL(tk[k + 2], ',')) duzey = Number(tk[k + 1].v); } } if (duzey > 18 && !tk.slice(k, k + 8).some(x => soz_(x, 'LOG'))) add('raiserrorLog', 'high', at(t), { level: duzey }); }
      // Yordamın gövdesinden sonra GRANT … ON yordamın kendisi: arada GO yok, yetki her çağrıda yeniden verilir
      if (soz_(t, 'GRANT') && ilk('grant' + i)) { const c = tk.findIndex((x, q) => q < i && soz_(x, 'PROC', 'PROCEDURE') && soz_(tk[q - 1], 'CREATE', 'ALTER') && !soz_(tk[q - 2], 'GRANT', 'REVOKE', 'DENY') && !imL(tk[q - 2], ',') && !soz_(tk[q + 1], 'TO', 'ON')); if (c >= 0) { const y = adOku(tk, c + 1).parca, on = tk.findIndex((x, q) => q > i && q < i + 12 && soz_(x, 'ON', 'TO')); if (y.length && on > 0 && (soz_(tk[on], 'TO') || adOku(tk, imL(tk[on + 2], '::') ? on + 3 : on + 1).parca.slice(-1)[0] === y[y.length - 1])) add('grantInProc', 'mid', at(t), { name: y[y.length - 1] }); } }
      // DISABLE TRIGGER ad ON tablo · ALTER TABLE tablo DISABLE TRIGGER ad: dosyada geri açan satır yoksa
      if (soz_(t, 'DISABLE') && soz_(n, 'TRIGGER') && !tk.some((x, q) => q > i && soz_(x, 'ENABLE') && soz_(tk[q + 1], 'TRIGGER')) && ilk('trigOff')) {
        let k = soz_(tk[i - 1], ';') ? -1 : tk.findIndex((x, q) => q > i && q < i + 14 && soz_(x, 'ON')), ad_ = ''; if (k > 0) k++; else { k = i - 1; while (k > 0 && !soz_(tk[k], 'TABLE') && i - k < 9) k--; k = soz_(tk[k], 'TABLE') ? k + 1 : -1; }
        if (k > 0) for (; tk[k] && k < i + 20 && !soz_(tk[k], 'DISABLE', 'GO', 'WITH') && !imL(tk[k], ';') && (imL(tk[k], '.') || adBu(tk[k])) && !(ad_ && !ad_.endsWith('.') && !imL(tk[k], '.')); k++) ad_ += tk[k].v;
        if (ad_ && !/^(DATABASE|ALL)$/i.test(ad_)) add('triggerOff', 'mid', at(t), { table: ad_ });
      }
      if (soz_(t, 'AUTO_SHRINK', 'AUTO_CLOSE') && soz_(n, 'ON') && ilk('db' + u)) add('dbOption', 'mid', at(t), { opt: u, kind: u });
      if (soz_(t, 'PAGE_VERIFY') && soz_(n, 'NONE') && ilk('dbpv')) add('dbOption', 'mid', at(t), { opt: 'PAGE_VERIFY NONE', kind: 'PAGE_VERIFY' });
      if (soz_(t, 'FILEGROUP') && soz_(o, 'MODIFY') && soz_(tk[i + 2], 'READONLY', 'READWRITE')) eski('MODIFY FILEGROUP … ' + tk[i + 2].u, tk[i + 2].u === 'READONLY' ? 'READ_ONLY' : 'READ_WRITE');
      if (soz_(t, 'TORN_PAGE_DETECTION') && soz_(n, 'ON')) eski('TORN_PAGE_DETECTION', 'PAGE_VERIFY CHECKSUM');
      if (soz_(t, 'GRANT') && soz_(n, 'ALL')) eski('GRANT ALL', 'GRANT SELECT, INSERT, …');
      if (soz_(t, 'DROP') && soz_(n, 'INDEX')) { const { parca, son } = adOku(tk, soz_(tk[i + 2], 'IF') ? i + 4 : i + 2); if (parca.length > 1 && !soz_(tk[son], 'ON')) eski('DROP INDEX ' + parca.slice(-2).join('.'), `DROP INDEX ${parca[parca.length - 1]} ON ${parca.slice(0, -1).join('.')}`); }
      if (adBu(t) && ESKI_TABLO.test(u) && !imL(n, '(') && !imL(n, '.') && (soz_(o, 'FROM', 'JOIN') || (imL(o, '.') && /^(DBO|SYS|)$/.test(AD(tk[i - 2])) && !/^SYS$/.test(AD(tk[i - 2]))))) eski(kucuk(t.v), 'sys.' + kucuk(YENI_TABLO[u] || 'objects'));
      if (adBu(t) && ESKI_YORDAM[u] && (soz_(o, 'EXEC', 'EXECUTE') || imL(o, '.'))) eski(kucuk(t.v), ESKI_YORDAM[u]);
    }
  }
}
const SQLTUR = /^(BIT|TINYINT|SMALLINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|DEC|MONEY|SMALLMONEY|FLOAT|REAL|DATE|DATETIME|DATETIME2|SMALLDATETIME|DATETIMEOFFSET|TIME|N?VARCHAR|N?CHAR|N?TEXT|VARBINARY|BINARY|IMAGE|UNIQUEIDENTIFIER|XML|SYSNAME|SQL_VARIANT)$/;
// Dosyanın bütününe bakan üç kural: okunmayan geçici tablo, sabit döndüren işlev, eklerken sıralama
function tsqlDosya(res, add, h) {
  const { sql } = res, tk = tokenize(sql, 'tsql').filter(t => t.t !== 'go'), at = h.at, ad = t => kucuk(t.v);
  const cagirir = tk.some((t, i) => soz_(t, 'EXEC', 'EXECUTE') && !soz_(tk[i + 1], 'AS')); // geçici tablo çağrılan yordamda ya da dinamik metinde okunuyor olabilir
  if (!cagirir) {
    const g = new Map();
    tk.forEach((t, i) => { if (!adBu(t) || !/^#[^#]/.test(t.v)) return; const k = ad(t), e = g.get(k) || { ilk: null, okunur: false }; g.set(k, e); const o = tk[i - 1], oo = tk[i - 2];
      if (soz_(o, 'TABLE') && soz_(oo, 'CREATE') || soz_(o, 'INTO') && !soz_(oo, 'INSERT', 'MERGE')) { e.ilk ??= t; return; }
      if (soz_(o, 'TABLE', 'EXISTS') || soz_(o, 'INTO', 'INSERT') || (soz_(o, 'ON') && tk.slice(Math.max(0, i - 6), i).some(x => soz_(x, 'INDEX'))) || (imL(o, ',') && tk.slice(Math.max(0, i - 12), i).some(x => soz_(x, 'DROP')))) return;
      e.okunur = true; });
    for (const [k, e] of g) if (e.ilk && !e.okunur) add('unusedDecl', 'info', at(e.ilk), { names: e.ilk.v, n: 1, kind: 'temp' });
  }
  tk.forEach((t, i) => {
    if (!soz_(t, 'FUNCTION') || !soz_(tk[i - 1], 'CREATE', 'ALTER')) return; let j = i + 1; const p = []; while (adBu(tk[j]) || imL(tk[j], '.')) { if (adBu(tk[j])) p.push(tk[j]); j++; if (soz_(tk[j], 'RETURNS')) break; }
    if (!imL(tk[j], '(') || !imL(tk[j + 1], ')')) return; const r = tk.findIndex((x, q) => q > j && soz_(x, 'RETURN')); if (r < 0 || r > j + 14 || !tk[r + 1] || !['num', 'str'].includes(tk[r + 1].t)) return;
    const s = tk[r + 2]; if (!s || !(imL(s, ';') || soz_(s, 'END'))) return; const son = p[p.length - 1]; if (son) add('constFunc', 'info', at(son), { name: son.v, val: h.kisa(sql.slice(tk[r + 1].s, tk[r + 1].e)) });
  });
  // Aynı tabloya aynı sütunlarla iki dizin. Arada silinen, süzgeçli, tekil ya da INCLUDE'u farklı olan sayılmaz
  const dz = new Map();
  tk.forEach((t, i) => {
    if (soz_(t, 'INDEX') && soz_(tk[i - 1], 'DROP') || soz_(t, 'TABLE') && soz_(tk[i - 1], 'DROP')) { dz.clear(); return; }
    if (!soz_(t, 'INDEX') || !(soz_(tk[i - 1], 'CREATE') || (soz_(tk[i - 1], 'NONCLUSTERED') && soz_(tk[i - 2], 'CREATE'))) || !adBu(tk[i + 1]) || !soz_(tk[i + 2], 'ON')) return;
    let j = i + 3; const p = []; while ((adBu(tk[j]) && !soz_(tk[j], 'USING')) || imL(tk[j], '.')) { if (adBu(tk[j])) p.push(ad(tk[j])); j++; } if (!imL(tk[j], '(')) return;
    const yaz = []; let k = j + 1; for (; tk[k] && !imL(tk[k], ')'); k++) if (!soz_(tk[k], 'ASC')) yaz.push(kucuk(tk[k].v)); if (soz_(tk[k + 1], 'INCLUDE', 'WHERE') || !tk[k]) return;
    const a = p[p.length - 1] + '(' + yaz.join(' ') + ')', e = dz.get(a), ben = ad(tk[i + 1]); if (e && e !== ben) add('dupIndex', 'mid', at(t), { a: e, b: ben, table: p[p.length - 1], cols: yaz.join(' ').replace(/ , /g, ', ') }); else dz.set(a, ben);
  });
  // INSERT … SELECT … ORDER BY: tablo sıralı saklanmaz. TOP/OFFSET ya da IDENTITY sırası için yazılmış olabilir
  for (const st of res.statements) {
    const ps = st.kind === 'insert' && res.parsed.statements[st.index], q = ps && ps.query, o = q && (q.orderBy && q.orderBy.length ? q : q.body && q.body.orderBy && q.body.orderBy.length ? q.body : null);
    if (!o || st.dynamic || /\b(?:TOP|OFFSET|FETCH|IDENTITY)\b/i.test(sql.slice(st.s, st.end))) continue;
    const hd = String(st.target || '').replace(/[\[\]"]/g, '').split('.').pop(), kr = hd ? new RegExp('CREATE\\s+TABLE\\s+[^(]*' + hd.replace(/[^\w]/g, '\\$&') + '\\]?\\s*\\([^;]{0,1500}?\\bIDENTITY\\b', 'i').test(sql) : false; if (/^[#@]/.test(hd) || kr) continue; // sıra numarası üretmek için
    add('insertOrder', 'info', { stmt: st.index, line: st.line, s: st.s, node: st.result }, { table: st.target || '' });
  }
}
const YENI_TABLO = { SYSOBJECTS: 'objects', SYSCOLUMNS: 'columns', SYSINDEXES: 'indexes', SYSINDEXKEYS: 'index_columns', SYSUSERS: 'database_principals', SYSCOMMENTS: 'sql_modules', SYSDEPENDS: 'sql_expression_dependencies', SYSFOREIGNKEYS: 'foreign_key_columns', SYSREFERENCES: 'foreign_keys', SYSTYPES: 'types', SYSPROCESSES: 'dm_exec_sessions', SYSDATABASES: 'databases', SYSLOGINS: 'server_principals', SYSFILES: 'database_files', SYSFILEGROUPS: 'filegroups', SYSPERMISSIONS: 'database_permissions', SYSMEMBERS: 'database_role_members', SYSALTFILES: 'master_files', SYSLOCKINFO: 'dm_tran_locks' };
