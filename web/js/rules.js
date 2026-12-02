// Sorgu Haritası: risk kuralları. Kurallar veriyi görmeden, yalnız sorgunun yapısına bakar;
// bu yüzden bulgular "olabilir" diliyle yazılır. Her kural bir fonksiyondur ve ayrı test edilir.
// Bulgu: { rule, sev: 'high'|'mid'|'info', stmt, line, node, params }
// Metinler i18n.js'deki findingText ile üretilir.
import { TR_FOLD, trFold } from './fold.js';
import { walk, classify, AGG, snippet } from './analyze.js';
import { children } from './parser.js';

export const SEV_ORDER = { high: 0, mid: 1, info: 2 };
const NULLSAFE = new Set(['COALESCE', 'ISNULL', 'NVL', 'NVL2', 'IFNULL', 'ZEROIFNULL', 'NULLIF']);
const COMP = new Set(['=', '<>', '!=', '<', '>', '<=', '>=']);
const DATE_ONLY_NAME = /^(_?partitiondate|gun|day|date|tarih_gun|is_gunu)$|_(gun|day|date_only)$/i;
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
const isNullLit = e => e && e.k === 'lit' && e.lt === 'null';
const hasCols = e => colsOf(e).length > 0;

// Koşul, verilen kaynakların NULL satırlarını eliyor mu? (LEFT JOIN'i INNER'a çevirir mi?)
function nullRejecting(e, N) {
  const touches = [...srcsOf(e)].some(s => N.has(s));
  if (!touches) return false;
  if (e.k === 'is' && e.what === 'NULL') return !!e.not; // x IS NOT NULL eler; x IS NULL korur
  if (e.k === 'bin' && e.op === 'OR') return nullRejecting(e.l, N) && nullRejecting(e.r, N);
  if (e.k === 'un' && e.op === 'NOT') return false;
  let safe = false;
  walk(e, x => {
    if (x.k === 'fn' && NULLSAFE.has(x.u) && [...srcsOf(x)].some(s => N.has(s))) safe = true;
    if (x.k === 'case') safe = true;
    if (x.k === 'is' && x.what === 'NULL' && !x.not) safe = true;
    if (x.k === 'bin' && /DISTINCT FROM/.test(x.op)) safe = true;
  });
  return !safe;
}


// --- 0.4.0 yardımcıları ---
const INT_TYPE = /^(tiny|small|big)?int(eger)?\b|^int[248]?$|^bit$|^(small)?serial$|^bigserial$|^int64$/i;
const TEXT_TYPE = /char|text|string|clob/i;
const family = t => /char|text|string|clob/i.test(t) ? 'text' : /int|numeric|decimal|number|money|float|real|double|bit|serial/i.test(t) ? 'num' : /date|time/i.test(t) ? 'date' : /uniqueidentifier|uuid/i.test(t) ? 'uuid' : null;

const COUNT_FNS = new Set(['COUNT', 'COUNT_BIG', 'COUNTIF']);
const isIntLit = e => e && e.k === 'lit' && e.lt === 'num' && /^-?\d+$/.test(String(e.v));
const isStrLit = e => e && e.k === 'lit' && e.lt === 'str';
// Her zaman tamsayı dönen ifade (tür bilinmeden): COUNT, tamsayı sabiti, SUM(CASE … THEN 1 ELSE 0 END), SIGN, LEN…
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

