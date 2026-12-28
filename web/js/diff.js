// Sorgu Haritası: iki sürüm arasında anlam farkı. "Rapor dün 1.200 satır, bugün 1.150; sorguda ne değişti?"
// Metin farkı yerine yapı farkı: okunan tablolar, join türü ve koşulu, filtreler, gruplama, TOP/LIMIT, küme işlemleri,
// her adımdaki sütunların formülü, bulgular. Satır sayısını etkileyebilecek değişiklikler ayrıca işaretlenir.
// 0.8.0: "anlam farkı yok" cümlesi yapı karşılaştırmasına değil kanıta dayanır: iki sürümün belirteçleri yorum, boşluk,
// ad harfi ve takma ad dışında birebir aynı olmalıdır. Aynı değilse ve nedeni sınıflanamıyorsa değişiklik yine söylenir.
import { TR_FOLD, trFold } from './fold.js';
import { run, outputsOf } from './core.js';
import { conjuncts } from './rules.js';
import { snippet } from './analyze.js';
import { tokenize } from './lexer.js';

// Adların harf karşılaştırması: ı/i ayrımı korunur (tutari ile tutarı ayrı sütun olabilir)
const nameLow = s => String(s).toLowerCase().replace(/\u0307/g, '');

const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);

// --- belirteç düzeyi ---
// Anlam taşımayan sözcükler: takma addan önceki AS, INNER JOIN'deki INNER, LEFT OUTER'daki OUTER, ASC
function noise(T, i) {
  const t = T[i], n = T[i + 1]; if (t.t !== 'word') return t.t === 'op' && t.v === ';' || t.t === 'go';
  if (t.u === 'INNER') return !!n && n.u === 'JOIN';
  if (t.u === 'OUTER') return !!n && n.u === 'JOIN' && i > 0 && ['LEFT', 'RIGHT', 'FULL'].includes(T[i - 1].u);
  return t.u === 'ASC' || t.u === 'AS';
}
// Tırnaklı ad: PostgreSQL, Oracle ve Snowflake'te harf duyarlıdır ("Ad" ile ad aynı sütun olmayabilir)
function canonTok(t, sql, d) {
  const raw = sql.slice(t.s, t.e);
  if (t.t === 'str' || t.t === 'num') return raw; // sabitler harfi harfine
  if (t.t === 'qid') { if (t.bq && d === 'bigquery' && t.v !== t.v.toLowerCase()) return raw; /* BigQuery tablo adı harf duyarlıdır; küçük harfli adda tırnak fark değildir */ const plain = d === 'postgres' ? t.v === t.v.toLowerCase() : d === 'oracle' || d === 'snowflake' ? t.v === t.v.toUpperCase() : true; return plain ? nameLow(t.v) : `"${t.v}"`; }
  if (t.t === 'op') return t.v === '!=' ? '<>' : t.v;
  return nameLow(raw);
}
// İfadenin takma adları: ad → okunabilir karşılık (tablo adı). Aynı tablo iki kez geçerse sırası eklenir.
function aliasMap(res, i) {
  const labels = new Map(), byName = new Map(), defs = new Set();
  for (const b of res.blocks.filter(x => x.stmt === i)) for (const s of b.scope.sources) {
    const it = s.srcItem; if (!s.alias || !it || !it.aliasAt) continue;
    defs.add(it.aliasAt.s);
    const a = low(s.alias), n = s.kind === 'table' || s.kind === 'cte' ? low(s.name) : s.kind;
    if (labels.has(a)) continue;
    if (!byName.has(n)) byName.set(n, 0);
    const k = byName.get(n) + 1; byName.set(n, k);
    labels.set(a, k > 1 || s.kind !== 'table' && s.kind !== 'cte' ? `${n}#${k}` : n);
  }
  return { labels, defs };
}
// Bir ifadenin belirteçleri: { c: karşılaştırma metni, s, e }. Takma adlar ilk görülme sırasıyla adlandırılır (§1, §2…),
// böylece "t a … a.x" ile "t z … z.x" aynıdır. Takma ad çıplak sözcük olarak da geçiyorsa (a: satırın tamamı) çevrilmez.
function canonStmt(res, T, i) {
  const st = res.statements[i], { defs, labels } = aliasMap(res, i);
  const toks = T.filter((t, k) => t.s >= st.s && t.e <= st.end && !noise(T, k));
  const role = k => { const t = toks[k]; if (t.t !== 'word' && t.t !== 'qid') return 0; if (!labels.has(low(t.v))) return 0; if (defs.has(t.s)) return 1; const p = toks[k - 1], n = toks[k + 1]; if (p && p.t === 'op' && p.v === '.') return 0; return n && n.t === 'op' && n.v === '.' ? 1 : 2; };
  const roles = toks.map((t, k) => role(k)), bare = new Set(toks.filter((t, k) => roles[k] === 2).map(t => low(t.v)));
  const order = new Map();
  // FOR JSON / FOR XML: takma ad ve sütun adının harfi çıktıdaki anahtara dönüşür; hiçbir ad farkı yok sayılmaz
  const exact = toks.some((t, k) => t.u === 'FOR' && toks[k + 1] && ['JSON', 'XML'].includes(toks[k + 1].u));
  return toks.map((t, k) => {
    if (exact) return { c: res.sql.slice(t.s, t.e), s: t.s, e: t.e };
    let c = canonTok(t, res.sql, res.dialect);
    if (roles[k] === 1 && !bare.has(low(t.v))) { const a = low(t.v); if (!order.has(a)) order.set(a, order.size + 1); c = '§' + order.get(a); }
    return { c, s: t.s, e: t.e };
  });
}

