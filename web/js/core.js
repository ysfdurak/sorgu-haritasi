// Sorgu Haritası çekirdeği: web arayüzü, Web Worker ve MCP sunucusu bu tek girişi kullanır.
import { TR_FOLD, trFold } from './fold.js';
import { dbtJinja, JINJA_RE } from './jinja.js';
import { descriptions } from './describe.js';
import { parseConfig, applyConfig } from './config.js';
import { analyze, traceUp, traceDown, outputsOf } from './analyze.js';
import { runRules } from './rules.js';
import { stmtScore } from './score.js';
import { ekKurallar, ekAcik } from './ek-kural.js';
export { traceUp, traceDown, outputsOf };

export const MAPPABLE = new Set(['select', 'select_into', 'insert', 'view', 'ctas', 'update', 'delete', 'merge']);

let sonAciklama = { schema: '', map: new Map() }; // proje taramasında şemanın açıklamaları dosya başına yeniden okunmaz
export function run(sql, opts = {}) {
  const t0 = Date.now();
  // dbt / Jinja şablonu: aynı uzunlukta SQL'e çevrilir (satırlar korunur); düzeltme önerisi kaynakla örtüşmeyeceği için kapatılır
  let jinja = null; const raw = sql;
  if (opts.jinja !== false && JINJA_RE.test(sql)) { jinja = dbtJinja(sql, opts.model); sql = jinja.sql; }
  const res = analyze(sql, opts);
  res.raw = opts.ham || raw;
  if (jinja) res.jinja = { refs: jinja.refs, sources: jinja.sources };
  else if (opts.dbt) res.jinja = { refs: [], sources: [] }; // proje modunda önceden çözülmüş dbt modeli
  // 0.5.0: sütun/tablo açıklamaları (MS_Description, COMMENT) — iş sözlüğü
  if (sonAciklama.schema !== (opts.schema || '')) sonAciklama = { schema: opts.schema || '', map: descriptions(opts.schema || '') };
  res.descriptions = Object.fromEntries([...sonAciklama.map, ...descriptions(sql)]);
  const ayar = opts.config ? (opts.config.rules instanceof Map ? opts.config : parseConfig(opts.config)) : null;
  const all = runRules(res);
  // 0.14.0: ekip kuralları (hız, tasarım, ad, biçim) yalnız ayarda açıldıysa; listenin sonunda durur, puana girmez
  for (const f of ekKurallar(res, ekAcik(ayar))) { f.id = 'e' + all.length; all.push(f); }
  if (jinja || opts.noFix) for (const f of all) delete f.params.fix;
  const sup = suppressions(sql);
  res.findings = all.filter(f => !isSuppressed(f, sup));
  // 0.6.0: ekip kural ayarı (.sorgu-haritasi.json ya da web'deki Kural ayarları): kapalı kural düşer, önem değişir
  if (ayar) { const ac = applyConfig(res.findings, ayar); res.findings = ac.kept; res.configOff = ac.dropped.length; }
  res.suppressed = all.filter(f => isSuppressed(f, sup)).map(f => ({ rule: f.rule, line: f.line, sev: f.sev }));
  const bulgular = new Map(); for (const f of res.findings) if (!f.ek) { const l = bulgular.get(f.stmt); if (l) l.push(f); else bulgular.set(f.stmt, [f]); }
  res.stats = res.statements.map(st => stmtStats(res, st.index, bulgular.get(st.index) || []));
  res.ms = Date.now() - t0;
  return res;
}

