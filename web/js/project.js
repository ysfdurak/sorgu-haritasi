// Sorgu Haritası: proje taraması. Bir klasördeki (ya da seçilen) bütün .sql dosyaları birlikte okunur.
// 1) Her dosyadaki CREATE TABLE / DECLARE @t TABLE tanımları toplanır ve şema olarak bütün dosyalara verilir:
//    böylece bir yordamdaki sütunun türü, tablosu başka bir dosyada tanımlı olsa da bilinir.
// 2) Her dosya ayrı çözümlenir; hangi kalıcı tabloyu okuduğu, hangisine yazdığı, hangi nesneyi tanımladığı
//    ve hangi yordamı çağırdığı çıkarılır.
// 3) Tablo → yazan dosyalar / okuyan dosyalar dizini ve dosyalar arası "besleme" ilişkisi kurulur:
//    "bu tabloyu değiştirirsem ne etkilenir?" sorusunun cevabı.
// Web arayüzü, Web Worker ve MCP sunucusu bu modülü kullanır. Hiçbir şey çalıştırılmaz, ağa çıkılmaz.
import { run, outputsOf } from './core.js';
import { parse } from './parser.js';
import { tokenize, detectDialect } from './lexer.js';
import { extractEmbedded, EMBED_EXT } from './embedded.js';
import { dbtJinja, JINJA_RE, dbtModelName, isSelectBody } from './jinja.js';
import { descriptions } from './describe.js';
import { dbtDocs } from './dbtyml.js';
export { EMBED_EXT };

export const PROJECT_MAX_FILES = 2000;
export const PROJECT_MAX_CHARS = 30_000_000;