// --- yapı düzeyi ---
function facts(res, T, i) {
  const sql = res.sql, st = res.statements[i], { labels } = aliasMap(res, i);
  // İfadenin karşılaştırma metni: takma ad yerine tablo adı, metin sabitleri harfi harfine
  const canon = (e) => {
    if (!e || e.s == null) return '';
    const out = [];
    for (let k = T.from(e.s); k < T.length && T[k].e <= e.end; k++) {
      if (noise(T, k)) continue;
      const t = T[k], n = T[k + 1], p = T[k - 1];
      const q = (t.t === 'word' || t.t === 'qid') && n && n.v === '.' && !(p && p.v === '.') && labels.get(low(t.v));
      out.push(q || canonTok(t, sql, res.dialect));
    }
    return out.join(' ');
  };
  const show = (e, m = 300) => snippet(sql, e, m);
  const tables = new Map();
  for (const id of st.nodes) { const n = res.nodes.get(id); if (n && n.kind === 'table') tables.set(low(n.name), { text: low(n.name), line: n.line }); }
  const F = { tables, joins: new Map(), filters: new Map(), groups: new Map(), distinct: new Map(), limits: new Map(), orders: new Map(), cols: new Map(), outs: new Map(), sets: [], aliasDefs: [], kind: st.kind, target: st.target };
  const seenOwner = new Map(), anon = new Map();
  const ownerOf = (id) => { // sahibin adı (ekranda) ve benzersiz anahtarı
    const n = res.nodes.get(id); const name = !n || n.kind === 'result' || n.kind === 'target' || n.kind === 'view' ? '' : n.name || '';
    if (name || !n || ['result', 'target', 'view'].includes(n.kind)) return [name, name ? low(name) : ''];
    if (!anon.has(id)) anon.set(id, anon.size + 1);
    return ['', '?' + anon.get(id)];
  };
  for (const b of res.blocks.filter(x => x.stmt === i)) {
    const [scope, ok] = ownerOf(b.consumer);
    const bn = seenOwner.get(b.consumer) || 0; seenOwner.set(b.consumer, bn + 1);
    const key = bn ? `${ok}/${bn + 1}` : ok;
    for (const s of b.scope.sources) if (s.srcItem) F.aliasDefs.push(s.srcItem);
    const nth = new Map();
    for (const j of b.joins) for (const r of j.right) {
      const base = `${key}|${low(r.kind === 'derived' || r.kind === 'values' || r.kind === 'pivot' ? r.kind : r.name)}`, k0 = (nth.get(base) || 0) + 1; nth.set(base, k0);
      F.joins.set(`${base}|${k0}`, { scope, table: r.name, alias: r.alias, kind: (j.natural ? 'NATURAL ' : '') + j.kind, cond: j.on ? show(j.on) : j.using ? `USING (${j.using.join(', ')})` : '', canon: j.on ? canon(j.on) : j.using ? 'using ' + j.using.map(low).join(',') : '', line: j.line, node: j });
    }
    const put = (e, role) => { for (const c of conjuncts(e)) F.filters.set(`${key}|${role}|${canon(c)}`, { scope, text: show(c), line: c.line, role, node: c }); };
    put(b.sel ? b.sel.where : b.dml ? b.dml.where : null, b.dml && b.dml.kind === 'merge' ? 'ON' : 'WHERE');
    const sel = b.sel; if (!sel) continue;
    put(sel.having, 'HAVING'); put(sel.qualify, 'QUALIFY');
    const list = (es, m) => ({ scope, text: es.map(e => show(e, m)).join(', '), canon: es.map(canon).join(' , '), nodes: es, line: es[0].line });
    if (sel.groupBy && sel.groupBy.length) F.groups.set(key, list(sel.groupBy, 120));
    F.distinct.set(key, { scope, on: !!sel.distinct, line: sel.line, node: { s: sel.s, end: sel.items[0] && sel.items[0].s != null ? sel.items[0].s : sel.s } });
    const lim = [sel.top, b.limit].filter(x => x && x.s != null);
    if (lim.length) F.limits.set(key, { ...list(lim, 80), line: lim[0].line || sel.line });
    if (b.orderBy && b.orderBy.length) F.orders.set(key, { ...list(b.orderBy, 120), limited: lim.length > 0 });
    // Seçilen sütunlar: CTE, alt sorgu ve UNION kolları dahil her adımda
    const names = new Map();
    sel.items.forEach((it, n) => {
      const nm = it.star ? '*' : it.alias || (it.expr && it.expr.k === 'col' ? it.expr.parts[it.expr.parts.length - 1] : '') || '';
      const label = nm || `(${n + 1})`; const l = bn ? `#${n}` : low(label), c = (names.get(l) || 0) + 1; names.set(l, c);
      F.cols.set(`${key}|${l}|${c}`, { scope, branch: bn, name: label, text: it.star ? show(it) : show(it.expr, 240), canon: it.star ? canon(it) : canon(it.expr), line: it.line, node: it });
    });
  }
  for (const o of res.setOrders || []) {
    const n = res.nodes.get(o.node); if (!n || n.stmt !== i) continue; const [scope, ok] = ownerOf(o.node), key = ok + '/set';
    if (o.limit && o.limit.s != null) F.limits.set(key, { scope, text: show(o.limit, 80), canon: canon(o.limit), nodes: [o.limit], line: o.limit.line });
    if (o.orderBy && o.orderBy.length) F.orders.set(key, { scope, text: o.orderBy.map(x => show(x, 120)).join(', '), canon: o.orderBy.map(canon).join(' , '), nodes: o.orderBy, line: o.orderBy[0].line, limited: !!o.limit });
  }
  for (const o of res.setOps || []) if (o.stmt === i) F.sets.push({ scope: ownerOf(o.node)[0], text: o.op + (o.all ? ' ALL' : ''), line: o.line, node: o.at });
  // DML'de SET / INSERT sütunları; SELECT'te yalnız kaynağı değişen (metni aynı kalan) sütunlar için
  const dmlSets = new Map(); for (const b of res.blocks) if (b.stmt === i && b.dml) (b.dml.sets || []).forEach((s, k) => dmlSets.set(k, s));
  outputsOf(res, i).forEach((o, k) => { const s = dmlSets.get(k); F.outs.set(low(o.name), { name: o.name, text: o.expr || o.name, canon: s && s.e ? canon(s.e) : null, node: s, line: s ? s.line : null, sources: [...new Set(o.sources.filter(x => !x.rows).map(x => low(`${x.table}.${x.column}`)))].sort() }); });
  F.dml = dmlSets.size > 0;
  F.findings = res.findings.filter(f => f.stmt === i);
  return F;
}