export function stmtStats(res, i, bulgu) {
  const st = res.statements[i];
  const ids = st.nodes;
  const nodes = ids.map(id => res.nodes.get(id));
  const tables = nodes.filter(n => n.kind === 'table');
  const out = st.result ? res.nodes.get(st.result) : null;
  const f = bulgu || res.findings.filter(x => x.stmt === i && !x.ek);
  return {
    index: i, kind: st.kind, ...(st.islem ? { islem: st.islem } : {}), line: st.line, mappable: MAPPABLE.has(st.kind) && !!st.result, dynamic: !!st.dynamic, ...(st.assembled ? { assembled: st.assembled } : {}), cursor: !!st.cursor,
    tables: tables.length, ctes: nodes.filter(n => n.kind === 'cte').length, subs: nodes.filter(n => n.kind === 'derived').length,
    cols: out ? out.order.length : 0, target: st.target || (out && out.kind !== 'result' ? out.name : null),
    high: f.filter(x => x.sev === 'high').length, mid: f.filter(x => x.sev === 'mid').length, info: f.filter(x => x.sev === 'info').length,
    nodes: ids.length, ...(st.actions ? { actions: st.actions } : {})
  , ...(res.uncheckedFan && res.uncheckedFan.has(i) ? { fanUnknown: true } : {}), score: stmtScore({ high: f.filter(x => x.sev === 'high').length, mid: f.filter(x => x.sev === 'mid').length, info: f.filter(x => x.sev === 'info').length })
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
  const statements = res.statements.map(s => ({ index: s.index, kind: s.kind, line: s.line, s: s.s, end: s.end, keyword: s.keyword, target: s.target, result: s.result, nodes: s.nodes, ...(s.objects ? { objects: s.objects } : {}), ...(s.assembled ? { assembled: s.assembled } : {}) }));
  return {
    dialect: res.dialect, detected: res.detected, ms: res.ms, statements, stats: res.stats, nodes, cols,
    edges: res.edges, condUses: res.condUses, findings: res.findings, suppressed: res.suppressed || [],
    issues: res.issues.slice(0, 300), assumed: res.assumed || [], schema: res.schema, descriptions: res.descriptions || {}, lines: res.sql.split('\n').length
  };
}

// Serileştirilmiş sonuçtan yeniden Map'li yapı (köken sorguları için)
export function hydrate(o) {
  const nodes = new Map(o.nodes.map(n => [n.id, { ...n, order: n.cols }]));
  const cols = new Map(o.cols.map(c => [c.key, c]));
  return { ...o, nodes, cols };
}

// 0.8.0: yalnız sonucu değiştirmediği bilinen öneriler (fix.safe) uygulanır. Öneri, kuralın verdiği konumda birebir
// duruyorsa yazılır; sondan başa gidilir ki önceki konumlar kaymasın. Çakışan ya da yeri tutmayan öneri atlanır.
export const safeFix = f => !!(f.params && f.params.fix && f.params.fix.safe);
// opts (dialect, schema): verilirse öneriler birlikte uygulanmış hâliyle sınanır. Tek tek doğru iki öneri birlikte sorguyu
// bozabilir (SELECT'teki ifade değişir, ORDER BY eski hâliyle kalır); o zaman sınavı geçenler tek tek biriktirilir.
export function applyFixes(sql, findings, opts = null) {
  const cands = [], miss = [];
  for (const f of findings) {
    if (!safeFix(f)) continue;
    const fx = f.params.fix;
    if (fx.cok) { for (const c of fx.cok) (sql.slice(c.at, c.at + c.from.length) === c.from ? cands : miss).push({ at: c.at, end: c.at + c.from.length, to: c.to, rule: f.rule, line: f.line }); continue; }
    for (const at of fx.at || []) (sql.slice(at, at + fx.from.length) === fx.from ? cands : miss).push({ at, end: at + fx.from.length, to: fx.to, rule: f.rule, line: f.line });
  }
  cands.sort((a, b) => b.at - a.at || a.end - b.end);
  const write = (list) => {
    let out = sql, lastStart = Infinity; const done = [];
    for (const c of list) { if (c.end > lastStart) continue; out = out.slice(0, c.at) + c.to + out.slice(c.end); lastStart = c.at; done.push(c); } // çakışan atlanır
    return { out, done };
  };
  let r = write(cands);
  if (opts && r.done.length) {
    const before = shape(sql, opts), ok = x => same(before, shape(x, opts));
    if (!ok(r.out)) {
      let keep = [];
      if (r.done.length <= 60) for (const c of r.done) { const t = write([...keep, c].sort((a, b) => b.at - a.at)); if (ok(t.out)) keep = t.done; }
      r = write(keep);
    }
  }
  const manual = findings.filter(f => f.params && f.params.fix && !f.params.fix.safe).length;
  return { sql: r.out, applied: r.done.length, skipped: miss.length + cands.length - r.done.length, manual };
}
/** Sonucu değiştirebilen tek öneri, kullanıcı açıkça isterse yazılır: yeri tutmalı ve sorgu okunur kalmalıdır. Uygulanamazsa null. */
export function applyRisky(sql, f, opts = {}) {
  const fx = f && f.params && f.params.fix, at = fx && (fx.at || [])[0]; if (at == null || fx.dinamik /* tırnak içindeki SQL'de yeni metin dış tırnağı kapatabilir */ || sql.slice(at, at + fx.from.length) !== fx.from) return null;
  const y = sql.slice(0, at) + fx.to + sql.slice(at + fx.from.length);
  return run(y, opts).issues.length <= run(sql, opts).issues.length ? y : null;
}
/** Önerinin ekranda yazılan hâli; silinen parçada boş kutu yerine ne olacağı söylenir */
export const fixText = (fx, lang) => (fx.del ? `-- ${lang === 'tr' ? 'bu parça silinir' : 'this part is removed'}` : fx.to);
// Önerinin bozmaması gerekenler: ifade sayısı, çıktı adları, okunamayan parça; yeni bulgu çıkmamalı
function shape(sql, opts) {
  const r = run(sql, opts), rules = new Map();
  for (const f of r.findings) { const k = f.stmt + '|' + f.rule; rules.set(k, (rules.get(k) || 0) + 1); }
  return { rules, issues: r.issues.length, outs: r.stats.map(s => s.kind + outputsOf(r, s.index).map(o => o.name).join()).join('|') };
}
// SELECT * açılınca geriye daha hafif olan "sütun listesi yok" kalabilir: yeni bulgu sayılmaz
const same = (a, b) => a.outs === b.outs && b.issues <= a.issues && [...b.rules].every(([k, n]) => { const y = k.replace('|insertNoColumns', '|selectStarInsert'); return n <= (a.rules.get(k) || 0) + (y !== k ? (a.rules.get(y) || 0) - (b.rules.get(y) || 0) : 0); });

// 0.5.0: satır içi yoksayma. Ekip bilinçli bir kalıbı (ör. raporlama kopyasında NOLOCK) her taramada görmek istemez.
//   -- sorgu-haritasi: yoksay nolock, countColumn      → o satırdaki ve bir alt satırdaki bulgular
//   -- query-map: ignore nolock                         → aynısının İngilizcesi
//   -- sorgu-haritasi: dosyada yoksay selectStar        → bütün betik
//   İngilizce: ignore / ignore-file. "*" bütün kurallar demektir.
const SUP_RE = /--\s*(?:sorgu-haritasi|query-map)\s*:\s*(dosyada\s+yoksay|yoksay|ignore-file|ignore)\s+([\w*,\s]+)/i;
export function suppressions(sql) {
  const lines = sql.split('\n'); const byLine = new Map(); const file = new Set();
  lines.forEach((l, i) => {
    // 0.6.0: SQLFluff uyumu: "-- noqa" (satırdaki her bulgu) ya da "-- noqa: kural1,kural2" yalnız aynı satır için
    const nq = /--\s*noqa\b(?!\s*:\s*(?:disable|enable)=)(?:\s*:\s*([\w*,\s]+))?/i.exec(l);
    if (nq) { const rules = nq[1] ? nq[1].split(/[,\s]+/).filter(Boolean).map(r => r.toLowerCase().replace(TR_FOLD, trFold)) : ['*']; if (!byLine.has(i + 1)) byLine.set(i + 1, new Set()); rules.forEach(r => byLine.get(i + 1).add(r)); }
    if (!/sorgu-haritasi|query-map/i.test(l)) return;
    const m = SUP_RE.exec(l); if (!m) return;
    const rules = m[2].split(/[,\s]+/).filter(Boolean).map(r => r.toLowerCase().replace(TR_FOLD, trFold));
    if (/dosyada|file/i.test(m[1])) { rules.forEach(r => file.add(r)); return; }
    for (const ln of [i + 1, i + 2]) { if (!byLine.has(ln)) byLine.set(ln, new Set()); rules.forEach(r => byLine.get(ln).add(r)); }
  });
  return { byLine, file };
}
function isSuppressed(f, sup) {
  const r = f.rule.toLowerCase().replace(TR_FOLD, trFold);
  if (sup.file.has('*') || sup.file.has(r)) return true;
  const s = sup.byLine.get(f.line); return !!(s && (s.has('*') || s.has(r)));
}
