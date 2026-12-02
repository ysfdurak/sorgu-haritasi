// Sorgu Haritası: risk kuralları. Kurallar veriyi görmeden, yalnız sorgunun yapısına bakar;
// bu yüzden bulgular "olabilir" diliyle yazılır. Her kural bir fonksiyondur ve ayrı test edilir.
// Bulgu: { rule, sev: 'high'|'mid'|'info', stmt, line, node, params }
// Metinler i18n.js'deki findingText ile üretilir.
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

export function runRules(res) {
  const F = [];
  const add = (rule, sev, at, params = {}) => F.push({ rule, sev, stmt: at.stmt, line: at.line, node: at.node, params });
  const sql = res.sql;
  const snip = (e, m = 120) => snippet(sql, e, m);
  const name = s => s.alias ? (s.alias.toLowerCase() === String(s.name).toLowerCase().split('.').pop() ? s.name : `${s.alias} (${s.name})`) : s.name;
  const dialect = res.dialect;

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
      const singleRow = g => g.length === 1 && (/^dual$/i.test(g[0].name) || isSingleRow(res, g[0]));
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
          add('leftToInner', 'high', { ...at, line: c.line, node: hit[0].node.id }, { join: j.kind === 'OUTER APPLY' ? 'OUTER APPLY' : `${j.kind} JOIN`, table: hit.map(name).join(', '), cond: snip(c), isNotNull: c.k === 'is' });
        }
      }
    }
    for (const [role, e] of exprs) {
      walk(e, x => {
        // 3. NOT IN (alt sorgu)
        if (x.k === 'in' && x.not && x.query) {
          if (!subqueryExcludesNull(x.query)) add('notInNull', 'high', { ...at, line: x.line }, { cond: snip(x, 100) });
        }
        // 4. = NULL
        if (x.k === 'bin' && (x.op === '=' || x.op === '<>' || x.op === '!=') && (isNullLit(x.l) || isNullLit(x.r))) add('eqNull', 'high', { ...at, line: x.line }, { cond: snip(x), not: x.op !== '=' });
        // Oracle (+)
        if (x.k === 'col' && x.outerPlus) add('oldOuterJoin', 'mid', { ...at, line: x.line }, { col: x.parts.join('.') });
      });
    }
    // 5. GROUP BY'da olmayan, toplanmayan sütun
    if (sel && (sel.groupBy.length || sel.items.some(it => it.expr && classify(it.expr) === 'agg')) && !sel.rollupOnly) {
      const keyOf = e => {
        if (e.k === 'col' && e.ref && e.ref.keys && e.ref.keys.length === 1) return 'k:' + e.ref.keys[0];
        return 't:' + snip(e, 400).toLowerCase().replace(/[\s\[\]"`]/g, '');
      };
      const keys = new Set();
      for (const g of sel.groupBy) {
        if (g.k === 'lit' && g.lt === 'num') { const it = sel.items[+g.v - 1]; if (it && it.expr) { keys.add(keyOf(it.expr)); colsOf(it.expr).forEach(c => keys.add(keyOf(c))); } continue; }
        if (g.k === 'col' && g.parts.length === 1 && g.ref && g.ref.alias) { const it = sel.items.find(i => i.alias && i.alias.toLowerCase() === g.parts[0].toLowerCase()); if (it) { keys.add(keyOf(it.expr)); colsOf(it.expr).forEach(c => keys.add(keyOf(c))); } continue; }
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
          add('nonSargable', 'mid', { ...at, line: c.line }, { cond: snip(c), fn: s.k === 'fn' ? s.u : 'CAST', col: inner[0].parts.join('.'), year: s.k === 'fn' && s.u === 'YEAR' && others[0] && others[0].k === 'lit' ? others[0].v : null });
          return true;
        };
        if (!tryFlag(side, others) && cmp.length === 2) tryFlag(others[0], [side]);
        if (c.k === 'bin' && c.op === 'LIKE' && c.r && c.r.k === 'lit' && c.r.lt === 'str' && /^[%_]/.test(c.r.v) && c.l.k === 'col') add('leadingWildcard', 'info', { ...at, line: c.line }, { cond: snip(c) });
        // 8. Tarih-saat sütununda BETWEEN / <= gün sonu
        const dateOnly = e => e && e.k === 'lit' && (e.lt === 'date' || e.lt === 'str') && (/^\d{4}-\d{2}-\d{2}$/.test(e.v) || /^\d{8}$/.test(e.v) || /^\d{2}\.\d{2}\.\d{4}$/.test(e.v));
        // Sütun adı yalnız gün tutuyorsa (gun, _PARTITIONDATE) atlanır; saat ipucu varsa orta, yoksa bilgi
        const dsev = col => { const n = col.parts[col.parts.length - 1]; if (DATE_ONLY_NAME.test(n)) return null; return TIME_NAME.test(n) ? 'mid' : 'info'; };
        if (c.k === 'between' && c.e.k === 'col' && dateOnly(c.hi) && !c.not) { const sv = dsev(c.e); if (sv) add('betweenDate', sv, { ...at, line: c.line }, { cond: snip(c), col: c.e.parts.join('.'), hi: c.hi.v }); }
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
    if (sel && sel.items.some(it => it.star) && subRole !== 'EXISTS') {
      if (b.role === 'insert') add('selectStarInsert', 'mid', at, { target: node && node.name });
      else if (b.role === 'view' || b.role === 'cte' || b.role === 'derived') add('selectStar', 'info', at, { where: b.role, name: node && node.name });
    }
    // 14. Alt sorguda TOP'suz ORDER BY
    if ((b.role === 'cte' || b.role === 'derived' || b.role === 'view' || b.role === 'sub') && b.orderBy && b.orderBy.length && !limited) add('orderInSub', 'info', at, { where: b.role, name: node && node.name });
    // 15. WHERE'siz UPDATE / DELETE
    if (b.dml && !b.dml.where && !b.joins.length && b.scope.sources.length <= 1 && !(b.scope.sources[0] && ['cte', 'subquery'].includes(b.scope.sources[0].kind))) add('dmlNoWhere', 'high', at, { op: b.dml.kind.toUpperCase(), table: node && node.name });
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
    if (st.kind === 'merge' && st.deleteBySource) add('mergeDeleteBySource', st.sourceFiltered ? 'high' : 'mid', { stmt: st.index, line: st.line, node: st.result }, { table: st.target, filtered: !!st.sourceFiltered });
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
  const target = e.k === 'col' ? e.parts[e.parts.length - 1].toLowerCase() : null;
  if (!target) return false;
  return conjuncts(sel.where).some(c => c.k === 'is' && c.not && c.what === 'NULL' && c.e.k === 'col' && c.e.parts[c.e.parts.length - 1].toLowerCase() === target);
}
