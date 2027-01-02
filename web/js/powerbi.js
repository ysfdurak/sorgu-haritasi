// Power BI anlam katmanı: model (tablolar, sütunlar, ölçüler, ilişkiler), DAX başvuruları ve rapor görselleri.
// Kaynaklar: TMDL (PBIP), model.bim / .pbit DataModelSchema (JSON), rapor düzeni (.pbit/.pbix Report/Layout,
// PBIP report.json) ve PBIR (definition/pages/*/page.json, visuals/*/visual.json).
// Sonuç: SQL sütunu → Power BI sütunu → ölçü → görsel zinciri, kullanılmayan ölçü/sütunlar ve model kuralları.

import { TR_FOLD, trFold } from './fold.js';
const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
const unq = s => { s = String(s || '').trim(); return /^'.*'$/s.test(s) ? s.slice(1, -1).replace(/''/g, "'") : s; };
const AUTO_TABLE = /^(LocalDateTable_|DateTableTemplate_)/;

// ---------- Model okuma ----------

// TMDL: girinti sekme (ya da 4 boşluk) düzeyleriyle
function lvl(line) { let n = 0, i = 0; while (i < line.length) { if (line[i] === '\t') { n++; i++; } else if (line.startsWith('    ', i)) { n++; i += 4; } else break; } return n; }
function splitName(rest) {
  // "'Toplam Satış' = SUM(...)" | "Tutar" | "Calc = [A]*2"
  const m = /^('(?:[^']|'')+'|[^=\s][^=]*?)\s*(?:=\s*([\s\S]*))?$/.exec(rest.trim());
  return m ? { name: unq(m[1].trim()), expr: m[2] != null ? m[2] : null } : { name: rest.trim(), expr: null };
}
function splitColRef(s) {
  const m = /^('(?:[^']|'')+'|[^.]+)\.('(?:[^']|'')+'|.+)$/.exec(String(s).trim());
  return m ? { table: unq(m[1]), column: unq(m[2]) } : null;
}

export function parseTmdl(text, file) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const tables = [], relationships = [];
  let table = null, rel = null, obj = null, objLvl = 0, exprBuf = null, fence = false;
  const flushExpr = () => { if (obj && exprBuf) { obj.expr = (obj.expr ? obj.expr + '\n' : '') + exprBuf.join('\n'); } exprBuf = null; };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]; const L = lvl(raw); const t = raw.trim();
    if (fence) { if (/^```/.test(t)) { fence = false; flushExpr(); continue; } exprBuf.push(raw.replace(/^\s+/, '')); continue; }
    if (!t || t.startsWith('///') || t.startsWith('//')) { if (exprBuf && t) exprBuf.push(t); continue; }
    if (L === 0) {
      flushExpr(); obj = null; rel = null; table = null;
      let m;
      if ((m = /^table\s+(.+)$/.exec(t))) { table = { name: unq(m[1]), columns: [], measures: [], file, line: i + 1 }; tables.push(table); }
      else if ((m = /^relationship\s+(.+)$/.exec(t))) { rel = { name: unq(m[1]), file, line: i + 1 }; relationships.push(rel); }
      continue;
    }
    if (rel && L === 1) {
      const m = /^(\w+)\s*:\s*(.+)$/.exec(t);
      if (m) { const k = m[1], v = m[2].trim(); if (k === 'fromColumn' || k === 'toColumn') rel[k === 'fromColumn' ? 'from' : 'to'] = splitColRef(v); else rel[k] = unq(v); }
      else if (t === 'isActive: false') rel.isActive = 'false';
      continue;
    }
    if (!table) continue;
    if (/^calculationGroup\b/.test(t)) table.calcGroup = true;
    if (L === 1) {
      flushExpr(); obj = null;
      let m;
      if ((m = /^(measure|column|calculatedColumn)\s+(.+)$/.exec(t))) {
        const { name, expr } = splitName(m[2]);
        obj = { name, line: i + 1, file };
        if (m[1] === 'measure') table.measures.push(obj); else { table.columns.push(obj); if (expr != null) obj.calculated = true; }
        objLvl = L;
        if (expr != null) {
          const e = expr.trim();
          if (/^```/.test(e)) { fence = true; exprBuf = []; }
          else if (e) obj.expr = e; else exprBuf = [];
        }
      }
      continue;
    }
    if (obj && L === objLvl + 1) {
      const m = /^(\w+)\s*:\s*(.*)$/.exec(t);
      if (m && !exprBuf) { const k = m[1], v = unq(m[2]); if (k === 'sourceColumn') obj.sourceColumn = v; else if (k === 'sortByColumn') obj.sortBy = v; else if (k === 'isHidden') obj.hidden = v !== 'false'; else if (k === 'formatString') obj.format = v; continue; }
      if (t === 'isHidden' && !exprBuf) { obj.hidden = true; continue; }
      if (exprBuf && m && /^(formatString|displayFolder|lineageTag|dataType|annotation|isHidden|description|summarizeBy|sourceColumn|changedProperty|dataCategory)$/.test(m[1])) { flushExpr(); const v = unq(m[2]); if (m[1] === 'isHidden') obj.hidden = true; if (m[1] === 'sourceColumn') obj.sourceColumn = v; if (m[1] === 'formatString') obj.format = v; continue; }
      if (exprBuf) { exprBuf.push(t); continue; }
    }
    if (obj && exprBuf && L > objLvl) { exprBuf.push(t); continue; }
  }
  flushExpr();
  return { tables, relationships };
}

