// Sorgu Haritası çekirdeği: web arayüzü, Web Worker ve MCP sunucusu bu tek girişi kullanır.
import { analyze, traceUp, traceDown, outputsOf } from './analyze.js';
import { runRules } from './rules.js';
export { traceUp, traceDown, outputsOf };

export const MAPPABLE = new Set(['select', 'select_into', 'insert', 'view', 'ctas', 'update', 'delete', 'merge']);

export function run(sql, opts = {}) {
  const t0 = Date.now();
  const res = analyze(sql, opts);
  res.findings = runRules(res);
  res.stats = res.statements.map(st => stmtStats(res, st.index));
  res.ms = Date.now() - t0;
  return res;
}

export function stmtStats(res, i) {
  const st = res.statements[i];
  const ids = st.nodes;
  const nodes = ids.map(id => res.nodes.get(id));
  const tables = nodes.filter(n => n.kind === 'table');
  const out = st.result ? res.nodes.get(st.result) : null;
  const f = res.findings.filter(x => x.stmt === i);
  return {
    index: i, kind: st.kind, line: st.line, mappable: MAPPABLE.has(st.kind) && !!st.result, dynamic: !!st.dynamic, cursor: !!st.cursor,
    tables: tables.length, ctes: nodes.filter(n => n.kind === 'cte').length, subs: nodes.filter(n => n.kind === 'derived').length,
    cols: out ? out.order.length : 0, target: st.target || (out && out.kind !== 'result' ? out.name : null),
    high: f.filter(x => x.sev === 'high').length, mid: f.filter(x => x.sev === 'mid').length, info: f.filter(x => x.sev === 'info').length,
    nodes: ids.length, ...(st.actions ? { actions: st.actions } : {})
  };
}

// Haritada ilk gösterilecek ifade: en çok düğümü olan haritalanabilir ifade
export function mainStatement(res) {
  let best = -1, score = -1;
  for (const s of res.stats) if (s.mappable && s.nodes > score) { best = s.index; score = s.nodes; }
  return best;
}

// Sonucu JSON'a çevrilebilir sade bir yapıya döker (Worker ve MCP için)
export function serialize(res) {
  const nodes = [...res.nodes.values()].map(n => ({ id: n.id, stmt: n.stmt, kind: n.kind, name: n.name, line: n.line, s: n.s, end: n.end, op: n.op, subRole: n.subRole, where: n.where, recursive: n.recursive, fromStmt: n.fromStmt, temp: n.temp, schemaKnown: !!n.schema, unknownStar: n.unknownStars.length > 0, cols: n.order }));
  const cols = [...res.cols.values()].map(c => ({ key: c.key, node: c.node, name: c.name, kind: c.kind, expr: c.expr || '', deps: c.deps.map(d => ({ key: d.key, inferred: !!d.inferred, ambiguous: !!d.ambiguous, outer: !!d.outer })), inferred: !!c.inferred, missing: !!c.missing, union: c.union || null, line: c.line || null }));
  const statements = res.statements.map(s => ({ index: s.index, kind: s.kind, line: s.line, s: s.s, end: s.end, keyword: s.keyword, target: s.target, result: s.result, nodes: s.nodes }));
  return {
    dialect: res.dialect, detected: res.detected, ms: res.ms, statements, stats: res.stats, nodes, cols,
    edges: res.edges, condUses: res.condUses, findings: res.findings,
    issues: res.issues.slice(0, 300), schema: res.schema, lines: res.sql.split('\n').length
  };
}

// Serileştirilmiş sonuçtan yeniden Map'li yapı (köken sorguları için)
export function hydrate(o) {
  const nodes = new Map(o.nodes.map(n => [n.id, { ...n, order: n.cols }]));
  const cols = new Map(o.cols.map(c => [c.key, c]));
  return { ...o, nodes, cols };
}