// Betikte ifadeleri eşle: önce tür + hedef (INSERT rapor.X ↔ INSERT rapor.X), sonra sırayla haritalananlar
function pairStatements(a, b) {
  const ma = a.stats.filter(s => s.mappable), mb = b.stats.filter(s => s.mappable);
  const pairs = []; const usedB = new Set();
  for (const s of ma) { const t = mb.find(x => !usedB.has(x.index) && x.kind === s.kind && x.target && s.target && low(x.target) === low(s.target)); if (t) { pairs.push([s.index, t.index]); usedB.add(t.index); } }
  const restA = ma.filter(s => !pairs.some(p => p[0] === s.index)), restB = mb.filter(s => !usedB.has(s.index));
  for (let k = 0; k < Math.max(restA.length, restB.length); k++) pairs.push([restA[k] ? restA[k].index : null, restB[k] ? restB[k].index : null]);
  return pairs;
}

// Belirteç dizilerinin ortak olmayan parçaları. Çok uzun farkta hizalama yapılmaz, ortadaki bölüm tek parça sayılır.
function hunks(a, b) {
  let p = 0, qa = a.length, qb = b.length;
  while (p < qa && p < qb && a[p].c === b[p].c) p++;
  while (qa > p && qb > p && a[qa - 1].c === b[qb - 1].c) { qa--; qb--; }
  const n = qa - p, m = qb - p;
  if (n * m > 4_000_000) return { del: a.slice(p, qa), ins: b.slice(p, qb) };
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[p + i].c === b[p + j].c ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const del = [], ins = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[p + i].c === b[p + j].c) { i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) ins.push(b[p + j++]); else del.push(a[p + i++]);
  }
  return { del, ins };
}
const GLUE = new Set([',', '(', ')', 'and', 'where', 'on', 'join', 'left', 'right', 'full', 'cross', 'from', 'group', 'order', 'by', 'having', 'select', 'distinct', 'qualify', 'with']);
const textOf = (sql, toks) => { if (!toks.length) return ''; const parts = []; let s = toks[0].s, e = toks[0].e; for (const t of toks.slice(1)) { if (t.s - e < 40 && !/[;]/.test(sql.slice(e, t.s))) e = t.e; else { parts.push(sql.slice(s, e)); s = t.s; e = t.e; } } parts.push(sql.slice(s, e)); const x = parts.join(' … ').replace(/\s+/g, ' '); return x.length > 300 ? x.slice(0, 299) + '…' : x; };