export function parseBimModel(text, file) {
  let j; try { j = typeof text === 'string' ? JSON.parse(text.replace(/^﻿/, '')) : text; } catch { return null; }
  const model = j.model || j; if (!model || !Array.isArray(model.tables)) return null;
  const str = v => Array.isArray(v) ? v.join('\n') : v == null ? null : String(v);
  const tables = model.tables.map(t => ({
    name: t.name, file, hidden: !!t.isHidden, ...(t.calculationGroup ? { calcGroup: true } : {}),
    columns: (t.columns || []).filter(c => c.type !== 'rowNumber').map(c => ({ name: c.name, sourceColumn: c.sourceColumn, calculated: c.type === 'calculated' || c.type === 'calculatedTableColumn' && !!c.expression, expr: c.type === 'calculated' ? str(c.expression) : null, hidden: !!c.isHidden, sortBy: c.sortByColumn, file })),
    measures: (t.measures || []).map(m => ({ name: m.name, expr: str(m.expression), hidden: !!m.isHidden, format: m.formatString, file }))
  }));
  const relationships = (model.relationships || []).map(r => ({ name: r.name, from: { table: r.fromTable, column: r.fromColumn }, to: { table: r.toTable, column: r.toColumn }, crossFilteringBehavior: r.crossFilteringBehavior, fromCardinality: r.fromCardinality, toCardinality: r.toCardinality, isActive: r.isActive === false ? 'false' : undefined, file }));
  return { tables, relationships };
}

// ---------- DAX ----------

