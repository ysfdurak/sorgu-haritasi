// Sorgu Haritası: iki sürüm arasında anlam farkı. "Rapor dün 1.200 satır, bugün 1.150; sorguda ne değişti?"
// Metin farkı yerine yapı farkı: okunan tablolar, join türü ve koşulu, filtreler, gruplama, çıktı sütunlarının
// formülü ve kökeni, bulgular. Satır sayısını etkileyebilecek değişiklikler ayrıca işaretlenir.
import { TR_FOLD, trFold } from './fold.js';
import { run, outputsOf, mainStatement } from './core.js';
import { conjuncts } from './rules.js';
import { snippet } from './analyze.js';

const norm = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold).replace(/[\[\]"`]/g, '').replace(/\s+/g, ' ').trim();
const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);

function facts(res, i) {
  const sql = res.sql;
  const st = res.statements[i];
  const tables = new Set();
  for (const id of st.nodes) { const n = res.nodes.get(id); if (n && n.kind === 'table') tables.add(low(n.name)); }
  const joins = new Map(), filters = new Map(), groups = new Map(), distinct = new Map();
  for (const b of res.blocks.filter(x => x.stmt === i)) {
    const owner = res.nodes.get(b.consumer);
    const where = owner ? (owner.kind === 'result' ? '' : (owner.name || '')) : '';
    for (const j of b.joins) for (const r of j.right) {
      const k = `${where}|${low(r.name)}|${low(r.alias || '')}`;
      joins.set(k, { scope: where, table: r.name, alias: r.alias, kind: j.kind, cond: j.on ? snippet(sql, j.on, 300) : '', line: j.line });
    }
    const w = b.sel ? b.sel.where : b.dml ? b.dml.where : null;
    for (const c of conjuncts(w)) filters.set(`${where}|${norm(snippet(sql, c, 300))}`, { scope: where, text: snippet(sql, c, 300), line: c.line, role: 'WHERE' });
    if (b.sel && b.sel.having) for (const c of conjuncts(b.sel.having)) filters.set(`${where}|H|${norm(snippet(sql, c, 300))}`, { scope: where, text: snippet(sql, c, 300), line: c.line, role: 'HAVING' });
    if (b.sel && b.sel.groupBy && b.sel.groupBy.length) groups.set(where, b.sel.groupBy.map(g => snippet(sql, g, 120)).join(', '));
    if (b.sel) distinct.set(where, !!b.sel.distinct);
  }
  const outs = new Map();
  for (const o of outputsOf(res, i)) outs.set(low(o.name), { name: o.name, expr: o.expr || o.name, kind: o.kind, sources: o.sources.filter(s => !s.rows).map(s => low(`${s.table}.${s.column}`)).sort() });
  const findings = res.findings.filter(f => f.stmt === i);
  return { tables, joins, filters, groups, distinct, outs, findings, kind: st.kind, target: st.target };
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

const fkey = f => `${f.rule}|${JSON.stringify(Object.fromEntries(Object.entries(f.params || {}).filter(([k]) => !['fix', 'check'].includes(k))))}`;

export function diffQueries(oldSql, newSql, opts = {}) {
  const A = run(oldSql, opts), B = run(newSql, { ...opts, dialect: opts.dialect && opts.dialect !== 'auto' ? opts.dialect : A.dialect });
  const out = { dialect: B.dialect, statements: [], totals: { rows: 0, values: 0, other: 0, newFindings: 0, resolved: 0 } };
  for (const [ia, ib] of pairStatements(A, B)) {
    const ch = [];
    const push = (kind, impact, text, extra = {}) => ch.push({ kind, impact, text, ...extra });
    if (ia == null) { const fb = facts(B, ib); push('stmtAdded', 'rows', '', { target: fb.target, statKind: fb.kind, line: B.statements[ib].line }); out.statements.push({ a: null, b: ib, label: `${fb.kind}${fb.target ? ' ' + fb.target : ''}`, changes: ch }); continue; }
    if (ib == null) { const fa = facts(A, ia); push('stmtRemoved', 'rows', '', { target: fa.target, statKind: fa.kind, line: A.statements[ia].line }); out.statements.push({ a: ia, b: null, label: `${fa.kind}${fa.target ? ' ' + fa.target : ''}`, changes: ch }); continue; }
    const fa = facts(A, ia), fb = facts(B, ib);
    for (const t of fb.tables) if (!fa.tables.has(t)) push('tableAdded', 'rows', t);
    for (const t of fa.tables) if (!fb.tables.has(t)) push('tableRemoved', 'rows', t);
    for (const [k, j] of fb.joins) {
      const o = fa.joins.get(k);
      if (!o) { if (fa.tables.has(low(j.table)) || !fb.tables.has(low(j.table)) || true) push('joinAdded', 'rows', `${j.kind} JOIN ${j.table}${j.alias ? ' ' + j.alias : ''}`, { cond: j.cond, line: j.line, scope: j.scope }); continue; }
      if (o.kind !== j.kind) push('joinKind', 'rows', `${j.table}${j.alias ? ' ' + j.alias : ''}`, { from: o.kind, to: j.kind, line: j.line, scope: j.scope });
      if (norm(o.cond) !== norm(j.cond)) push('joinCond', 'rows', `${j.table}${j.alias ? ' ' + j.alias : ''}`, { from: o.cond, to: j.cond, line: j.line, scope: j.scope });
    }
    for (const [k, j] of fa.joins) if (!fb.joins.has(k)) push('joinRemoved', 'rows', `${j.kind} JOIN ${j.table}${j.alias ? ' ' + j.alias : ''}`, { cond: j.cond, scope: j.scope });
    for (const [k, f] of fb.filters) if (!fa.filters.has(k)) push('filterAdded', 'rows', f.text, { role: f.role, line: f.line, scope: f.scope });
    for (const [k, f] of fa.filters) if (!fb.filters.has(k)) push('filterRemoved', 'rows', f.text, { role: f.role, scope: f.scope });
    for (const [s, g] of fb.groups) if (fa.groups.has(s) && norm(fa.groups.get(s)) !== norm(g)) push('groupBy', 'rows', s, { from: fa.groups.get(s), to: g });
    for (const [s, g] of fb.groups) if (!fa.groups.has(s)) push('groupBy', 'rows', s, { from: '', to: g });
    for (const [s, g] of fa.groups) if (!fb.groups.has(s)) push('groupBy', 'rows', s, { from: g, to: '' });
    for (const [s, d] of fb.distinct) if (fa.distinct.has(s) && fa.distinct.get(s) !== d) push('distinct', 'rows', s, { to: d });
    for (const [k, o] of fb.outs) {
      const p = fa.outs.get(k);
      if (!p) { push('colAdded', 'values', o.name, { expr: o.expr }); continue; }
      if (norm(p.expr) !== norm(o.expr)) push('colExpr', 'values', o.name, { from: p.expr, to: o.expr });
      else if (p.sources.join() !== o.sources.join()) push('colSource', 'values', o.name, { from: p.sources.join(', '), to: o.sources.join(', ') });
    }
    for (const [k, p] of fa.outs) if (!fb.outs.has(k)) push('colRemoved', 'values', p.name);
    const ka = new Set(fa.findings.map(fkey)), kb = new Set(fb.findings.map(fkey));
    for (const f of fb.findings) if (!ka.has(fkey(f))) { push('findingNew', 'other', f.rule, { finding: f }); out.totals.newFindings++; }
    for (const f of fa.findings) if (!kb.has(fkey(f))) { push('findingResolved', 'other', f.rule, { finding: f }); out.totals.resolved++; }
    out.statements.push({ a: ia, b: ib, label: `${fb.kind}${fb.target ? ' ' + fb.target : ''}`, line: B.statements[ib].line, changes: ch });
  }
  for (const s of out.statements) for (const c of s.changes) out.totals[c.impact]++;
  out.old = A; out.new = B;
  out.same = out.statements.every(s => !s.changes.length);
  return out;
}