const fkey = f => `${f.rule}|${JSON.stringify(Object.fromEntries(Object.entries(f.params || {}).filter(([k]) => !['fix', 'check'].includes(k))))}`;

export function diffQueries(oldSql, newSql, opts = {}) {
  const A = run(oldSql, opts), B = run(newSql, { ...opts, dialect: opts.dialect && opts.dialect !== 'auto' ? opts.dialect : A.dialect });
  const out = { dialect: B.dialect, statements: [], totals: { rows: 0, values: 0, unsure: 0, order: 0, other: 0, newFindings: 0, resolved: 0 } };
  const toks = (r) => { const T = tokenize(r.sql, r.dialect); T.from = (pos) => { let lo = 0, hi = T.length; while (lo < hi) { const m = (lo + hi) >> 1; if (T[m].s < pos) lo = m + 1; else hi = m; } return lo; }; return T; };
  const TA = toks(A), TB = toks(B), pairs = pairStatements(A, B);
  for (const [ia, ib] of pairs) {
    const ch = [];
    const push = (kind, impact, text, extra = {}) => ch.push({ kind, impact, text, ...extra });
    if (ia == null) { const st = B.statements[ib]; push('stmtAdded', 'rows', '', { target: st.target, statKind: st.kind, line: st.line }); out.statements.push({ a: null, b: ib, label: `${st.kind}${st.target ? ' ' + st.target : ''}`, changes: ch }); continue; }
    if (ib == null) { const st = A.statements[ia]; push('stmtRemoved', 'rows', '', { target: st.target, statKind: st.kind, line: st.line }); out.statements.push({ a: ia, b: null, label: `${st.kind}${st.target ? ' ' + st.target : ''}`, changes: ch }); continue; }
    const stB = B.statements[ib], label = `${stB.kind}${stB.target ? ' ' + stB.target : ''}`;
    const ca = canonStmt(A, TA, ia), cb = canonStmt(B, TB, ib);
    // Kanıt: belirteçler birebir aynıysa fark yoktur (yalnız takma ad, boşluk, yorum değişmiştir)
    if (ca.length === cb.length && ca.every((t, k) => t.c === cb[k].c)) { out.statements.push({ a: ia, b: ib, label, line: stB.line, changes: ch }); continue; }
    const fa = facts(A, TA, ia), fb = facts(B, TB, ib);
    const ra = [], rb = []; // açıklanan bölgeler (eski / yeni metinde)
    const span = (list, n) => { if (!n) return; for (const x of Array.isArray(n) ? n : [n]) if (x && x.s != null) list.push([x.s, x.end]); };
    for (const it of fa.aliasDefs) span(ra, it.aliasAt); for (const it of fb.aliasDefs) span(rb, it.aliasAt);
    for (const [k, t] of fb.tables) if (!fa.tables.has(k)) push('tableAdded', 'rows', t.text);
    for (const [k, t] of fa.tables) if (!fb.tables.has(k)) push('tableRemoved', 'rows', t.text);
    // Adı değişen tablo (FROM eski → FROM yeni): metindeki adı açıklanmış sayılır
    const named = (F, G, list) => { for (const it of F.aliasDefs) if (it.type === 'table' && it.name && !G.tables.has(low(it.name)) && F.tables.has(low(it.name))) span(list, it); };
    named(fa, fb, ra); named(fb, fa, rb);
    const jl = j => `${j.table}${j.alias ? ' ' + j.alias : ''}`;
    for (const [k, j] of fb.joins) {
      const o = fa.joins.get(k);
      if (!o) { push('joinAdded', 'rows', `${j.kind} JOIN ${jl(j)}`, { cond: j.cond, line: j.line, scope: j.scope }); span(rb, tail(j)); continue; }
      if (o.kind !== j.kind) { push('joinKind', 'rows', jl(j), { from: o.kind, to: j.kind, line: j.line, scope: j.scope }); }
      if (o.canon !== j.canon) { push('joinCond', 'rows', jl(j), { from: o.cond, to: j.cond, line: j.line, scope: j.scope }); span(ra, o.node.on || tail(o)); span(rb, j.node.on || tail(j)); }
    }
    for (const [k, j] of fa.joins) if (!fb.joins.has(k)) { push('joinRemoved', 'rows', `${j.kind} JOIN ${jl(j)}`, { cond: j.cond, scope: j.scope }); span(ra, tail(j)); }
    for (const [k, f] of fb.filters) if (!fa.filters.has(k)) { push('filterAdded', 'rows', f.text, { role: f.role, line: f.line, scope: f.scope }); span(rb, f.node); }
    for (const [k, f] of fa.filters) if (!fb.filters.has(k)) { push('filterRemoved', 'rows', f.text, { role: f.role, scope: f.scope }); span(ra, f.node); }
    const pair = (ma, mb, kind, impact) => {
      for (const k of new Set([...mb.keys(), ...ma.keys()])) {
        const o = ma.get(k), n = mb.get(k); if (o && n && o.canon === n.canon) continue;
        const x = n || o; push(kind, typeof impact === 'function' ? impact(o, n) : impact, x.scope, { from: o ? o.text : '', to: n ? n.text : '', scope: x.scope, ...(n && n.line ? { line: n.line } : {}) });
        if (o) span(ra, o.nodes); if (n) span(rb, n.nodes);
      }
    };
    pair(fa.groups, fb.groups, 'groupBy', 'rows');
    pair(fa.limits, fb.limits, 'limit', 'rows');
    // TOP/LIMIT varken sıralama hangi satırların geleceğini belirler; yoksa yalnız satırların sırasını
    pair(fa.orders, fb.orders, 'orderBy', (o, n) => (o && o.limited) || (n && n.limited) ? 'rows' : 'order');
    for (const [k, d] of fb.distinct) if (fa.distinct.has(k) && fa.distinct.get(k).on !== d.on) { push('distinct', 'rows', d.scope, { to: d.on, scope: d.scope, line: d.line }); }
    const sa = fa.sets.map(x => x.text).join(', '), sb = fb.sets.map(x => x.text).join(', ');
    if (sa !== sb) { const x = fb.sets[0] || fa.sets[0]; push('setOp', 'rows', x.scope, { from: sa, to: sb, scope: x.scope, ...(fb.sets[0] ? { line: fb.sets[0].line } : {}) }); span(ra, fa.sets.map(x => x.node)); span(rb, fb.sets.map(x => x.node)); }
    const touched = new Set();
    for (const [k, o] of fb.cols) {
      const p = fa.cols.get(k), br = o.branch ? { branch: o.branch + 1 } : {};
      if (!p) { push('colAdded', 'values', o.name, { expr: o.text, scope: o.scope, line: o.line, ...br }); span(rb, o.node); touched.add(low(o.name)); continue; }
      if (p.canon !== o.canon) { push('colExpr', 'values', o.name, { from: p.text, to: o.text, scope: o.scope, line: o.line, ...br }); span(ra, p.node); span(rb, o.node); touched.add(low(o.name)); }
    }
    for (const [k, p] of fa.cols) if (!fb.cols.has(k)) { push('colRemoved', 'values', p.name, { scope: p.scope, ...(p.branch ? { branch: p.branch + 1 } : {}) }); span(ra, p.node); touched.add(low(p.name)); }
    for (const [k, o] of fb.outs) {
      const p = fa.outs.get(k);
      if (fb.dml || fa.dml) {
        if (!p) { push('colAdded', 'values', o.name, { expr: o.text, line: o.line }); span(rb, o.node); continue; }
        if ((p.canon ?? p.text) !== (o.canon ?? o.text)) { push('colExpr', 'values', o.name, { from: p.text, to: o.text, line: o.line }); span(ra, p.node); span(rb, o.node); continue; }
      }
      // Formülün metni aynı ama içindeki ad başka bir kaynağa çözülüyor
      if (p && !touched.has(k) && p.sources.join() !== o.sources.join()) push('colSource', 'values', o.name, { from: p.sources.join(', '), to: o.sources.join(', ') });
    }
    if (fb.dml || fa.dml) for (const [k, p] of fa.outs) if (!fb.outs.has(k)) { push('colRemoved', 'values', p.name); span(ra, p.node); }
    // Sınıflanamayan fark: hiçbir değişikliğin açıklamadığı belirteçler. Susmak yerine metniyle gösterilir.
    const H = hunks(ca, cb), free = (list, reg) => list.filter(t => !reg.some(([s, e]) => t.s >= s && t.e <= e));
    const del = free(H.del, ra), ins = free(H.ins, rb), real = [...del, ...ins].some(t => !GLUE.has(t.c) && !/^§/.test(t.c));
    if (real || !ch.length) push('unsure', 'unsure', '', { from: textOf(A.sql, real ? del : H.del), to: textOf(B.sql, real ? ins : H.ins), ...(ins[0] ? { line: lineAt(B.sql, ins[0].s) } : {}) });
    const ka = new Set(fa.findings.map(fkey)), kb = new Set(fb.findings.map(fkey));
    for (const f of fb.findings) if (!ka.has(fkey(f))) { push('findingNew', 'other', f.rule, { finding: f }); out.totals.newFindings++; }
    for (const f of fa.findings) if (!kb.has(fkey(f))) { push('findingResolved', 'other', f.rule, { finding: f }); out.totals.resolved++; }
    out.statements.push({ a: ia, b: ib, label, line: stB.line, changes: ch });
  }
  // Haritalanmayan bölümler (SET, DECLARE, TRUNCATE, IF, değişkenle kurulan dinamik SQL) ve ifadelerin sırası
  const restOf = (r, T, side) => { const sp = pairs.map(p => p[side]).filter(x => x != null).map(x => r.statements[x]); return T.filter((t, k) => !noise(T, k) && !sp.some(s => t.s >= s.s && t.e <= s.end)).map(t => ({ c: canonTok(t, r.sql, r.dialect), s: t.s, e: t.e })); };
  const xa = restOf(A, TA, 0), xb = restOf(B, TB, 1), extra = [];
  if (xa.length !== xb.length || xa.some((t, k) => t.c !== xb[k].c)) { const H = hunks(xa, xb); extra.push({ kind: 'unsure', impact: 'unsure', text: '', from: textOf(A.sql, H.del), to: textOf(B.sql, H.ins), ...(H.ins[0] ? { line: lineAt(B.sql, H.ins[0].s) } : {}) }); }
  // Haritanın görmediği metin: Jinja parçaları ve atlanan {% else %} dalı, MySQL'in çalışan yorumları (/*!80000 … */)
  const ha = hidden(A), hb = hidden(B);
  if (ha.length || hb.length) { const H = hunks(ha, hb), f = H.del.filter(t => t.h), g = H.ins.filter(t => t.h); if (f.length || g.length) extra.push({ kind: 'unsure', impact: 'unsure', text: '', from: textOf(A.raw, f), to: textOf(B.raw, g), ...(g[0] ? { line: lineAt(B.raw, g[0].s) } : {}) }); }
  const both = pairs.filter(p => p[0] != null && p[1] != null).sort((x, y) => x[0] - y[0]);
  if (both.some((p, k) => k && p[1] < both[k - 1][1])) extra.push({ kind: 'stmtOrder', impact: 'unsure', text: '' });
  if (extra.length) out.statements.push({ a: null, b: null, label: '', script: true, changes: extra });
  for (const s of out.statements) for (const c of s.changes) out.totals[c.impact]++;
  out.old = A; out.new = B;
  out.same = out.statements.every(s => !s.changes.length);
  return out;
}
// Join'in sağ tarafı: "JOIN tablo ad ON koşul" bölümü (soldaki tablolar hariç)
const tail = j => { const r = j.node.right[0] && j.node.right[0].srcItem; return { s: r && r.s != null ? r.s : j.node.s, end: j.node.end }; };
const lineAt = (sql, pos) => sql.slice(0, pos).split('\n').length;
// Özgün metnin parçaları; h: çözümlemede başka metne çevrilmiş ya da hiç okunmamış bölüm. Düz ref/source tablo adına çevrildiği için sayılmaz.
function hidden(res) {
  const raw = res.raw; if (!res.jinja && !(res.dialect === 'mysql' && raw.includes('/*!'))) return [];
  const out = [];
  for (const m of raw.matchAll(/\{#[\s\S]*?#\}|\/\*(?!!)[\s\S]*?\*\/|--[^\n]*|\/\*![\s\S]*?\*\/|\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|'(?:[^']|'')*'|[\p{L}\p{N}_]+|\S/gu)) {
    const t = m[0], s = m.index, e = s + t.length; if (/^(\{#|--|\/\*[^!])/.test(t)) continue;
    const tag = /^(\{\{|\{%|\/\*!)/.test(t), c = tag ? t.replace(/^(\{[{%])-?\s*|\s*-?([%}]\})$/g, '$1$2').replace(/\s+/g, ' ') : t[0] === "'" ? t : nameLow(t);
    const plainRef = /^\{\{(ref\(\s*['"][^'"]+['"]\s*\)|source\(\s*['"][^'"]+['"]\s*,\s*['"][^'"]+['"]\s*\))\}\}$/.test(c);
    out.push({ c, s, e, h: plainRef ? false : tag || res.sql.slice(s, e) !== t });
  }
  return out;
}