// Metin ve yorumları aynı uzunlukta boşlukla değiştirir (başvuru bulurken yanlış eşleşme olmasın)
export function daxStrip(e) {
  return String(e || '').replace(/"(?:[^"]|"")*"/g, m => '"' + ' '.repeat(Math.max(0, m.length - 2)) + '"').replace(/\/\*[\s\S]*?\*\//g, m => ' '.repeat(m.length)).replace(/(\/\/|--)[^\n]*/g, m => ' '.repeat(m.length));
}
// Başvurular: 'Tablo'[Sütun], Tablo[Sütun], [Ad]
export function daxRefs(expr) {
  const s = daxStrip(expr); const out = [];
  const re = /('(?:[^']|'')+'|[A-Za-z_À-ɏ][\wÀ-ɏ.]*)?\s*\[([^\]]+)\]/g; let m;
  while ((m = re.exec(s))) {
    const pre = m[1];
    // FUNC[...] olmaz; tablo adı doğrudan [ ile bitişik olmalı ya da tırnaklı olmalı
    if (pre && !/^'/.test(pre) && /\s$/.test(s.slice(m.index, m.index + m[0].indexOf('[')))) { out.push({ table: null, name: m[2].trim() }); continue; }
    out.push({ table: pre ? unq(pre) : null, name: m[2].trim() });
  }
  return out;
}

// ---------- Rapor düzeni ----------

function fieldsOf(cfg) {
  const alias = new Map(), out = [];
  (function aliases(o) { if (!o || typeof o !== 'object') return; if (Array.isArray(o.From)) for (const f of o.From) if (f && f.Name && f.Entity) alias.set(f.Name, f.Entity); for (const v of Object.values(o)) aliases(v); })(cfg);
  const ent = sr => sr ? (sr.Entity || alias.get(sr.Source) || null) : null;
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    for (const k of ['Column', 'Measure']) {
      const x = o[k];
      if (x && typeof x === 'object' && x.Property && x.Expression && x.Expression.SourceRef) out.push({ kind: k === 'Measure' ? 'measure' : 'column', table: ent(x.Expression.SourceRef), name: x.Property });
    }
    if (o.PropertyVariationSource && o.PropertyVariationSource.Expression) { const p = o.PropertyVariationSource; out.push({ kind: 'column', table: ent(p.Expression.SourceRef), name: p.Property }); }
    for (const v of Object.values(o)) walk(v);
  })(cfg);
  const seen = new Set();
  return out.filter(f => f.table && f.name && !seen.has(f.kind + low(f.table) + '|' + low(f.name)) && seen.add(f.kind + low(f.table) + '|' + low(f.name)));
}
const jparse = s => { if (s && typeof s === 'object') return s; try { return JSON.parse(String(s).replace(/^﻿/, '')); } catch { return null; } };
const titleOf = cfg => { try { const t = cfg.singleVisual.vcObjects.title[0].properties.text.expr.Literal.Value; return String(t).replace(/^'|'$/g, ''); } catch { return null; } };

// Eski düzen (Report/Layout, report.json): sections[].visualContainers[].config (metin JSON)
export function parseLegacyLayout(text, file) {
  const j = jparse(text); if (!j || !Array.isArray(j.sections)) return null;
  const visuals = [], filters = [];
  const fl = (s, page) => { const f = jparse(s); if (f) for (const x of fieldsOf(f)) filters.push({ ...x, page }); };
  fl(j.filters, null);
  for (const s of j.sections) {
    const page = s.displayName || s.name; fl(s.filters, page);
    for (const vc of s.visualContainers || []) {
      const cfg = jparse(vc.config) || {}; const sv = cfg.singleVisual || {};
      const fields = fieldsOf(cfg); for (const x of fieldsOf(jparse(vc.filters) || {})) if (!fields.some(f => f.kind === x.kind && low(f.table) === low(x.table) && low(f.name) === low(x.name))) fields.push(x);
      visuals.push({ page, id: cfg.name || null, type: sv.visualType || (cfg.singleVisualGroup ? 'group' : 'visual'), title: titleOf(cfg), fields, file });
    }
  }
  return { visuals, filters };
}