export function runRules(res) {
  const F = [];
  const add = (rule, sev, at, params = {}) => F.push({ rule, sev, stmt: at.stmt, line: at.line, node: at.node, params });
  const sql = res.sql;
  const snip = (e, m = 120) => snippet(sql, e, m);
  const name = s => s.alias ? (s.alias.toLowerCase().replace(TR_FOLD, trFold) === String(s.name).toLowerCase().replace(TR_FOLD, trFold).split('.').pop() ? s.name : `${s.alias} (${s.name})`) : s.name;
  const dialect = res.dialect;
  // 0.4.0: düzeltme önerisi. Yalnız anlamı değiştirmeyen, mekanik yeniden yazımlar; metin sorgunun kendisinden kesilir.
  const src = e => (e && e.s != null && e.end != null ? sql.slice(e.s, e.end) : '');
  const fx = (params, from, to) => (from && to && from !== to && from.length < 600 ? { ...params, fix: { from, to } } : params);
  const nz = dialect === 'tsql' ? 'ISNULL' : dialect === 'mysql' || dialect === 'bigquery' || dialect === 'sqlite' ? 'IFNULL' : dialect === 'oracle' ? 'NVL' : 'COALESCE';
  const replaceIn = (outer, parts) => { let t = src(outer); const base = outer.s; for (const [e, rep] of [...parts].sort((a, b) => b[0].s - a[0].s)) { if (e.s == null || e.end == null) return null; t = t.slice(0, e.s - base) + rep + t.slice(e.end - base); } return t; };
  // 0.5.0: kontrol sorgusu. Kurallar veriyi görmez; kullanıcı bu küçük sorguyu kendi veritabanında çalıştırıp
  // bulgunun gerçekten kaç satırı etkilediğini görür. Metin sorgunun kendi parçalarından kurulur.
  const chk = (params, q) => (q && q.length < 2000 ? { ...params, check: q } : params);
  const fromText = (sel) => { if (!sel || !sel.from || !sel.from.length) return null; const a = sel.from[0], z = sel.from[sel.from.length - 1]; return a.s != null && z.end != null ? sql.slice(a.s, z.end) : null; };
  const srcRef = s => s && s.kind === 'table' ? (s.alias && s.alias !== String(s.name).split('.').pop() ? `${s.name} ${s.alias}` : s.name) : null;
  const nextDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); if (!m) return null; const x = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1)); return x.toISOString().slice(0, 10); };

  for (const b of res.blocks) {
    const sel = b.sel;
    const at = { stmt: b.stmt, line: b.line, node: b.consumer };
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

    // 1a. Koşulu iki tarafı bağlamayan join
    for (const j of b.joins) {
      if (!['INNER', 'LEFT', 'RIGHT', 'FULL'].includes(j.kind) || j.natural || j.using) continue;
      // LATERAL alt sorgu / fonksiyon sol tarafa içeriden bağlanır; ON true olağandır
      if (j.right.some(s => s.srcItem && s.srcItem.lateral)) continue;
      if (!j.on) { add('cartesianJoin', 'high', { ...at, line: j.line }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: '' }); continue; }
      const used = srcsOf(j.on);
      const touchesRight = j.right.some(s => used.has(s)), touchesLeft = j.left.some(s => used.has(s));
      const correlated = colsOf(j.on).some(c => c.ref && c.ref.outer);
      if (!(touchesRight && (touchesLeft || correlated))) add('cartesianJoin', 'high', { ...at, line: j.line, node: j.right[0] ? j.right[0].node.id : at.node }, { join: `${j.kind} JOIN`, right: j.right.map(name).join(', '), cond: snip(j.on) });
    }
    // 1b. Virgüllü FROM'da birbirine bağlanmayan gruplar
    if (b.fromGroups.length >= 2) {
      const groups = b.fromGroups.filter(g => g.length);
      const parent = groups.map((_, i) => i);
      const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
      const groupOf = s => groups.findIndex(g => g.includes(s));
      for (const c of conjuncts(where)) {
        const gs = [...new Set([...srcsOf(c)].map(groupOf).filter(i => i >= 0))];
        for (let k = 1; k < gs.length; k++) parent[find(gs[k])] = find(gs[0]);
      }
      // UNNEST(u.dizi), jsonb_array_elements(t.x) ya da LATERAL: önceki gruba içeriden bağlıdır
      groups.forEach((g, i) => {
        for (const s of g) {
          if (s.kind === 'func' && s.srcItem && s.srcItem.fn) for (const a of s.srcItem.fn.args) for (const o of srcsOf(a)) { const j = groupOf(o); if (j >= 0) parent[find(j)] = find(i); }
          if (s.srcItem && s.srcItem.lateral && i > 0) parent[find(i)] = find(0);
        }
      });
      // tek satırlık kaynaklar (GROUP BY'sız toplama alt sorgusu, tek satırlık VALUES, DUAL) bilerek çarpılır
      // Yalnız parametre/sabit alan tablo fonksiyonu (OPENJSON(@json), STRING_SPLIT(@liste, ',')): UPDATE … FROM kalıbında bilinçlidir
      const paramFunc = s => s.kind === 'func' && s.srcItem && s.srcItem.fn && !s.srcItem.fn.args.some(hasCols);
      const singleRow = g => g.length === 1 && (/^dual$/i.test(g[0].name) || isSingleRow(res, g[0]) || (b.dml && paramFunc(g[0])));
      const roots = new Set(groups.map((g, i) => singleRow(g) ? -1 : find(i)).filter(r => r >= 0));
      if (roots.size > 1) {
        const comps = [...roots].map(r => groups.filter((g, i) => find(i) === r && !singleRow(g)).flat().map(name).join(' + '));
        add('cartesianComma', 'high', at, { groups: comps.join(' | ') });
      }
    }
    // 2. LEFT JOIN'in sağ tablosu WHERE'de süzülüyor
    if (where && b.joins.length) {
      const reported = new Set();
      for (const j of b.joins) {
        const N = new Set(j.kind === 'LEFT' || j.kind === 'OUTER APPLY' ? j.right : j.kind === 'RIGHT' ? j.left : j.kind === 'FULL' ? [...j.left, ...j.right] : []);
        if (!N.size) continue;
        for (const c of conjuncts(where)) {
          if (!nullRejecting(c, N)) continue;
          const hit = [...srcsOf(c)].filter(s => N.has(s) && !reported.has(s));
          if (!hit.length) continue;
          hit.forEach(s => reported.add(s));
          const lt = j.left.length === 1 ? srcRef(j.left[0]) : null, rt = hit.length === 1 && j.right.length === 1 ? srcRef(hit[0]) : null;
          add('leftToInner', 'high', { ...at, line: c.line, node: hit[0].node.id }, chk({ join: j.kind === 'OUTER APPLY' ? 'OUTER APPLY' : `${j.kind} JOIN`, table: hit.map(name).join(', '), cond: snip(c), isNotNull: c.k === 'is' }, lt && rt && j.on && j.kind === 'LEFT' ? `SELECT COUNT(*) AS kaybolan_satir\nFROM ${lt}\nWHERE NOT EXISTS (SELECT 1 FROM ${rt} WHERE ${src(j.on)} AND ${src(c)})` : null));
        }
      }
    }
    for (const [role, e] of exprs) {
      walk(e, x => {
        // 3. NOT IN (alt sorgu)
        if (x.k === 'in' && x.not && x.query) {
          if (!subqueryExcludesNull(x.query)) {
            const it0 = x.query && x.query.body && x.query.body.items && x.query.body.items[0];
            const cn = it0 && (it0.alias || (it0.expr && it0.expr.k === 'col' ? it0.expr.parts[it0.expr.parts.length - 1] : null));
            add('notInNull', 'high', { ...at, line: x.line }, chk({ cond: snip(x, 100) }, cn && x.query.s != null ? `SELECT COUNT(*) AS null_sayisi\nFROM (${src(x.query)}) q\nWHERE q.${cn} IS NULL` : null));
          }
        }
        // 4. = NULL
        if (x.k === 'bin' && (x.op === '=' || x.op === '<>' || x.op === '!=') && (isNullLit(x.l) || isNullLit(x.r))) { const v = isNullLit(x.l) ? x.r : x.l; add('eqNull', 'high', { ...at, line: x.line }, fx({ cond: snip(x), not: x.op !== '=' }, src(x), `${src(v)} IS ${x.op !== '=' ? 'NOT ' : ''}NULL`)); }
        // Oracle (+)
        if (x.k === 'col' && x.outerPlus) add('oldOuterJoin', 'mid', { ...at, line: x.line }, { col: x.parts.join('.') });
      });
    }
    // 5. GROUP BY'da olmayan, toplanmayan sütun
    if (sel && !sel.groupByAll && (sel.groupBy.length || sel.items.some(it => it.expr && classify(it.expr) === 'agg')) && !sel.rollupOnly) {
      const keyOf = e => {
        if (e.k === 'col' && e.ref && e.ref.keys && e.ref.keys.length === 1) return 'k:' + e.ref.keys[0];
        return 't:' + snip(e, 400).toLowerCase().replace(TR_FOLD, trFold).replace(/[\s\[\]"`]/g, '');
      };
      const keys = new Set();
      for (const g of sel.groupBy) {
        if (g.k === 'lit' && g.lt === 'num') { const it = sel.items[+g.v - 1]; if (it && it.expr) { keys.add(keyOf(it.expr)); colsOf(it.expr).forEach(c => keys.add(keyOf(c))); } continue; }
        if (g.k === 'col' && g.parts.length === 1 && g.ref && g.ref.alias) { const it = sel.items.find(i => i.alias && i.alias.toLowerCase().replace(TR_FOLD, trFold) === g.parts[0].toLowerCase().replace(TR_FOLD, trFold)); if (it) { keys.add(keyOf(it.expr)); colsOf(it.expr).forEach(c => keys.add(keyOf(c))); } continue; }
        keys.add(keyOf(g)); colsOf(g).forEach(c => keys.add(keyOf(c)));
      }
      const missing = [];
      for (const it of sel.items) {
        if (!it.expr || it.assignVar || it.star) continue;
        if (keys.has(keyOf(it.expr))) continue;
        for (const c of colsOf(it.expr, true)) {
          if (c.ref && c.ref.outer) continue;
          if (!c.ref || !c.ref.keys) continue;
          if (!keys.has(keyOf(c))) missing.push(c.parts.join('.'));
        }
      }
      if (missing.length) add('groupByMissing', 'high', at, { cols: [...new Set(missing)].join(', '), lenient: dialect === 'mysql' || dialect === 'sqlite' });
    }
    // 6. Join koşulunda OR ya da fonksiyon
    for (const j of b.joins) {
      if (!j.on) continue;
      if (j.on.k === 'bin' && j.on.op === 'OR') add('joinOr', 'mid', { ...at, line: j.line, node: j.right[0] ? j.right[0].node.id : at.node }, { right: j.right.map(name).join(', '), cond: snip(j.on) });
      for (const c of conjuncts(j.on)) {
        if (c.k !== 'bin' || c.op !== '=') continue;
        const ls = srcsOf(c.l), rs = srcsOf(c.r);
        if (!ls.size || !rs.size) continue;
        const wrapped = (side) => side.k === 'fn' || side.k === 'cast';
        if (wrapped(c.l) || wrapped(c.r)) { add('joinFunc', 'mid', { ...at, line: c.line }, { cond: snip(c) }); break; }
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
          const yr = s.k === 'fn' && s.u === 'YEAR' && c.k === 'bin' && c.op === '=' && rest[0] && rest[0].k === 'lit' && /^\d{4}$/.test(String(rest[0].v)) ? +rest[0].v : null;
          add('nonSargable', 'mid', { ...at, line: c.line }, fx({ cond: snip(c), fn: s.k === 'fn' ? s.u : 'CAST', col: inner[0].parts.join('.'), year: s.k === 'fn' && s.u === 'YEAR' && others[0] && others[0].k === 'lit' ? others[0].v : null }, yr ? src(c) : null, yr ? `${src(inner[0])} >= '${yr}-01-01' AND ${src(inner[0])} < '${yr + 1}-01-01'` : null));
          return true;
        };
        if (!tryFlag(side, others) && cmp.length === 2) tryFlag(others[0], [side]);
        if (c.k === 'bin' && c.op === 'LIKE' && c.r && c.r.k === 'lit' && c.r.lt === 'str' && /^[%_]/.test(c.r.v) && c.l.k === 'col') add('leadingWildcard', 'info', { ...at, line: c.line }, { cond: snip(c) });
        // 8. Tarih-saat sütununda BETWEEN / <= gün sonu
        const dateOnly = e => e && e.k === 'lit' && (e.lt === 'date' || e.lt === 'str') && (/^\d{4}-\d{2}-\d{2}$/.test(e.v) || /^\d{8}$/.test(e.v) || /^\d{2}\.\d{2}\.\d{4}$/.test(e.v));
        // Sütun adı yalnız gün tutuyorsa (gun, _PARTITIONDATE) atlanır; saat ipucu varsa orta, yoksa bilgi
        const dsev = col => { const n = col.parts[col.parts.length - 1]; if (DATE_ONLY_NAME.test(n)) return null; return TIME_NAME.test(n) ? 'mid' : 'info'; };
        if (c.k === 'between' && c.e.k === 'col' && dateOnly(c.hi) && !c.not) { const sv = dsev(c.e); const nd = nextDay(c.hi.v); if (sv) add('betweenDate', sv, { ...at, line: c.line }, chk(fx({ cond: snip(c), col: c.e.parts.join('.'), hi: c.hi.v }, nd ? src(c) : null, nd ? `${src(c.e)} >= ${src(c.lo)} AND ${src(c.e)} < '${nd}'` : null), nd && fromText(sel) ? `SELECT COUNT(*) AS disarida_kalan_satir\nFROM ${fromText(sel)}\nWHERE ${src(c.e)} > '${c.hi.v}' AND ${src(c.e)} < '${nd}'` : null)); }
        else if (c.k === 'bin' && c.op === '<=' && c.l.k === 'col' && dateOnly(c.r)) { const sv = dsev(c.l); if (sv) add('betweenDate', sv, { ...at, line: c.line }, { cond: snip(c), col: c.l.parts.join('.'), hi: c.r.v, le: true }); }
      }
    }
    // 9. DISTINCT + join
    if (sel && sel.distinct && !sel.distinctOn && b.joins.some(j => j.kind !== 'CROSS')) add('distinctJoin', 'mid', at, { n: b.joins.length });
    // 10. Hiçbir sütunu kullanılmayan join
    for (const j of b.joins) {
      if (j.kind === 'CROSS' || /APPLY/.test(j.kind)) continue;
      for (const s of j.right) {
        const otherJoins = s.joinUses ? [...s.joinUses].filter(x => x !== j) : [];
        if (s.otherUse || s.starUsed || otherJoins.length) continue;
        add('unusedJoin', 'mid', { ...at, line: j.line, node: s.node.id }, { table: name(s), join: `${j.kind} JOIN` });
      }
    }
    // 11. NOLOCK
    for (const s of b.scope.sources) {
      if (s.hints && s.hints.some(h => h === 'NOLOCK' || h === 'READUNCOMMITTED')) add('nolock', 'mid', { ...at, line: s.line, node: s.node.id }, { table: name(s) });
    }
    // 12. TOP/LIMIT var, ORDER BY yok
    const limited = (sel && sel.top && !sel.top.percent) || b.limit;
    const subRole = node && node.subRole;
    if (limited && !(b.orderBy && b.orderBy.length) && subRole !== 'EXISTS') add('topNoOrder', 'mid', { ...at, line: sel && sel.top ? sel.top.line : b.line }, { kw: sel && sel.top ? 'TOP' : (b.limit && b.limit.kind) || 'LIMIT' });
    // 13. SELECT *
    // dbt deyimi: içe aktarma CTE'si (select * from {{ ref('x') }}) ve son 'select * from final' bulgu sayılmaz
    const dbtIdiom = res.jinja && sel && sel.items.length === 1 && b.scope.sources.length === 1;
    if (sel && sel.items.some(it => it.star) && subRole !== 'EXISTS' && !dbtIdiom) {
      if (b.role === 'insert') add('selectStarInsert', 'mid', at, { target: node && node.name });
      else if (b.role === 'view' || b.role === 'cte' || b.role === 'derived') add('selectStar', 'info', at, { where: b.role, name: node && node.name });
    }
    // 14. Alt sorguda TOP'suz ORDER BY
    if ((b.role === 'cte' || b.role === 'derived' || b.role === 'view' || b.role === 'sub') && b.orderBy && b.orderBy.length && !limited) add('orderInSub', 'info', at, { where: b.role, name: node && node.name });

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
          if (!zeroSafe(d) && hasCols(d) && !countDen && !(d.k === 'fn' && (d.over || d.u === 'COUNT'))) {
            // Toplam, fark ve süre farkı kolayca sıfır olur (orta); tek sütun bölen bilgi düzeyinde
            const easyZero = (d.k === 'fn' && ['SUM', 'DATEDIFF', 'TIMESTAMP_DIFF', 'DATE_DIFF', 'DATETIME_DIFF'].includes(d.u)) || (d.k === 'bin' && d.op === '-');
            const ft = fromText(sel); const isAgg = d.k === 'fn' && AGG.has(d.u);
            const q = !ft ? null : isAgg && grouped ? `SELECT COUNT(*) AS sifir_paydali_grup\nFROM (SELECT 1 AS x FROM ${ft}${where ? ' WHERE ' + src(where) : ''} GROUP BY ${sel.groupBy.map(src).join(', ')} HAVING ${src(d)} = 0) g`
              : isAgg ? `SELECT ${src(d)} AS payda\nFROM ${ft}${where ? '\nWHERE ' + src(where) : ''}` : `SELECT COUNT(*) AS sifir_paydali_satir\nFROM ${ft}\nWHERE ${where ? '(' + src(where) + ') AND ' : ''}${src(d)} = 0`;
            add('divZero', easyZero ? 'mid' : 'info', { ...at, line: x.line }, chk(fx({ expr: snip(x), den: snip(d, 60) }, src(x), `${src(x.l)} / NULLIF(${src(d)}, 0)`), q));
          }
        }
        // 17. Tamsayı bölmesi: T-SQL, PostgreSQL, SQLite'ta int / int kesirli kısmı atar
        if (x.k === 'bin' && x.op === '/' && ['tsql', 'postgres', 'sqlite'].includes(dialect) && !(isIntLit(x.l) && isIntLit(x.r))) {
          // Sabite bölme (DATEDIFF(...)/365, dakika/60) çoğu zaman bilinçli tam sayı (bilgi); sayıma bölünen oran (orta)
          if (intLike(x.l, colType) && intLike(x.r, colType)) add('intDivision', isIntLit(x.r) ? 'info' : 'mid', { ...at, line: x.line }, fx({ expr: snip(x), constDen: isIntLit(x.r) }, src(x), `1.0 * ${src(x)}`));
          // Tür bilinmiyor: SUM(sütun) / COUNT(*) gibi oran — sütun tamsayıysa sonuç 0 olur (bilgi)
          else if (!colType && intLike(x.r) && x.l.k === 'fn' && x.l.u === 'SUM' && x.l.args[0] && x.l.args[0].k === 'col') add('intDivision', 'info', { ...at, line: x.line }, fx({ expr: snip(x), maybe: x.l.args[0].parts.join('.') }, src(x), `1.0 * ${src(x)}`));
        }
        // 18. NULL ile metin birleştirme: T-SQL "+", PostgreSQL/BigQuery "||", MySQL/BigQuery CONCAT() — bir parça NULL ise sonuç NULL
        if (x.k === 'bin' && ((x.op === '+' && dialect === 'tsql') || (x.op === '||' && (dialect === 'postgres' || dialect === 'bigquery' || dialect === 'sqlite' || dialect === 'snowflake' || dialect === 'databricks')))) {
          if (chainSeen.has(x)) return;
          const parts = []; const flat = (y) => { if (y.k === 'bin' && y.op === x.op && !y.paren) { chainSeen.add(y); flat(y.l); flat(y.r); } else parts.push(y); };
          flat(x);
          if (parts.some(isStrLit)) {
            const risky = parts.filter(p => p.k === 'col' && p.ref && p.ref.keys && !(nullable && nullable(p) === false));
            if (risky.length >= 2 || (risky.length >= 1 && parts.filter(p => p.k === 'col').length >= 2)) add('nullConcat', nullable && risky.some(p => nullable(p) === true) ? 'mid' : 'info', { ...at, line: x.line }, chk(fx({ expr: snip(x, 90), cols: risky.map(p => p.parts.join('.')).join(', '), op: x.op }, src(x), replaceIn(x, risky.map(p => [p, `${nz}(${src(p)}, '')`]))), fromText(sel) ? `SELECT COUNT(*) AS bos_gorunecek_satir\nFROM ${fromText(sel)}\nWHERE ${where ? '(' + src(where) + ') AND ' : ''}(${risky.map(p => src(p) + ' IS NULL').join(' OR ')})` : null));
          }
        }
        if (x.k === 'fn' && x.u === 'CONCAT' && (dialect === 'mysql' || dialect === 'bigquery' || dialect === 'snowflake' || dialect === 'databricks')) {
          const risky = x.args.filter(p => p.k === 'col' && p.ref && p.ref.keys && !(nullable && nullable(p) === false));
          if (risky.length >= 2) add('nullConcat', nullable && risky.some(p => nullable(p) === true) ? 'mid' : 'info', { ...at, line: x.line }, fx({ expr: snip(x, 90), cols: risky.map(p => p.parts.join('.')).join(', '), op: 'CONCAT' }, src(x), replaceIn(x, risky.map(p => [p, `${nz}(${src(p)}, '')`]))));
        }
        // 19. LAST_VALUE + ORDER BY, çerçeve yazılmamış: varsayılan çerçeve geçerli satırda biter
        if (x.k === 'fn' && (x.u === 'LAST_VALUE' || x.u === 'NTH_VALUE') && x.over && x.over.order && x.over.order.length && !x.over.frame && !x.over.named) {
          { const t0 = src(x); add('lastValueFrame', 'mid', { ...at, line: x.line }, fx({ expr: snip(x, 90), fn: x.u }, t0, /\)\s*$/.test(t0) ? t0.replace(/\)\s*$/, ' ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)') : null)); }
        }
        // 20. AND/OR önceliği: "a = 1 OR a = 2 AND b = 3" — AND önce bağlanır; aynı sütun OR'un iki yanında
        if (x.k === 'bin' && x.op === 'OR') {
          for (const [side, other] of [[x.l, x.r], [x.r, x.l]]) {
            if (side.k !== 'bin' || side.op !== 'AND' || side.paren) continue;
            const otherCols = new Set(colsOf(other).map(c => c.ref && c.ref.keys ? c.ref.keys.join('|') : c.parts.join('.').toLowerCase().replace(TR_FOLD, trFold)));
            const andFirst = conjuncts(side)[0];
            const shared = colsOf(andFirst).some(c => otherCols.has(c.ref && c.ref.keys ? c.ref.keys.join('|') : c.parts.join('.').toLowerCase().replace(TR_FOLD, trFold)));
            if (shared) { const cj = conjuncts(side); add('andOrPrecedence', 'mid', { ...at, line: x.line }, fx({ expr: snip(x, 110) }, src(x), `(${src(other)} OR ${src(cj[0])}) AND ${cj.slice(1).map(src).join(' AND ')}`)); break; }
          }
        }
        // 21. COUNT(sütun) NULL'ları saymaz (bilgi; şemada NOT NULL ise susar)
        if (x.k === 'fn' && x.u === 'COUNT' && !x.distinct && !x.over && x.args.length === 1 && x.args[0].k === 'col' && x.args[0].ref && x.args[0].ref.keys) {
          const c = x.args[0];
          const nl = nullable ? nullable(c) : null;
          const outerSide = c.ref.src && b.joins.some(j => (j.kind === 'LEFT' && j.right.includes(c.ref.src)) || (j.kind === 'RIGHT' && j.left.includes(c.ref.src)));
          const whole = sel && sel.items.some(it => it.expr === x); // oran içindeki COUNT(x)/COUNT(*) bilinçlidir
          if (nl === true || (nl === null && whole && !outerSide && !/(id|_no|kod|kodu|key|_sk|pk|numara|no)$/i.test(c.parts[c.parts.length - 1]))) add('countColumn', nl === true ? 'mid' : 'info', { ...at, line: x.line }, chk(fx({ expr: snip(x), col: c.parts.join('.') }, src(x), 'COUNT(*)'), fromText(sel) ? `SELECT COUNT(*) AS satir, COUNT(${src(c)}) AS dolu\nFROM ${fromText(sel)}${where ? '\nWHERE ' + src(where) : ''}` : null));
        }
        // --- şema türüyle çalışan kurallar (şema yapıştırılmadıysa susar) ---
        // 25. AVG(tamsayı sütun): T-SQL ve SQLite'ta ortalama da tamsayı döner (2,7 → 2)
        if (colType && x.k === 'fn' && x.u === 'AVG' && !x.over && x.args[0] && ['tsql', 'sqlite'].includes(dialect)) {
          const t = colType(x.args[0]);
          if (t && INT_TYPE.test(t)) add('avgInt', 'mid', { ...at, line: x.line }, fx({ expr: snip(x), col: x.args[0].parts.join('.'), type: t }, src(x), `AVG(CAST(${src(x.args[0])} AS decimal(18, 2)))`));
        }
        // 26. Gizli tür dönüşümü: metin sütunu sayıyla, varchar sütunu N'…' ile ya da farklı türde sütunla karşılaştırma
        if (colType && x.k === 'bin' && COMP.has(x.op) && (role === 'WHERE' || role === 'JOIN')) {
          for (const [a, o] of [[x.l, x.r], [x.r, x.l]]) {
            if (a.k !== 'col') continue;
            const ta = colType(a); if (!ta) continue;
            if (TEXT_TYPE.test(ta) && o.k === 'lit' && o.lt === 'num') { add('implicitConv', 'mid', { ...at, line: x.line }, fx({ expr: snip(x), col: a.parts.join('.'), type: ta, kind: 'num' }, src(x), replaceIn(x, [[o, `'${src(o)}'`]]))); break; }
            if (dialect === 'tsql' && /^(var)?char\b|^varchar|^char|^text$/i.test(ta) && o.k === 'lit' && o.lt === 'str' && /^N'/i.test(sql.slice(o.s, o.s + 2))) { add('implicitConv', 'mid', { ...at, line: x.line }, fx({ expr: snip(x), col: a.parts.join('.'), type: ta, kind: 'nchar' }, src(x), replaceIn(x, [[o, src(o).replace(/^[Nn]/, '')]]))); break; }
            if (o.k === 'col' && a === x.l) {
              const tb = colType(o);
              if (tb && family(ta) && family(tb) && family(ta) !== family(tb)) { add('implicitConv', 'mid', { ...at, line: x.line }, { expr: snip(x), col: a.parts.join('.') + ' / ' + o.parts.join('.'), type: ta + ' / ' + tb, kind: 'cols' }); break; }
            }
          }
        }
        // 27. ROW_NUMBER sırası tekil değil: eşit değerlerde hangi satırın 1 olacağı her çalıştırmada değişebilir
        if (x.k === 'fn' && x.u === 'ROW_NUMBER' && x.over && x.over.order && x.over.order.length && res.colKeysOf) {
          const cols = [...(x.over.partition || []), ...x.over.order.map(o => o.e)].filter(e => e.k === 'col');
          const info = x.over.order.map(o => res.colKeysOf(o.e)).find(Boolean);
          if (info && info.keys.length) {
            const used = new Set(cols.map(c => { const k = res.colKeysOf(c); return k && k.node === info.node ? k.col : null; }).filter(Boolean));
            if (!info.keys.some(k => k.cols.every(c => used.has(c)))) { const t0 = src(x); const q = (x.over.order[0].e.parts || []).slice(0, -1).join('.'); const keyTxt = (info.keys[0].orig || info.keys[0].cols).map(c => (q ? q + '.' : '') + c).join(', '); add('rowNumberTie', 'info', { ...at, line: x.line }, fx({ expr: snip(x, 100), key: info.keys[0].cols.join(', ') }, t0, /\)\s*$/.test(t0) ? t0.replace(/\)\s*$/, `, ${keyTxt})`) : null)); }
          }
        }
        // 24. FORMAT(): T-SQL'de satır başına .NET çağrısı; WHERE/JOIN/GROUP BY'da hem yavaş hem dizin dışı
        if (x.k === 'fn' && x.u === 'FORMAT' && dialect === 'tsql' && (role === 'WHERE' || role === 'JOIN')) add('formatSlow', 'mid', { ...at, line: x.line }, { expr: snip(x), where: role });
      });
    }
    if (sel && dialect === 'tsql') for (const g of sel.groupBy || []) walk(g, x => { if (x.k === 'fn' && x.u === 'FORMAT') add('formatSlow', 'mid', { ...at, line: x.line }, { expr: snip(x), where: 'GROUP BY' }); });
    // 22. DISTINCT + GROUP BY: DISTINCT bir şey değiştirmez
    if (sel && sel.distinct && !sel.distinctOn && sel.groupBy && sel.groupBy.length && !sel.rollupOnly && !sel.groupBy.some(g => g.k === 'fn' && /^(ROLLUP|CUBE|GROUPING SETS)$/i.test(g.u || ''))) add('distinctGroupBy', 'info', at, {});
    // 23. ORDER BY 2: sütun sırası değişince sessizce başka sütuna göre sıralar (yalnız en dış sorgu)
    if (b.orderBy && b.orderBy.length && (b.role === 'top' || b.role === 'insert' || b.role === 'view') && b.orderBy.some(o => isIntLit(o.e))) {
      const nameOf = it => it && (it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : src(it.expr)));
      const ok = sel && b.orderBy.every(o => !isIntLit(o.e) || nameOf(sel.items[+o.e.v - 1]));
      const parts = b.orderBy.map(o => [o.e, isIntLit(o.e) && sel ? nameOf(sel.items[+o.e.v - 1]) : src(o.e)]);
      add('orderByOrdinal', 'info', at, fx({ n: b.orderBy.filter(o => isIntLit(o.e)).map(o => o.e.v).join(', ') }, ok ? 'ORDER BY ' + b.orderBy.map(o => src(o.e) + (o.desc ? ' DESC' : '')).join(', ') : null, ok ? 'ORDER BY ' + parts.map(([e, n], i) => n + (b.orderBy[i].desc ? ' DESC' : '')).join(', ') : null));
    }
    // 28. Çift sayım (fan-out): başlık tablosu detay tablosuyla join'lenip başlığın tutarı toplanıyor.
    // Şema varsa kesin: join sağ tablonun hiçbir anahtarını kapsamıyor. Şema yoksa ad kalıbı: sağdaki join sütunu
    // soldaki tablonun adını taşıyor (ss.SiparisId = s.SiparisId) ve sağ tablonun kendi kimliği değil.
    if (sel && (sel.groupBy.length || sel.items.some(it => it.expr && classify(it.expr) === 'agg'))) {
      const sums = [];
      for (const it of sel.items) if (it.expr) walk(it.expr, y => { if (y.k === 'fn' && (y.u === 'SUM' || y.u === 'AVG') && !y.distinct && !y.over && y.args[0]) sums.push(y); });
      const baseL = n => String(n || '').toLowerCase().replace(TR_FOLD, trFold).split('.').pop().replace(/[\[\]"`]/g, '').replace(/^(tbl_?|t_)/, '');
      for (const j of b.joins) {
        if (!['INNER', 'LEFT'].includes(j.kind) || !j.on || j.right.length !== 1) continue;
        const R = j.right[0]; if (R.kind !== 'table') continue;
        const eqs = conjuncts(j.on).filter(c => c.k === 'bin' && c.op === '=' && c.l.k === 'col' && c.r.k === 'col');
        const pairs = eqs.map(c => { const lr = c.l.ref && c.l.ref.src === R, rr = c.r.ref && c.r.ref.src === R; return lr && !rr ? [c.l, c.r] : rr && !lr ? [c.r, c.l] : null; }).filter(Boolean);
        if (!pairs.length) continue;
        const leftSrc = new Set(pairs.map(([, o]) => o.ref && o.ref.src).filter(Boolean));
        const inflated = sums.filter(y => { const cs = colsOf(y.args[0]); return cs.length && cs.every(c => c.ref && c.ref.src && c.ref.src !== R && leftSrc.has(c.ref.src)); });
        if (!inflated.length) continue;
        let many = null, sure = false;
        const ki = res.colKeysOf && res.colKeysOf(pairs[0][0]);
        if (ki && ki.keys.length) { const used = new Set(pairs.map(([rc]) => (res.colKeysOf(rc) || {}).col).filter(Boolean)); many = !ki.keys.some(k => k.cols.every(c => used.has(c))); sure = true; }
        else {
          const rb = baseL(R.name);
          many = pairs.some(([rc, oc]) => { const rn = rc.parts[rc.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold), lb = baseL(oc.ref.src.name); return lb && lb !== rb && rn.includes(lb) && rn !== 'id' && rn !== rb + 'id' && rn !== rb + '_id'; });
        }
        if (!many) continue;
        const rcol = src(pairs[0][0]);
        add('fanOut', sure ? 'high' : 'mid', { ...at, line: j.line, node: R.node.id }, chk({ right: name(R), left: [...leftSrc].map(name).join(', '), sums: inflated.map(y => snip(y, 60)).join(', '), sure }, `SELECT ${rcol}, COUNT(*) AS eslesen_satir\nFROM ${srcRef(R)}\nGROUP BY ${rcol}\nHAVING COUNT(*) > 1`));
      }
    }
    // 15. WHERE'siz UPDATE / DELETE
    if (b.dml && !b.dml.where && !b.joins.length && b.scope.sources.length <= 1 && !(b.scope.sources[0] && ['cte', 'subquery'].includes(b.scope.sources[0].kind))) { const tmp = node && (/^[#@]/.test(node.name || '') || /staging|(^|[._])stg[._]|(^|[._])stage[._]|_stage$|^stg\./i.test(node.name || '')); add('dmlNoWhere', tmp ? 'info' : 'high', at, chk({ op: b.dml.kind.toUpperCase(), table: node && node.name, temp: tmp }, node && node.name && !tmp ? `SELECT COUNT(*) AS etkilenecek_satir FROM ${node.name}` : null)); }
  }
  // Kullanılmayan CTE
  for (const u of res.unusedCtes || []) add('unusedCte', 'mid', { stmt: u.stmt, line: u.cte.def.line, node: u.cte.node.id }, { name: u.cte.name });
  // UNION (ALL'sız)
  for (const u of res.unionDistinct || []) add('unionDistinct', 'info', { stmt: u.stmt, line: u.line, node: u.node }, {});
  // Belirsiz sütunlar: blok başına tek bulgu
  const amb = new Map();
  for (const a of res.ambiguous || []) { const k = a.stmt + '|' + a.block; if (!amb.has(k)) amb.set(k, { ...a, names: new Set(), guessed: 0 }); const g = amb.get(k); if (!g.names.has(a.name) && a.guessed) g.guessed++; g.names.add(a.name); }
  for (const a of amb.values()) add('ambiguousCol', 'info', { stmt: a.stmt, line: a.line, node: a.node }, { cols: [...a.names].slice(0, 8).join(', '), more: Math.max(0, a.names.size - 8), guessed: a.guessed });
  // READ UNCOMMITTED yalıtım düzeyi
  for (const st of res.statements) {
    // MERGE … WHEN NOT MATCHED BY SOURCE THEN DELETE: kaynakta olmayan her hedef satırı silinir; kaynak süzülmüşse süzgeç dışı kalan satırlar da gider
    if (st.kind === 'merge' && st.deleteBySource) {
      const ps = res.parsed && res.parsed.statements[st.index];
      const tg = ps && ps.target, sc = ps && ps.from && ps.from[0], on = ps && ps.where;
      const q = tg && sc && on && tg.s != null && sc.s != null ? `SELECT COUNT(*) AS silinecek_satir\nFROM ${src(tg)}\nWHERE NOT EXISTS (SELECT 1 FROM ${src(sc)} WHERE ${src(on)})` : null;
      add('mergeDeleteBySource', st.sourceFiltered ? 'high' : 'mid', { stmt: st.index, line: st.line, node: st.result }, chk({ table: st.target, filtered: !!st.sourceFiltered }, q));
    }
    if (st.kind === 'other' && /ISOLATION\s+LEVEL\s+READ\s+UNCOMMITTED/i.test(sql.slice(st.s, st.end))) add('nolock', 'mid', { stmt: st.index, line: st.line, node: null }, { table: 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED' });
  }
  // yinelenenleri ayıkla (aynı kural, ifade, satır, parametre)
  const seen = new Set(); const out = [];
  for (const f of F) { const k = [f.rule, f.stmt, f.line, JSON.stringify(f.params)].join('|'); if (seen.has(k)) continue; seen.add(k); out.push(f); }
  out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.stmt - b.stmt || a.line - b.line);
  out.forEach((f, i) => f.id = 'f' + i);
  return out;
}

function isSingleRow(res, src) {
  if (src.kind === 'values') { const it = src.srcItem; return !!(it && it.values && it.values.rows.length === 1); }
  if (src.kind !== 'derived') return false;
  const b = res.blocks.find(x => x.consumer === src.node.id);
  return !!(b && b.sel && !b.sel.groupBy.length && b.sel.items.length && b.sel.items.every(it => it.expr && (classify(it.expr) === 'agg' || classify(it.expr) === 'const')));
}
function subqueryExcludesNull(q) {
  const sel = q && q.body && q.body.type === 'select' ? q.body : null;
  if (!sel || sel.items.length !== 1 || !sel.items[0].expr) return false;
  const e = sel.items[0].expr;
  const target = e.k === 'col' ? e.parts[e.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold) : null;
  if (!target) return false;
  return conjuncts(sel.where).some(c => c.k === 'is' && c.not && c.what === 'NULL' && c.e.k === 'col' && c.e.parts[c.e.parts.length - 1].toLowerCase().replace(TR_FOLD, trFold) === target);
}