const low = s => String(s || '').toLowerCase();
// [Sales].[Orders] / "sales"."orders" / `p.d.t` → sales.orders
export const normName = s => low(String(s || '').replace(/[\[\]"`]/g, '')).replace(/\s*\.\s*/g, '.');
const isTemp = n => /^[#@]/.test(n) || /^tempdb\./.test(n) || /^__ssis_/.test(n);
const WRITE_OPS = new Set(['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'SELECT INTO', 'CREATE TABLE AS', 'OUTPUT INTO']);

import { stmtScore, fileScore, COUNTED_ISSUES } from './score.js';
export { stmtScore, fileScore };

// Dosyanın tanımladığı nesneler ve çağırdığı yordamlar (belirteçlerden; yorumlar ve metinler zaten ayıklanmış olur)
function objectsAndCalls(sql, dialect) {
  const toks = tokenize(sql, dialect).filter(t => t.t !== 'go');
  const defines = [], calls = [];
  const nameAt = (i) => {
    const parts = []; let j = i;
    while (toks[j] && (toks[j].t === 'word' || toks[j].t === 'qid')) { parts.push(toks[j].v); if (toks[j + 1] && toks[j + 1].t === 'op' && toks[j + 1].v === '.') j += 2; else { j++; break; } }
    return { name: parts.join('.'), next: j };
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t !== 'word') continue;
    if (t.u === 'CREATE' || (t.u === 'ALTER' && toks[i + 1] && /^(PROC|PROCEDURE|FUNCTION|VIEW|TRIGGER)$/i.test(toks[i + 1].v))) {
      let j = i + 1;
      while (toks[j] && toks[j].t === 'word' && /^(OR|ALTER|REPLACE|TEMP|TEMPORARY|MATERIALIZED|DEFINER|SECURE)$/i.test(toks[j].v)) j++;
      const kind = toks[j] && toks[j].t === 'word' ? toks[j].u : null;
      if (kind && /^(PROC|PROCEDURE|FUNCTION|VIEW|TRIGGER|PACKAGE)$/.test(kind)) {
        j++; if (toks[j] && toks[j].u === 'BODY') j++;
        const { name } = nameAt(j);
        if (name) defines.push({ kind: kind === 'PROC' ? 'PROCEDURE' : kind, name: normName(name), line: t.line });
      }
    }
    if ((t.u === 'EXEC' || t.u === 'EXECUTE' || t.u === 'CALL') && toks[i + 1]) {
      let j = i + 1;
      if (toks[j].t === 'param' && toks[j + 1] && toks[j + 1].t === 'op' && toks[j + 1].v === '=') j += 2; // EXEC @rc = yordam
      if (toks[j] && toks[j].t === 'word' && /^(IMMEDIATE|AS)$/i.test(toks[j].v)) continue;
      const { name } = nameAt(j);
      if (name && !/^sp_executesql$/i.test(name)) calls.push({ name: normName(name), line: t.line });
    }
  }
  return { defines, calls };
}

// 0.5.0: sütun düzeyi bilgiler. metrics: hesaplanan çıktı sütunları (metrik tutarlılığı için);
// colReads: tablo → okunan sütunlar; flows: yazılan tablo.sütun ← kaynak tablo.sütun (sütun düzeyinde etki için)
const normExpr = e => String(e || '').toLowerCase().replace(/[\[\]"`]/g, '').replace(/\b[a-z_][\w$#@]*\.(?=[a-z_\[])/g, '').replace(/\s+/g, '');
export const normMetric = n => String(n || '').toLowerCase().replace(/[\[\]"`]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
function columnFacts(res) {
  const metrics = [], flows = [], colReads = {};
  for (const n of res.nodes.values()) {
    if (n.kind !== 'table' || n.fromStmt != null) continue;
    const k = normName(n.name); if (isTemp(k)) continue;
    const set = colReads[k] = colReads[k] || [];
    for (const key of n.order) { const c = res.cols.get(key); if (c && c.name !== '*' && !set.includes(low(c.name))) set.push(low(c.name)); }
  }
  for (const st of res.stats) {
    if (!st.mappable) continue;
    const outs = outputsOf(res, st.index);
    const tgt = res.statements[st.index] && res.statements[st.index].result ? res.nodes.get(res.statements[st.index].result) : null;
    const writes = tgt && ((tgt.kind === 'target' && WRITE_OPS.has(tgt.op)) || tgt.kind === 'view') && !isTemp(normName(tgt.name)) ? normName(tgt.name) : null;
    for (const o of outs) {
      const srcs = o.sources.filter(x => !x.rows && x.table && x.column).map(x => `${normName(x.table)}.${low(x.column)}`);
      if (writes && o.name && !/^\(/.test(o.name)) flows.push({ to: `${writes}.${low(o.name)}`, from: [...new Set(srcs)], line: st.line });
      // Metrik = toplama içeren sütun (satır dönüşümü değil); agg1, col2, x gibi genel adlar dışarıda
      if (o.kind === 'agg' && o.expr && o.name && !/^\(/.test(o.name) && normMetric(o.name).length >= 3 && !/^(agg|col|c|x|expr|f|val|value|deger|sutun|column|count|cnt|sayi)\d*$/.test(normMetric(o.name))) {
        const tables = [...new Set(srcs.map(x => x.slice(0, x.lastIndexOf('.'))))].sort();
        metrics.push({ name: o.name, norm: normMetric(o.name), expr: String(o.expr).slice(0, 240), sig: normExpr(o.expr) + '|' + tables.join(','), tables: tables.join(','), line: o.line || st.line, kind: o.kind });
      }
    }
  }
  return { metrics, colReads, flows };
}

// Tek bir dosyanın sonucundan okunan / yazılan kalıcı tablolar
function readsWrites(res) {
  const reads = new Map(), writes = new Map();
  const put = (m, name, line, how) => { const k = normName(name); if (!k || isTemp(k)) return; if (!m.has(k)) m.set(k, { name: k, lines: new Set(), how: new Set() }); const e = m.get(k); if (line) e.lines.add(line); if (how) e.how.add(how); };
  for (const n of res.nodes.values()) {
    if (n.kind === 'table' && n.fromStmt == null) put(reads, n.name, n.line, null);
    if (n.kind === 'target' && WRITE_OPS.has(n.op)) put(writes, n.name, n.line, n.op);
    if (n.kind === 'view') put(writes, n.name, n.line, 'VIEW');
  }
  // UPDATE/DELETE/MERGE hedefi aynı zamanda okunur; tablo düğümü olarak da göründüğü için okuma listesinde kalır
  return { reads, writes };
}

// files: [{ name, sql }]. opts: { dialect, schema, onProgress(i, n) }
export function runProject(files, opts = {}) {
  const t0 = Date.now();
  // 0.5.0: Power BI / SSIS / SSRS dosyaları içindeki SQL ve tablo başvuruları ayrı "tüketici" parçalar olur
  // 0.5.1: dbt belge dosyaları (.yml / .md) SQL değildir: açıklama ve testler için ayrılır.
  // Açılamayan .pbix (sıkıştırılmış model) listede nedeniyle görünür.
  const ymlTexts = files.filter(f => /\.ya?ml$/i.test(f.name)).map(f => f.sql), mdTexts = files.filter(f => /\.md$/i.test(f.name)).map(f => f.sql);
  const dbtMeta = dbtDocs(ymlTexts, mdTexts);
  const notes = files.filter(f => f.note).map(f => ({ name: f.name, error: f.note, lines: 0, origin: { kind: 'powerbi', file: f.name, part: '' } }));
  files = files.filter(f => !f.note && !/\.(ya?ml|md)$/i.test(f.name));
  const expanded = [];
  for (const f of files) { if (EMBED_EXT.test(f.name)) { const parts = extractEmbedded(f.name, f.sql); if (parts.length) expanded.push(...parts); else notes.push({ name: f.name, error: 'noSqlSource', lines: 0, origin: { kind: /\.(dtsx)$/i.test(f.name) ? 'ssis' : /\.rdlc?$/i.test(f.name) ? 'ssrs' : 'powerbi', file: f.name, part: '' } }); } else expanded.push(f); }
  files = expanded;
  // 0.5.0: dbt modelleri — Jinja çözülür, dosya adı yazılan tablo olur (CREATE VIEW model AS …), modeller ref sırasına dizilir
  let dbtModels = 0;
  files = files.map(f => {
    if (!JINJA_RE.test(f.sql) || !/\.sql$/i.test(f.name)) return f;
    const model = dbtModelName(f.name), j = dbtJinja(f.sql, model);
    const mat = /materialized\s*=\s*['"](table|incremental|snapshot)['"]/i.test(f.sql) ? 'TABLE' : 'VIEW';
    const isModel = model && isSelectBody(j.sql) && !/(^|[\\/])(macros|tests|data-tests|analyses)[\\/]/i.test(f.name);
    if (isModel) dbtModels++;
    return { ...f, sql: isModel ? `CREATE ${mat} ${model} AS ` + j.sql : j.sql, dbt: { model: isModel ? model : null, refs: j.refs, sources: j.sources }, original: f.sql };
  });
  if (dbtModels) {
    const byModel = new Map(files.filter(f => f.dbt && f.dbt.model).map(f => [f.dbt.model.toLowerCase(), f]));
    const seen = new Set(), ordered = [];
    const visit = (f, depth = 0) => { if (seen.has(f) || depth > 200) return; seen.add(f); for (const r of (f.dbt && f.dbt.refs) || []) { const g = byModel.get(String(r).toLowerCase()); if (g) visit(g, depth + 1); } ordered.push(f); };
    files.forEach(f => visit(f)); files = ordered;
  }
  if (files.length > PROJECT_MAX_FILES) { const e = new Error('tooManyFiles'); e.code = 'tooManyFiles'; throw e; }
  const total = files.reduce((a, f) => a + f.sql.length, 0);
  if (total > PROJECT_MAX_CHARS) { const e = new Error('tooLarge'); e.code = 'tooLarge'; throw e; }
  const dialectOf = f => opts.dialect && opts.dialect !== 'auto' ? opts.dialect : detectDialect(f.sql).dialect;
  // Proje genelinde tek diyalekt: dosyaların çoğunluğu (tek dosyada tahmin zayıf olabilir)
  const votes = {}; for (const f of files) { const d = dialectOf(f); votes[d] = (votes[d] || 0) + f.sql.length; }
  const projDialect = opts.dialect && opts.dialect !== 'auto' ? opts.dialect : Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'tsql';

  // 1) şema: bütün CREATE TABLE / tablo değişkeni tanımları (türleriyle)
  const schemaParts = [];
  let schemaTables = 0;
  for (const f of files) {
    if (!/\bCREATE\s+(OR\s+REPLACE\s+)?(GLOBAL\s+)?(TEMP\w*\s+)?TABLE\b/i.test(f.sql)) continue;
    let p; try { p = parse(f.sql, projDialect); } catch { continue; }
    for (const st of p.statements) if (st.kind === 'create_table' && st.defs && st.target && !st.target.tableVar && !isTemp(normName(st.target.name))) { schemaParts.push(f.sql.slice(st.s, st.end).replace(/;?\s*$/, ';')); schemaTables++; }
  }
  let schema = [opts.schema || '', schemaParts.join('\n')].filter(Boolean).join('\n');

  // 2) dosyalar
  const out = [...notes];
  const ruleCounts = {}; const sev = { high: 0, mid: 0, info: 0 };
  let stmtTotal = 0, mappableTotal = 0, issueTotal = 0, ms = 0;
  files.forEach((f, idx) => {
    if (opts.onProgress) opts.onProgress(idx, files.length, f.name);
    let res;
    try { res = run(f.sql, { dialect: projDialect, schema, noFix: !!f.dbt, dbt: !!f.dbt }); }
    catch (e) { out.push({ name: f.name, error: String(e && e.code || e && e.message || e), lines: f.sql.split('\n').length }); return; }
    const { reads, writes } = readsWrites(res);
    const { metrics, colReads, flows } = columnFacts(res);
    const { defines, calls } = objectsAndCalls(f.sql, projDialect);
    // dbt: modelin sütunları sonraki modellerin şemasına eklenir (ref zinciri boyunca sütun soyu)
    // schema.yml'deki not_null / unique testleri NOT NULL ve tekil anahtar olur (çift sayım ve NULL kuralları için)
    if (f.dbt && f.dbt.model && res.statements.length) {
      const cols = outputsOf(res, 0).map(o => o.name).filter(n => n && /^[A-Za-z_]\w*$/.test(n));
      const tst = dbtMeta.tests.get(f.dbt.model) || dbtMeta.tests.get(f.dbt.model.toLowerCase()) || new Map();
      const has = (c, t) => tst.has(c.toLowerCase()) && tst.get(c.toLowerCase()).has(t);
      const defs = cols.map(c => c + (has(c, 'not_null') ? ' NOT NULL' : '')).concat(cols.filter(c => has(c, 'unique')).map(c => `UNIQUE (${c})`));
      if (cols.length) schema += `\nCREATE TABLE ${f.dbt.model} (${defs.join(', ')});`;
    }
    const m = res.stats.filter(s => s.mappable);
    const fsev = { high: 0, mid: 0, info: 0 };
    for (const x of res.findings) { fsev[x.sev]++; sev[x.sev]++; ruleCounts[x.rule] = (ruleCounts[x.rule] || 0) + 1; }
    const issues = res.issues.filter(i => COUNTED_ISSUES.has(i.code));
    stmtTotal += res.statements.length; mappableTotal += m.length; issueTotal += issues.length; ms += res.ms;
    out.push({
      name: f.name, lines: f.sql.split('\n').length, origin: f.origin || (f.dbt && f.dbt.model ? { kind: 'dbt', part: f.dbt.model } : null),
      // gömülü parça (Power BI / SSIS / SSRS): açılınca XML değil çıkarılan SQL gösterilir
      ...(f.origin ? { partSql: f.sql.slice(0, 200000) } : {}), statements: res.statements.length, mapped: m.length,
      ...fsev, issues: issues.length, issueCodes: [...new Set(issues.map(i => i.code))],
      score: fileScore(res),
      reads: [...reads.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b) })),
      writes: [...writes.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b), how: [...e.how] })),
      defines, calls,
      findings: res.findings.map(x => ({ rule: x.rule, sev: x.sev, line: x.line, stmt: x.stmt, params: x.params })),
      suppressed: (res.suppressed || []).length,
      dynamic: res.stats.some(s => s.dynamic),
      metrics, colReads, flows
    });
  });

  // 3) nitelemesiz adları (Orders) tek eşleşen nitelemeli adla (sales.orders) birleştir
  const all = new Set(); for (const f of out) for (const k of ['reads', 'writes']) for (const e of f[k] || []) all.add(e.name);
  for (const f of out) for (const d of f.defines || []) all.add(d.name);
  const qualified = [...all].filter(n => n.includes('.'));
  const canon = new Map();
  for (const n of all) {
    if (n.includes('.')) { canon.set(n, n); continue; }
    const m = qualified.filter(q => q.endsWith('.' + n));
    canon.set(n, m.length === 1 ? m[0] : n);
  }
  // dbo.x ile x aynı kabul edilir (SQL Server varsayılan şeması)
  const C = n => { const c = canon.get(n) || n; return c; };
  for (const f of out) {
    for (const k of ['reads', 'writes']) if (f[k]) { const merged = new Map(); for (const e of f[k]) { const c = C(e.name); if (!merged.has(c)) merged.set(c, { ...e, name: c, lines: [] }); merged.get(c).lines.push(...e.lines); } f[k] = [...merged.values()].map(e => ({ ...e, lines: [...new Set(e.lines)].sort((a, b) => a - b) })); }
    if (f.defines) f.defines = f.defines.map(d => ({ ...d, name: C(d.name) }));
    if (f.calls) f.calls = f.calls.map(c => ({ ...c, name: C(c.name) }));
  }

  const CC = full => { const i = full.lastIndexOf('.'); return C(full.slice(0, i)) + full.slice(i); };
  for (const f of out) {
    if (f.colReads) { const m = {}; for (const [t, cols] of Object.entries(f.colReads)) { const c = C(t); m[c] = [...new Set([...(m[c] || []), ...cols])]; } f.colReads = m; }
    if (f.flows) f.flows = f.flows.map(x => ({ ...x, to: CC(x.to), from: x.from.map(CC) }));
  }
  // 0.5.0: metrik tutarlılığı — aynı adlı hesaplanan sütun farklı dosyalarda (ya da ifadelerde) farklı formülle mi?
  const byMetric = new Map();
  out.forEach((f, i) => { for (const m of f.metrics || []) { if (!byMetric.has(m.norm)) byMetric.set(m.norm, new Map()); const v = byMetric.get(m.norm); if (!v.has(m.sig)) v.set(m.sig, { expr: m.expr, tables: m.tables, uses: [] }); v.get(m.sig).uses.push({ file: i, line: m.line, name: m.name }); } });
  const metrics = [...byMetric.entries()].filter(([, v]) => v.size >= 2)
    .map(([norm, v]) => ({ norm, name: [...v.values()][0].uses[0].name, variants: [...v.values()].sort((a, b) => b.uses.length - a.uses.length), files: new Set([...v.values()].flatMap(x => x.uses.map(u => u.file))).size }))
    .map(m => {
      // formula: aynı kaynak tablolar, farklı hesap (asıl tutarsızlık); source: aynı ad, farklı tablolar (kanal/kapsam farkı olabilir)
      const byT = new Map(); for (const v of m.variants) byT.set(v.tables, (byT.get(v.tables) || 0) + 1);
      return { ...m, type: [...byT.values()].some(n => n >= 2) ? 'formula' : 'source' };
    })
    .filter(m => m.files >= 2)
    .sort((a, b) => (a.type === 'formula' ? 0 : 1) - (b.type === 'formula' ? 0 : 1) || b.files - a.files || b.variants.length - a.variants.length);

  // 0.5.0: SSIS adım adı ile dokunduğu tablo uyuşmuyor ("Truncate Purchase_Staging" → DELETE Order_Staging).
  // Adın içinde projedeki bir tablonun adı geçiyor, adım ise bir tabloya yazıyor ama o tabloya değil: kopyala-yapıştır hatası.
  const tblBases = new Map(); for (const f of out) for (const k of ['reads', 'writes']) for (const e of f[k] || []) { const b = e.name.split('.').pop(); if (b.length >= 5) tblBases.set(b, e.name); }
  for (const f of out) {
    if (!f.origin || f.origin.kind !== 'ssis' || !(f.writes || []).length) continue;
    const label = low(f.origin.part || '');
    const named = [...tblBases.keys()].filter(b => new RegExp(`(^|[^a-z0-9_])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9_])`).test(label));
    if (!named.length) continue;
    const wrote = f.writes.map(w => w.name.split('.').pop());
    const miss = named.filter(b => !wrote.includes(b));
    if (miss.length && !named.some(b => wrote.includes(b))) {
      const x = { rule: 'stepNameMismatch', sev: 'mid', line: 1, stmt: 0, params: { step: f.origin.part, named: miss.map(b => tblBases.get(b)).join(', '), wrote: f.writes.map(w => w.name).join(', ') } };
      f.findings.push(x); f.mid = (f.mid || 0) + 1; ruleCounts.stepNameMismatch = (ruleCounts.stepNameMismatch || 0) + 1; sev.mid++;
    }
  }

  // 4) tablo dizini ve dosyalar arası besleme
  const tables = new Map();
  const T = n => { if (!tables.has(n)) tables.set(n, { name: n, writers: [], readers: [], definedIn: [] }); return tables.get(n); };
  out.forEach((f, i) => {
    for (const w of f.writes || []) T(w.name).writers.push({ file: i, lines: w.lines, how: w.how });
    for (const r of f.reads || []) T(r.name).readers.push({ file: i, lines: r.lines });
    for (const d of f.defines || []) if (d.kind === 'VIEW') T(d.name).definedIn.push({ file: i, line: d.line, kind: d.kind });
  });
  const objects = new Map();
  out.forEach((f, i) => { for (const d of f.defines || []) objects.set(d.name, { ...d, file: i }); });
  const feeds = []; // A dosyası B'yi besler: A'nın yazdığı tabloyu B okur; ya da B, A'da tanımlı yordamı çağırır
  const seen = new Set();
  for (const t of tables.values()) for (const w of t.writers) for (const r of t.readers) {
    if (w.file === r.file) continue; const k = `${w.file}>${r.file}>${t.name}`; if (seen.has(k)) continue; seen.add(k);
    feeds.push({ from: w.file, to: r.file, via: t.name, kind: 'table' });
  }
  out.forEach((f, i) => {
    for (const c of f.calls || []) {
      const o = objects.get(c.name);
      if (!o || o.file === i) continue;
      const k = `${i}>${o.file}>${c.name}`;
      if (!seen.has(k)) { seen.add(k); feeds.push({ from: i, to: o.file, via: c.name, kind: 'call' }); }
    }
  });

  // 0.5.0: iş sözlüğü — MS_Description / COMMENT açıklamaları ve sütunun kaç dosyada okunduğu
  const gl = descriptions(opts.schema || '');
  for (const f of files) for (const [k, v] of descriptions(f.original || f.sql)) if (!gl.has(k)) gl.set(k, v);
  for (const d of dbtMeta.descriptions) { const k = d.table.split('.').pop().toLowerCase() + (d.column ? '.' + d.column.toLowerCase() : ''); if (!gl.has(k)) gl.set(k, { table: d.table.split('.').pop(), column: d.column, text: d.text, how: d.how }); }
  const base = n => String(n).split('.').pop().toLowerCase();
  const glossary = [...gl.values()].map(e => {
    const tb = e.table.toLowerCase(), cl = e.column && e.column.toLowerCase();
    const used = out.filter(f => f.colReads && Object.entries(f.colReads).some(([t, cols]) => base(t) === tb && (!cl || cols.some(c => c.toLowerCase() === cl)))).length;
    return { table: e.table, column: e.column, text: e.text, how: e.how, used };
  }).sort((a, b) => b.used - a.used || a.table.localeCompare(b.table) || String(a.column || '').localeCompare(String(b.column || '')));
  for (const t of tables.values()) { const d = gl.get(base(t.name)); if (d) t.description = d.text; }

  const scored = out.filter(f => f.score != null);
  return {
    glossary,
    dialect: projDialect, ms: Date.now() - t0, analyzeMs: ms,
    files: out,
    tables: [...tables.values()].sort((a, b) => (b.writers.length + b.readers.length) - (a.writers.length + a.readers.length) || a.name.localeCompare(b.name)),
    objects: [...objects.values()],
    feeds, metrics,
    totals: { consumers: { powerbi: out.filter(f => !f.error && f.origin && f.origin.kind === 'powerbi').length, ssis: out.filter(f => !f.error && f.origin && f.origin.kind === 'ssis').length, ssrs: out.filter(f => !f.error && f.origin && f.origin.kind === 'ssrs').length }, metricsInconsistent: metrics.filter(m => m.type === 'formula').length, metricsSource: metrics.filter(m => m.type === 'source').length, described: glossary.filter(g => g.column).length, dbtModels: out.filter(f => f.origin && f.origin.kind === 'dbt').length, dbtTests: [...dbtMeta.tests.values()].reduce((a, m) => a + [...m.values()].reduce((b, x) => b + x.size, 0), 0), pbixCompressed: notes.filter(n => n.error === 'pbixCompressed').length, filesHigh: out.filter(f => f.high).length, filesMid: out.filter(f => !f.high && f.mid).length, filesClean: out.filter(f => !f.error && !f.high && !f.mid).length, suppressed: out.reduce((a, f) => a + (f.suppressed || 0), 0),
      files: out.length, lines: out.reduce((a, f) => a + (f.lines || 0), 0), statements: stmtTotal, mapped: mappableTotal, issues: issueTotal, tables: tables.size, schemaTables, errors: out.filter(f => f.error).length, ...sev },
    ruleCounts,
    score: scored.length ? Math.round(scored.reduce((a, f) => a + f.score, 0) / scored.length) : null,
    schema
  };
}

// "Bu tabloyu değiştirirsem ne etkilenir?" Tablodan başlayıp yazan → okuyan zincirini izler (dolaylı etki dahil).
export function impactOf(proj, tableName) {
  const key = normName(tableName);
  const col = columnImpact(proj, key); if (col) return col;
  const t = proj.tables.find(x => x.name === key) || proj.tables.find(x => x.name.endsWith('.' + key));
  if (!t) return null;
  const direct = [...new Set(t.readers.map(r => r.file))];
  const seenF = new Set(direct), seenT = new Set([t.name]);
  const chain = [];
  let frontier = direct.map(f => ({ file: f, depth: 1, via: t.name }));
  while (frontier.length) {
    const next = [];
    for (const { file, depth, via } of frontier) {
      chain.push({ file, depth, via });
      for (const w of proj.files[file].writes || []) {
        if (seenT.has(w.name)) continue; seenT.add(w.name);
        const tt = proj.tables.find(x => x.name === w.name);
        for (const r of tt ? tt.readers : []) if (!seenF.has(r.file)) { seenF.add(r.file); next.push({ file: r.file, depth: depth + 1, via: w.name }); }
      }
    }
    frontier = next;
    if (chain.length > 5000) break;
  }
  return { table: t.name, writers: t.writers, readers: t.readers, chain };
}

// Proje raporu (Markdown): ekip içi paylaşım ve denetim kaydı için
export function projectMarkdown(proj, lang = 'tr', label = (k, p) => k) {
  const tr = lang === 'tr';
  const L = [];
  const T = proj.totals;
  L.push(tr ? '# SQL proje taraması' : '# SQL project scan', '');
  L.push(tr ? `${T.files} dosya · ${T.lines.toLocaleString('tr-TR')} satır · ${T.statements} ifade (${T.mapped} haritalandı) · ${T.tables} kalıcı tablo · diyalekt: ${proj.dialect}`
    : `${T.files} files · ${T.lines.toLocaleString('en-GB')} lines · ${T.statements} statements (${T.mapped} mapped) · ${T.tables} persistent tables · dialect: ${proj.dialect}`, '');
  L.push(tr ? `**${T.filesHigh} dosyada yüksek, ${T.filesMid} dosyada orta risk; ${T.filesClean} dosya temiz.** Bulgular: ${T.high} yüksek, ${T.mid} orta, ${T.info} bilgi · okunamayan parça: ${T.issues} · ortalama dosya puanı: ${proj.score ?? '—'}/100`
    : `**${T.filesHigh} files with high, ${T.filesMid} with medium risk; ${T.filesClean} clean.** Findings: ${T.high} high, ${T.mid} medium, ${T.info} info · unreadable parts: ${T.issues} · average file score: ${proj.score ?? '—'}/100`, '');
  if (T.pbixCompressed) L.push(tr ? `> ${T.pbixCompressed} .pbix dosyasının modeli Power BI'ın kendi sıkıştırmasıyla saklanıyor, okunamadı. Power BI Desktop'ta Dosya → Dışarı aktar → Power BI şablonu (.pbit) ya da .pbip olarak kaydedip onu verin.` : `> The model of ${T.pbixCompressed} .pbix files uses Power BI's own compression and was not read. Export a .pbit template or save as .pbip in Power BI Desktop.`, '');
  if (T.dbtModels) L.push(tr ? `dbt: ${T.dbtModels} model; schema.yml'den ${T.dbtTests || 0} test (not_null, unique) şemaya eklendi.` : `dbt: ${T.dbtModels} models; ${T.dbtTests || 0} schema.yml tests (not_null, unique) added to the schema.`, '');
  L.push(tr ? '## Dosyalar (puana göre, en düşük önce)' : '## Files (by score, lowest first)', '');
  L.push(tr ? '| Dosya | Puan | Yüksek | Orta | Bilgi | Okunamayan | Yazdığı tablolar |' : '| File | Score | High | Medium | Info | Unreadable | Writes |', '|---|---:|---:|---:|---:|---:|---|');
  for (const f of [...proj.files].sort((a, b) => (a.score ?? 101) - (b.score ?? 101))) {
    L.push(`| ${md(f.name)} | ${f.error ? '!' : f.score ?? '—'} | ${f.high || 0} | ${f.mid || 0} | ${f.info || 0} | ${f.issues || 0} | ${(f.writes || []).map(w => '`' + md(w.name) + '`').join(', ')} |`);
  }
  L.push('', tr ? '## Tablolar: kim yazıyor, kim okuyor' : '## Tables: who writes, who reads', '');
  L.push(tr ? '| Tablo | Yazan dosyalar | Okuyan dosyalar |' : '| Table | Written by | Read by |', '|---|---|---|');
  for (const t of proj.tables.slice(0, 500)) L.push(`| \`${md(t.name)}\` | ${uniqFiles(proj, t.writers)} | ${uniqFiles(proj, t.readers)} |`);
  if (proj.feeds.length) {
    L.push('', tr ? '## Dosyalar arası besleme' : '## Feeds between files', '');
    for (const f of proj.feeds.slice(0, 500)) L.push(`- ${md(proj.files[f.from].name)} → ${md(proj.files[f.to].name)} (${f.kind === 'call' ? (tr ? 'yordam çağrısı' : 'procedure call') : (tr ? 'tablo' : 'table')}: \`${md(f.via)}\`)`);
  }
  if ((proj.metrics || []).length) {
    L.push('', tr ? '## Farklı tanımlanan metrikler' : '## Metrics defined differently', '');
    for (const m of proj.metrics.slice(0, 100)) {
      L.push(`### ${md(m.name)} (${m.type === 'formula' ? (tr ? 'formül farkı' : 'formula difference') : (tr ? 'kaynak farkı' : 'source difference')})`, '');
      for (const v of m.variants) L.push(`- \`${md(v.expr)}\` — ${v.uses.map(u => `${md(proj.files[u.file].name)}:${u.line}`).join(', ')}`);
      L.push('');
    }
  }
  if ((proj.glossary || []).length) {
    L.push('', tr ? '## İş sözlüğü (veritabanındaki açıklamalar)' : '## Business glossary (descriptions in the database)', '');
    L.push(tr ? '| Tablo | Sütun | Açıklama | Okuyan dosya |' : '| Table | Column | Description | Files reading |', '|---|---|---|---:|');
    for (const g of proj.glossary.slice(0, 1000)) L.push(`| \`${md(g.table)}\` | ${g.column ? '`' + md(g.column) + '`' : '—'} | ${md(g.text).replace(/\n/g, ' ')} | ${g.used} |`);
  }
  const rc = Object.entries(proj.ruleCounts).sort((a, b) => b[1] - a[1]);
  if (rc.length) {
    L.push('', tr ? '## En sık bulgular' : '## Most frequent findings', '');
    for (const [r, n] of rc) L.push(`- ${label(r)}: ${n}`);
  }
  L.push('', tr ? '_Sorgu Haritası ile hazırlandı. Kurallar veriyi görmez; bulgular "olabilir" diye okunmalı._' : '_Made with Query Map. Rules do not see data; read findings as "may"._');
  return L.join('\n');
}
const md = s => String(s).replace(/\|/g, '\\|').replace(/<(?=[A-Za-z\/!?])/g, '< ').replace(/`/g, "'");
const uniqFiles = (proj, list) => [...new Set(list.map(x => x.file))].map(i => md(proj.files[i].name)).join(', ') || '—';

// 0.5.0: sütun düzeyinde etki. "satis.siparis.tutar değişirse": o sütunu okuyan dosyalar (1. halka), o sütundan
// beslenen yazılmış sütunlar (siparis_ozet.ciro) ve onları okuyanlar (2. halka)… Tablo düzeyinden daha dar ve doğru.
export function columnImpact(proj, key) {
  const i = key.lastIndexOf('.'); if (i < 0) return null;
  const tname = key.slice(0, i), cname = key.slice(i + 1);
  const t = proj.tables.find(x => x.name === tname) || proj.tables.find(x => x.name.endsWith('.' + tname));
  if (!t || proj.tables.some(x => x.name === key)) return null;
  const start = `${t.name}.${cname}`;
  const readersOf = (full) => { const j = full.lastIndexOf('.'), tb = full.slice(0, j), c = full.slice(j + 1); const out = []; proj.files.forEach((f, fi) => { if (f.colReads && f.colReads[tb] && f.colReads[tb].includes(c)) { const r = (f.reads || []).find(x => x.name === tb); out.push({ file: fi, lines: r ? r.lines : [] }); } }); return out; };
  const direct = readersOf(start);
  const chain = []; const seenC = new Set([start]); const seenF = new Set();
  let frontier = [{ col: start, depth: 1 }];
  const derived = [];
  while (frontier.length && chain.length < 5000) {
    const next = [];
    for (const { col, depth } of frontier) {
      for (const r of readersOf(col)) if (!seenF.has(r.file + '|' + col)) { seenF.add(r.file + '|' + col); chain.push({ file: r.file, depth, via: col }); }
      proj.files.forEach((f, fi) => { for (const fl of f.flows || []) if (fl.from.includes(col) && !seenC.has(fl.to)) { seenC.add(fl.to); derived.push({ col: fl.to, from: col, file: fi, line: fl.line, depth }); next.push({ col: fl.to, depth: depth + 1 }); } });
    }
    frontier = next;
  }
  const writers = []; proj.files.forEach((f, fi) => { for (const fl of f.flows || []) if (fl.to === start) writers.push({ file: fi, lines: [fl.line], how: ['←' + (fl.from.join(', ') || '?')] }); });
  const g = (proj.glossary || []).find(x => x.column && x.table.toLowerCase() === t.name.split('.').pop().toLowerCase() && x.column.toLowerCase() === cname.toLowerCase());
  return { table: start, column: true, description: g ? g.text : null, writers, readers: direct, chain, derived };
}