// PBIR: her görsel ayrı visual.json, sayfa adı page.json'da
export function parsePbir(files) {
  const pages = new Map(); const visuals = [], filters = [], ext = [];
  for (const f of files) {
    // Rapor düzeyi ölçüler modelde değil reportExtensions.json'dadır; görselde kullanılınca "modelde yok" denmez
    if (/(^|[\\/])reportExtensions\.json$/i.test(f.name)) { const j = jparse(f.sql); for (const e of (j && j.entities) || []) for (const x of e.measures || []) if (e.name && x.name) ext.push({ table: e.name, name: x.name, expr: x.expression || '' }); }
    const m = /pages[\\/](?:[^\\/]+[\\/])*?([^\\/]+)[\\/]page\.json$/i.exec(f.name); // alt klasördeki sayfa da (Measure Sieve karşılaştırması, 2026-12-02)
    if (m) { const j = jparse(f.sql); if (j) { pages.set(m[1], j.displayName || m[1]); for (const x of fieldsOf(j.filterConfig || {})) filters.push({ ...x, page: j.displayName || m[1] }); } }
    if (/[\\/]report\.json$/i.test(f.name) && !isLegacyReport(f)) { const j = jparse(f.sql); if (j) for (const x of fieldsOf(j.filterConfig || {})) filters.push({ ...x, page: null }); }
  }
  for (const f of files) {
    const m = /pages[\\/](?:[^\\/]+[\\/])*?([^\\/]+)[\\/]visuals[\\/]([^\\/]+)[\\/]visual\.json$/i.exec(f.name); if (!m) continue;
    const j = jparse(f.sql); if (!j) continue;
    const v = j.visual || {}; let title = null;
    try { title = String(v.visualContainerObjects.title[0].properties.text.expr.Literal.Value).replace(/^'|'$/g, ''); } catch { title = null; }
    visuals.push({ page: pages.get(m[1]) || m[1], id: j.name || m[2], type: v.visualType || 'visual', title, fields: fieldsOf(j), file: f.name });
  }
  return { visuals, filters, ext };
}

// ---------- Birleştirme ve çözümleme ----------

// group: { name, models: [{tables, relationships}], layouts: [{visuals, filters}], sqlCols: Map(tableLower → Map(colLower → [kaynak "tablo.sütun"])) }
export function analyzeGroup(group) {
  const tables = new Map(); const relationships = [];
  for (const m of group.models) {
    for (const t of m.tables) { const k = low(t.name); if (!tables.has(k)) tables.set(k, { name: t.name, columns: [], measures: [], hidden: t.hidden, file: t.file }); const T = tables.get(k); T.columns.push(...t.columns); T.measures.push(...t.measures); }
    relationships.push(...m.relationships);
  }
  const visuals = group.layouts.flatMap(l => l.visuals), filters = group.layouts.flatMap(l => l.filters);
  // Sütun tanımı olmayan model (.pbix'ten yalnız Power Query sorguları okunduysa) alan denetimine yetmez
  const fullModel = group.models.some(m => !m.partial && m.tables.some(t => t.columns.length || t.measures.length));
  const measureByName = new Map(); for (const T of tables.values()) for (const m of T.measures) measureByName.set(low(m.name), { table: T.name, measure: m });
  const colOf = (t, c) => { const T = tables.get(low(t)); return T ? T.columns.find(x => low(x.name) === low(c)) : null; };
  const findings = [];
  const add = (rule, sev, where, params = {}) => findings.push({ rule, sev, where, line: where.line || 1, params: { ...params, where: where.measure ? `[${where.measure}]` : where.visual ? `${where.page} / ${where.visual}` : where.column ? `${where.table}[${where.column}]` : where.relationship ? `ilişki ${where.relationship}` : '' } });

  // DAX başvurularını çöz
  const resolveRefs = (expr, ownTable) => {
    const out = [];
    for (const r of daxRefs(expr)) {
      if (r.table) { const T = tables.get(low(r.table)); const c = T && T.columns.find(x => low(x.name) === low(r.name)); const ms = T && T.measures.find(x => low(x.name) === low(r.name)); out.push(c ? { kind: 'column', table: T.name, name: c.name } : ms ? { kind: 'measure', table: T.name, name: ms.name } : { kind: 'missing', table: r.table, name: r.name }); }
      else { const ms = measureByName.get(low(r.name)); const c = ownTable && colOf(ownTable, r.name); out.push(ms ? { kind: 'measure', table: ms.table, name: ms.measure.name } : c ? { kind: 'column', table: ownTable, name: c.name, unqualified: true } : { kind: 'local', name: r.name }); }
    }
    return out;
  };
  const tableNames = new Set([...tables.values()].map(T => low(T.name)));
  for (const T of tables.values()) {
    for (const m of T.measures) {
      // Ölçüde tablo adı yazılmamış sütun ([Sütun]) ölçünün kendi tablosunda aranır: Power BI böyle çözer
      // (ör. Store tablosundaki AVERAGE([SellingAreaSize])). Bulunursa hata değil, "tablo adını yaz" önerisi.
      m.refs = resolveRefs(m.expr, T.name);
      const s = daxStrip(m.expr || '');
      for (const r of m.refs) if (r.kind === 'missing') add('pbiBrokenRef', 'high', { table: T.name, measure: m.name, file: m.file, line: m.line }, { ref: `${r.table}[${r.name}]` });
      for (const r of m.refs) if (r.kind === 'local' && !/\bVAR\b/i.test(s) && !/\b(ADDCOLUMNS|SELECTCOLUMNS|SUMMARIZE|SUMMARIZECOLUMNS|GROUPBY|TOPN|ROW|DATATABLE|GENERATESERIES)\s*\(/i.test(s)) add('pbiBrokenRef', 'high', { table: T.name, measure: m.name, file: m.file, line: m.line }, { ref: `[${r.name}]` });
      const yerel = [...new Set(m.refs.filter(r => r.kind === 'column' && r.unqualified).map(r => r.name))];
      if (yerel.length) add('pbiUnqualifiedCol', 'info', { table: T.name, measure: m.name, file: m.file, line: m.line }, { t: T.name, c: yerel.join(', ') });
      if (/[^\/*]\/(?![\/*])(?!\s*\d+(\.\d+)?\b)/.test(' ' + s)) add('pbiDivide', 'mid', { table: T.name, measure: m.name, file: m.file, line: m.line }, {});
      if (/\b(IFERROR|ISERROR)\s*\(/i.test(s)) add('pbiIferror', 'info', { table: T.name, measure: m.name, file: m.file, line: m.line }, {});
      const ft = /\bFILTER\s*\(\s*('(?:[^']|'')+'|[A-Za-z_][\w]*)\s*,/i.exec(s); if (ft && tableNames.has(low(unq(ft[1])))) add('pbiFilterTable', 'info', { table: T.name, measure: m.name, file: m.file, line: m.line }, { t: unq(ft[1]) });
    }
    for (const c of T.columns) if (c.calculated && c.expr) {
      c.refs = resolveRefs(c.expr, T.name);
      for (const r of c.refs) if (r.kind === 'missing') add('pbiBrokenRef', 'high', { table: T.name, column: c.name, file: c.file, line: c.line }, { ref: `${r.table}[${r.name}]` });
    }
  }
  // Hesaplanmış tablonun sütunu: "Ad", ifade çiftindeki başvurular; yoksa ifadede geçen aynı adlı sütun ya da tablonun aynı adlı sütunu
  for (const T of tables.values()) {
    const dax = group.calcTables && group.calcTables.get(low(T.name)); if (!dax) continue; T.calcExpr = dax; const s = daxStrip(dax), all = resolveRefs(dax, null).filter(r => r.kind === 'column' || r.kind === 'measure');
    const named = [...tables.values()].filter(x => x !== T && new RegExp(`(^|[^\\p{L}\\p{N}_'\\]])'?${x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?(?![\\p{L}\\p{N}_'[])`, 'iu').test(s));
    for (const c of T.columns) {
      if (c.calculated || c.refs) continue; const n = /\[([^\]]+)\]$/.exec(c.sourceColumn || ''), nm = low(n ? n[1] : c.sourceColumn || c.name); c.fromCalc = true;
      const q = [...dax.matchAll(/"((?:[^"]|"")*)"\s*,/g)].find(x => low(x[1]) === nm); let part = null;
      if (q) { let d = 0, i = q.index + q[0].length; const b = i; for (; i < s.length; i++) { if (s[i] === '(' || s[i] === '{') d++; else if (s[i] === ')' || s[i] === '}') { if (!d) break; d--; } else if (s[i] === ',' && !d) break; } part = resolveRefs(dax.slice(b, i), null).filter(r => r.kind === 'column' || r.kind === 'measure'); }
      const same = all.filter(r => low(r.name) === nm); c.refs = part ? part : same.length ? same : named.map(x => x.columns.find(y => low(y.name) === nm) && { kind: 'column', table: x.name, name: x.columns.find(y => low(y.name) === nm).name }).filter(Boolean);
    }
  }
  for (const r of relationships) {
    if (r.crossFilteringBehavior === 'bothDirections') add('pbiBidirectional', 'info', { relationship: r.name, file: r.file, line: r.line }, { from: r.from && `${r.from.table}[${r.from.column}]`, to: r.to && `${r.to.table}[${r.to.column}]` });
    if (r.fromCardinality === 'many' && r.toCardinality === 'many') add('pbiManyToMany', 'mid', { relationship: r.name, file: r.file, line: r.line }, { from: r.from && `${r.from.table}[${r.from.column}]`, to: r.to && `${r.to.table}[${r.to.column}]` });
    for (const side of [r.from, r.to]) if (side && side.table && !colOf(side.table, side.column) && tables.size) add('pbiBrokenRef', 'high', { relationship: r.name, file: r.file, line: r.line }, { ref: `${side.table}[${side.column}]` });
  }
  // Görsellerdeki alanlar modelde var mı?
  const extKeys = new Set(group.layouts.flatMap(l => l.ext || []).map(x => low(x.name)));
  const fieldOk = f => f.kind === 'measure' ? extKeys.has(low(f.name)) || !!(tables.get(low(f.table)) && tables.get(low(f.table)).measures.some(x => low(x.name) === low(f.name))) || measureByName.has(low(f.name)) : !!colOf(f.table, f.name);
  if (fullModel) for (const v of visuals) for (const f of v.fields) if (!fieldOk(f)) add('pbiBrokenVisual', 'high', { page: v.page, visual: v.title || v.type, file: v.file }, { ref: `${f.table}[${f.name}]` });

  // Kullanım: görseller + filtreler + ölçü zinciri + ilişki + sıralama sütunu
  const used = new Set(); const key = (k, t, n) => `${k}|${low(t)}|${low(n)}`;
  const useMeasure = (t, n, depth = 0) => { const ms = tables.get(low(t)) && tables.get(low(t)).measures.find(x => low(x.name) === low(n)) || (measureByName.get(low(n)) || {}).measure; const tn = measureByName.get(low(n)) ? measureByName.get(low(n)).table : t; const k = key('measure', tn, n); if (used.has(k) || depth > 50) return; used.add(k); if (ms) for (const r of ms.refs || []) { if (r.kind === 'measure') useMeasure(r.table, r.name, depth + 1); else if (r.kind === 'column') useColumn(r.table, r.name, depth + 1); } };
  const useColumn = (t, n, depth = 0) => { const k = key('column', t, n); if (used.has(k) || depth > 50) return; used.add(k); const c = colOf(t, n); if (c) { if (c.sortBy) useColumn(t, c.sortBy, depth + 1); for (const r of c.refs || []) { if (r.kind === 'measure') useMeasure(r.table, r.name, depth + 1); else if (r.kind === 'column') useColumn(r.table, r.name, depth + 1); } } };
  for (const f of [...visuals.flatMap(v => v.fields), ...filters]) (f.kind === 'measure' ? useMeasure : useColumn)(f.table, f.name);
  for (const x of group.layouts.flatMap(l => l.ext || [])) for (const r of daxRefs(x.expr)) { if (r.table) useColumn(r.table, r.name); useMeasure(r.table || x.table, r.name); }
  for (const r of relationships) for (const s of [r.from, r.to]) if (s) useColumn(s.table, s.column);
  const hasReport = visuals.length > 0 && fullModel;
  const unusedMeasures = [], unusedColumns = [];
  if (hasReport) for (const T of tables.values()) {
    if (AUTO_TABLE.test(T.name)) continue;
    for (const m of T.measures) if (!used.has(key('measure', T.name, m.name))) unusedMeasures.push({ table: T.name, name: m.name, file: m.file, line: m.line });
    for (const c of T.columns) if (!used.has(key('column', T.name, c.name))) unusedColumns.push({ table: T.name, name: c.name, hidden: !!c.hidden, calculated: !!c.calculated, file: c.file, line: c.line });
  }

  // SQL kaynağı: Power BI sütunu → veritabanı sütunları
  const sqlSources = (T, c) => { const m = group.sqlCols.get(low(T.name)); if (!m || c.calculated) return []; return m.get(low(c.sourceColumn || c.name)) || []; };
  const mInfo = (T, c) => { const m = group.sqlCols.get(low(T.name)); if (!m || !m.info || c.calculated) return null; const v = m.info(low(c.sourceColumn || c.name)); return { steps: v.steps, unsure: v.unsure, calc: v.calc, other: v.other, found: v.found }; };
  const calcGroups = new Set(group.models.flatMap(m => m.tables.filter(t => t.calcGroup).map(t => low(t.name))));
  const columns = [];
  for (const T of tables.values()) for (const c of T.columns) columns.push({ table: T.name, name: c.name, calculated: !!c.calculated, hidden: !!c.hidden, ...(calcGroups.has(low(T.name)) ? { fromCalc: true } : {}), sql: sqlSources(T, c), m: mInfo(T, c), ...(c.fromCalc ? { fromCalc: true } : {}), expr: c.fromCalc ? String(T.calcExpr).slice(0, 600) : c.calculated && c.expr ? String(c.expr).slice(0, 600) : '', file: c.file, line: c.line, refs: (c.refs || []).filter(r => r.kind === 'column' || r.kind === 'measure') });
  const measures = [];
  for (const T of tables.values()) for (const m of T.measures) measures.push({ table: T.name, name: m.name, expr: m.expr ? String(m.expr).slice(0, 600) : '', refs: (m.refs || []).filter(r => r.kind === 'column' || r.kind === 'measure'), file: m.file, line: m.line });
  return {
    name: group.name, tables: [...tables.values()].filter(T => !AUTO_TABLE.test(T.name)).map(T => ({ name: T.name, columns: T.columns.length, measures: T.measures.length, hidden: !!T.hidden })),
    columns, measures, relationships: relationships.map(r => ({ from: r.from, to: r.to, both: r.crossFilteringBehavior === 'bothDirections', active: r.isActive !== 'false' })),
    visuals: visuals.map(v => ({ page: v.page, title: v.title, type: v.type, fields: v.fields, file: v.file })), hasReport, hasModel: fullModel,
    unusedMeasures, unusedColumns, findings
  };
}

// Bir Power BI grubunda, etkilenen SQL sütunlarından (Set "tablo.sütun") ölçü ve görsellere yürür
export function powerbiImpact(g, sqlKeys, pbiStart = null) {
  const cols = new Set(), meas = new Set(); const K = (t, n) => `${low(t)}|${low(n)}`;
  for (const c of g.columns) if ((pbiStart && pbiStart.kind === 'column' && K(c.table, c.name) === K(pbiStart.table, pbiStart.name)) || c.sql.some(s => sqlKeys.has(s))) cols.add(K(c.table, c.name));
  if (pbiStart && pbiStart.kind === 'measure') meas.add(K(pbiStart.table, pbiStart.name));
  let changed = true, guard = 0;
  while (changed && guard++ < 60) {
    changed = false;
    for (const c of g.columns) if (!cols.has(K(c.table, c.name)) && c.refs.some(r => (r.kind === 'column' ? cols : meas).has(K(r.table, r.name)))) { cols.add(K(c.table, c.name)); changed = true; }
    for (const m of g.measures) if (!meas.has(K(m.table, m.name)) && m.refs.some(r => (r.kind === 'column' ? cols : meas).has(K(r.table, r.name)))) { meas.add(K(m.table, m.name)); changed = true; }
  }
  const visuals = g.visuals.filter(v => v.fields.some(f => (f.kind === 'measure' ? meas : cols).has(K(f.table, f.name)) || (f.kind === 'measure' && [...meas].some(x => x.endsWith('|' + low(f.name))))));
  return {
    columns: g.columns.filter(c => cols.has(K(c.table, c.name))).map(c => `${c.table}[${c.name}]`),
    measures: g.measures.filter(m => meas.has(K(m.table, m.name))).map(m => `${m.table}[${m.name}]`),
    visuals: visuals.map(v => ({ page: v.page, title: v.title || v.type, type: v.type })),
    pages: [...new Set(visuals.map(v => v.page))]
  };
}

// Rapor klasörü → bağlı olduğu model klasörü: X.Report/definition.pbir içindeki datasetReference.byPath (Measure Sieve ile aynı kural).
// Dönüş: Map(rapor kökü → model grubu | null). null: uzaktaki bir modele bağlı ya da yol yazılmamış. Bozuk dosya: undefined değeriyle durur.
export function reportBindings(files) {
  const M = new Map();
  for (const f of files) {
    const n = String(f.name).replace(/\\/g, '/'), m = /^(.*\.Report)\/definition\.pbir$/i.exec(n); if (!m) continue;
    const j = jparse(f.sql); if (!j || typeof j !== 'object') { M.set(m[1].toLowerCase(), undefined); continue; }
    const p = j.datasetReference && j.datasetReference.byPath && j.datasetReference.byPath.path;
    if (!p) { M.set(m[1].toLowerCase(), null); continue; }
    const y = []; for (const k of (m[1] + '/' + String(p).replace(/\\/g, '/')).split('/')) { if (k === '..') y.pop(); else if (k && k !== '.') y.push(k); }
    M.set(m[1].toLowerCase(), groupOf(y.join('/') + '/'));
  }
  return M;
}

// Dosya → grup adı: X.SemanticModel / X.Report → X; .pbit/.pbix/.bim → dosya adı; başka TMDL → klasör
export function groupOf(name) {
  const n = String(name).replace(/\\/g, '/');
  let m = /^(.*?)([^/]+)\.(SemanticModel|Dataset|Report)\//i.exec(n); if (m) return m[1] + m[2];
  if (/\.(pbit|pbix|bim)$/i.test(n)) return n.replace(/\.(pbit|pbix|bim)$/i, '');
  m = /^(.*?)\/?definition\//i.exec(n); if (m) return m[1] || 'Power BI';
  return n.includes('/') ? n.slice(0, n.lastIndexOf('/')) : 'Power BI';
}
// Eski düzen yalnız report.json'dur ve "sections" kök düzeydedir. PBIR yer imi (*.bookmark.json) de "explorationState.sections"
// taşır; dosyada sözcük aranınca yer imli her yeni biçim rapor "okunamadı" sayılıyordu (23 Aralık 2026).
export const isLegacyReport = f => { if (!/(^|[\\/])report\.json$/i.test(f.name) || !/"sections"/.test(f.sql)) return false; const j = jparse(f.sql); return !!j && Array.isArray(j.sections); };
export const isReportJson = name => /\.json$/i.test(name) && (/\.Report[\\/]/i.test(name) || /[\\/](visual|page|report)\.json$/i.test(name));
