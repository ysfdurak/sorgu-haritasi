// Sorgu Haritası: proje taraması. Bir klasördeki (ya da seçilen) bütün .sql dosyaları birlikte okunur.
// 1) Her dosyadaki CREATE TABLE / DECLARE @t TABLE tanımları toplanır ve şema olarak bütün dosyalara verilir:
//    böylece bir yordamdaki sütunun türü, tablosu başka bir dosyada tanımlı olsa da bilinir.
// 2) Her dosya ayrı çözümlenir; hangi kalıcı tabloyu okuduğu, hangisine yazdığı, hangi nesneyi tanımladığı
//    ve hangi yordamı çağırdığı çıkarılır.
// 3) Tablo → yazan dosyalar / okuyan dosyalar dizini ve dosyalar arası "besleme" ilişkisi kurulur:
//    "bu tabloyu değiştirirsem ne etkilenir?" sorusunun cevabı.
// Web arayüzü, Web Worker ve MCP sunucusu bu modülü kullanır. Hiçbir şey çalıştırılmaz, ağa çıkılmaz.
import { dizinOku } from './analyze.js';
import { TR_FOLD, trFold } from './fold.js';
import { run, stmtStats, outputsOf, traceUp } from './core.js';
import { parse } from './parser.js';
import { tokenize, detectDialect } from './lexer.js';
import { extractEmbedded, modelQueries, EMBED_EXT } from './embedded.js';
import { dbtJinja, JINJA_RE, dbtModelName, isSelectBody } from './jinja.js';
import { descriptions, addDescription, findDescription } from './describe.js';
import { parseConfig, applyConfig, isIgnored, CONFIG_NAME } from './config.js';
import { msUsage } from './pbiusage.js';
import { dbtDocs } from './dbtyml.js';
import { parseTmdl, parseBimModel, parseLegacyLayout, parsePbir, analyzeGroup, powerbiImpact, groupOf, reportBindings, isReportJson, isLegacyReport } from './powerbi.js';
import { COPILOT } from './readers.js';
export { EMBED_EXT };

export const PROJECT_MAX_FILES = 2000;
export const PROJECT_MAX_CHARS = 30_000_000;
// VS Code ve komut satırı: tarayıcı sekmesi kadar dar değil (10.154 dosyalık gerçek depo 5 dakikada, 0,5 GB bellekle bitiyor)
export const DESKTOP_MAX_FILES = 20_000, DESKTOP_MAX_CHARS = 200_000_000;

const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
// [Sales].[Orders] / "sales"."orders" / `p.d.t` → sales.orders
export const normName = s => low(String(s || '').replace(/[\[\]"`]/g, '')).replace(/\s*\.\s*/g, '.');
// Dinamik SQL'de adı çalışırken belli olan tablo ({@tablo}): iki dosyadaki aynı değişken adı aynı tablo demek değildir, dosyaya özel sayılır
export const unknownTable = n => /\{(@[^}]*|…)\}[^.]*$/.test(n);
const isTemp = n => unknownTable(n) || /^[#@]/.test(n) || /^tempdb\./.test(n) || /^__ssis_/.test(n);
const WRITE_OPS = new Set(['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'SELECT INTO', 'CREATE TABLE AS', 'OUTPUT INTO', 'COPY', 'RENAME', 'SWAP', 'SWITCH']);

import { stmtScore, fileScore, COUNTED_ISSUES } from './score.js';
import { assumedFiles } from './docgen.js';
import { baglar } from './matris.js';
import { tekrarsiz, yerEki } from './tekrar.js';
import { t as metin } from './i18n.js';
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
const normExpr = e => String(e || '').toLowerCase().replace(TR_FOLD, trFold).replace(/[\[\]"`]/g, '').replace(/\b[a-z_][\w$#@]*\.(?=[a-z_\[])/g, '').replace(/\s+/g, '');
export const normMetric = n => String(n || '').toLowerCase().replace(TR_FOLD, trFold).replace(/[\[\]"`]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
function columnFacts(res, defines = []) {
  const metrics = [], flows = [], colReads = {}, rets = [];
  // Yordamın döndürdüğü sütunlar: hedefi olmayan SELECT, kendisinden önce başlayan son yordam ya da işlevindir
  const owner = line => { let d = null; for (const x of defines) if (/^(PROCEDURE|FUNCTION)$/.test(x.kind) && x.line <= line) d = x; return d; };
  for (const n of res.nodes.values()) {
    if (n.kind !== 'table' || n.fromStmt != null) continue;
    const k = normName(n.name); if (isTemp(k)) continue;
    const set = colReads[k] = colReads[k] || [];
    for (const key of n.order) { const c = res.cols.get(key); if (c && c.name !== '*' && !set.includes(low(c.name))) set.push(low(c.name)); }
  }
  for (const st of res.stats) {
    if (!st.mappable) continue;
    // MERGE'in iki kolu aynı sütunu yazarsa çözümleyici adı ayırır ("Tutar (INSERT)"); akışta tek sütundur
    const plain = o => { const m = st.kind === 'merge' && / \((INSERT|UPDATE)\)$/i.exec(o.name || ''); return m ? { ...o, name: o.name.slice(0, m.index) } : o; };
    const outs = outputsOf(res, st.index).map(plain);
    const tgt = res.statements[st.index] && res.statements[st.index].result ? res.nodes.get(res.statements[st.index].result) : null;
    const writes = tgt && ((tgt.kind === 'target' && WRITE_OPS.has(tgt.op)) || tgt.kind === 'view') ? normName(tgt.name) : null;
    // Akış adım adımdır: geçici tablo ve aynı betikte yazılıp okunan tablo ayrı duraktır, onu dolduran bütün ifadeler sayılır
    const steps = new Map(outputsOf(res, st.index, true).map(o => [o.key, o.sources.filter(x => !x.rows && x.table && x.column).map(x => `${normName(x.table)}.${low(x.column)}`)]));
    // Tablo işlevi (dbo.fn(…), OPENJSON): projede tanımlıysa zincir onun gövdesinden sürer, değilse dışarıdan gelen veridir
    const ext = new Set(); for (const [k, L] of steps) for (const x of traceUp(res, k, 400, true).steps) if (x.node.kind === 'func' && x.col.name !== '*') { ext.add(k); L.push(`${normName(x.node.name)}.${low(x.col.name)}`); }
    const own = !writes && !(res.statements[st.index] || {}).cursor && (!tgt || !/^(target|view)$/.test(tgt.kind)) ? owner(st.line) : null;
    for (const o of outs) {
      const srcs = o.sources.filter(x => !x.rows && x.table && x.column).map(x => `${normName(x.table)}.${low(x.column)}`);
      if (own && o.name && !/^[(@*]/.test(o.name)) { const at = steps.get(o.key) || []; rets.push({ proc: own.name, col: low(o.name), from: [...new Set(at)], line: st.line, stmt: st.index, direct: o.kind === 'direct' && new Set(at).size === 1, ...(!at.length && o.kind === 'direct' ? { lost: true } : {}), ...(ext.has(o.key) ? { fn: true } : {}), idx: st.index, at: (res.cols.get(o.key) || {}).line || 0 }); }
      const at = steps.get(o.key) || srcs, lost = !at.length && o.kind === 'direct', fn = ext.has(o.key);
      if (writes && o.name && !/^\(/.test(o.name)) flows.push({ to: `${writes}.${low(o.name)}`, from: [...new Set(at)], line: st.line, stmt: st.index, direct: o.kind === 'direct' && new Set(at).size === 1, ...(lost ? { lost } : {}), ...(fn ? { fn } : {}), at: (res.cols.get(o.key) || {}).line || 0 });
      // Metrik = toplama içeren sütun (satır dönüşümü değil); agg1, col2, x gibi genel adlar dışarıda
      if (o.kind === 'agg' && o.expr && o.name && !/^\(/.test(o.name) && normMetric(o.name).length >= 3 && !/^(agg|col|c|x|expr|f|val|value|deger|sutun|column|count|cnt|sayi)\d*$/.test(normMetric(o.name))) {
        const tables = [...new Set(srcs.map(x => x.slice(0, x.lastIndexOf('.'))))].sort();
        metrics.push({ name: o.name, norm: normMetric(o.name), expr: String(o.expr).slice(0, 240), sig: normExpr(o.expr) + '|' + tables.join(','), tables: tables.join(','), line: o.line || st.line, kind: o.kind });
      }
    }
  }
  return { metrics, colReads, flows, rets };
}

// Çift sayım bulgusu hangi çıktı sütununun toplamını şişiriyor? Boşsa ayrılamadı (bütün sütunlar sayılır)
function summedCols(res, x) {
  const S = String((x.params || {}).sums || '').split(/,\s*(?=\w+\()/).map(s => normExpr(s).replace(/…$|\.\.\.$/, '')).filter(Boolean); if (!S.length) return [];
  return outputsOf(res, x.stmt).filter(o => { const e = normExpr(o.expr); return S.some(s => e.includes(s)); }).map(o => low(o.name));
}

// Tek bir dosyanın sonucundan okunan / yazılan kalıcı tablolar
// Tablo bağları ifade ifade: hedef ← o ifadenin okuduğu tablolar (bkz. matris.js)
function tableLinks(res, model) {
  const oku = new Map(), L = [];
  for (const n of res.nodes.values()) if (n.kind === 'table') { const k = normName(n.name); if (!k) continue; if (!oku.has(n.stmt)) oku.set(n.stmt, new Set()); oku.get(n.stmt).add(k); }
  for (const n of res.nodes.values()) if (((n.kind === 'target' && WRITE_OPS.has(n.op)) || n.kind === 'view') && oku.has(n.stmt)) L.push({ to: normName(n.name), from: [...oku.get(n.stmt)], line: n.line });
  if (model && !L.length) for (const [, k] of oku) L.push({ to: normName(model), from: [...k], line: 1 });
  return baglar(L.filter(x => x.to), isTemp);
}
function readsWrites(res) {
  const reads = new Map(), writes = new Map();
  const put = (m, name, line, how) => { const k = normName(name); if (!k || isTemp(k)) return; if (!m.has(k)) m.set(k, { name: k, lines: new Set(), how: new Set() }); const e = m.get(k); if (line) e.lines.add(line); if (how) e.how.add(how); };
  for (const n of res.nodes.values()) {
    if (n.kind === 'table' && n.fromStmt == null) put(reads, n.name, n.line, null);
    if (n.kind === 'target' && WRITE_OPS.has(n.op)) put(writes, n.name, n.line, n.op);
    if (n.kind === 'view') put(writes, n.name, n.line, 'VIEW');
  }
  for (const st of res.statements) for (const o of st.objects || []) if (!isTemp(normName(o))) {
    put(writes, o, st.line, st.keyword);
  }
  // UPDATE/DELETE/MERGE hedefi aynı zamanda okunur; tablo düğümü olarak da göründüğü için okuma listesinde kalır
  return { reads, writes };
}

// files: [{ name, sql }]. opts: { dialect, schema, onProgress(i, n) }
// Geçiş (migration) dosyaları tablonun eski hâline yazılmıştır: bugünkü şemada olmayan sütun o gün vardı; bir kez çalıştığı için yavaşlık uyarısı da bilgidir
const GOC_YOLU = /(^|\/)(migrations?|migrate|flyway|liquibase|alembic|changelogs?|gecis|geçiş)\/|(^|\/)V\d+(_\d+)*__/i;
const ORNEK_YOLU = /(^|\/)(samples?|examples?|demos?|ornek|örnek)\//i; // bütün proje örnek klasöründeyse (sitedeki örnek proje) önem değişmez
const TEST_YOLU = /(^|\/)(tests?|specs?|fixtures?|seeds?|samples?|examples?|mocks?|testdata|demos?|benchmarks?|ornek|örnek)\/|(^|[\/_.-])(tests?|seeds?|fixtures?|mock|sample_?data)([_.-][^\/]*)?\.sql$/i;
const TEST_KURAL = new Set(['dmlNoWhere', 'cartesianComma', 'cartesianJoin', 'topNoOrder', 'floatMoney', 'tableLock', 'tranNoCommit', 'triggerOff', 'dropCascade']);
export function runProject(files, opts = {}) {
  const t0 = Date.now();
  // 0.5.0: Power BI / SSIS / SSRS dosyaları içindeki SQL ve tablo başvuruları ayrı "tüketici" parçalar olur
  // 0.5.1: dbt belge dosyaları (.yml / .md) SQL değildir: açıklama ve testler için ayrılır.
  // Açılamayan .pbix (sıkıştırılmış model) listede nedeniyle görünür.
  // 0.6.0: kural ayarı — web'den gelen (opts.config) + klasördeki .sorgu-haritasi.json (klasördeki önce gelir)
  const cfgFiles = files.filter(f => f.config || String(f.name).split(/[\\/]/).pop() === CONFIG_NAME);
  const cfg = parseConfig(opts.config && !(opts.config.rules instanceof Map) ? opts.config : '{}'); if (opts.config && opts.config.rules instanceof Map) { for (const [k, v] of opts.config.rules) cfg.rules.set(k, v); cfg.ignore = [...(opts.config.ignore || [])]; }
  let cfgSource = opts.config ? 'ui' : null;
  for (const f of cfgFiles) { const c = parseConfig(f.sql); if (c.error) continue; for (const [k, v] of c.rules) cfg.rules.set(k, v); cfg.ignore.push(...c.ignore); if (c.threshold) cfg.threshold = c.threshold; if (c.dialect) cfg.dialect = c.dialect; cfgSource = f.name; }
  const ignoredFiles = files.filter(f => !cfgFiles.includes(f) && isIgnored(f.name, cfg)).length;
  files = files.filter(f => !cfgFiles.includes(f) && !isIgnored(f.name, cfg));
  if (!opts.dialect || opts.dialect === 'auto') { if (cfg.dialect) opts = { ...opts, dialect: cfg.dialect }; }
  const ymlTexts = files.filter(f => /\.ya?ml$/i.test(f.name)).map(f => f.sql), mdTexts = files.filter(f => /\.md$/i.test(f.name)).map(f => f.sql);
  const dbtMeta = dbtDocs(ymlTexts, mdTexts);
  const notes = files.filter(f => f.note).map(f => ({ name: f.name, error: f.note, lines: 0, origin: { kind: 'powerbi', file: f.name, part: '' } }));
  // 0.6.0: Power BI anlam katmanı kaynakları (model + rapor düzeni) SQL taramasından önce ayrılır
  const pbiSrc = { models: [], layouts: [], pbir: [], raw: new Map() };
  // 0.7.0: ham kaynaklar Measure Sieve motoru için de toplanır (pbiusage.js)
  const RAW = g => { if (!pbiSrc.raw.has(g)) pbiSrc.raw.set(g, { ms: [], bim: [], tmdl: [], layouts: [], pbir: [], partial: false }); return pbiSrc.raw.get(g); };
  const slash = n => String(n).replace(/\\/g, '/');
  // Rapor, adı aynı olan modele değil definition.pbir'in gösterdiği modele bağlanır; aynı klasörde duran Satis.pbix, Satis.pbit ve Satis.SemanticModel
  // ayrı modellerdir. Yoksa yalnız ikinci raporda kullanılan ölçüye "kullanılmıyor" denirdi (2 Ocak 2027, Measure Sieve ile karşılaştırma).
  const bag = reportBindings(files), TEK = /\.(pbit|pbix|bim)$/i, kaynaklar = new Map(), modelGrubu = new Map();
  const copilot = files.map(f => [f, COPILOT.exec(f.name)]).filter(x => x[1]);
  files = files.filter(f => !/\.pbir$/i.test(f.name) && !COPILOT.test(f.name));
  for (const f of files) { const n = slash(f.name), b = groupOf(n), k = TEK.test(n) && !/\.(SemanticModel|Dataset)\//i.test(n) ? n : ''; if (!kaynaklar.has(b)) kaynaklar.set(b, new Set()); kaynaklar.get(b).add(k); if (/\.(tmdl|bim)$/i.test(n)) modelGrubu.set(low(b), b); }
  const bozukBag = [...bag.values()].some(v => v === undefined);
  const grup = ad => {
    const n = slash(ad), b = groupOf(n), m = /^(.*\.Report)\//i.exec(n);
    if (TEK.test(n) && kaynaklar.get(b) && kaynaklar.get(b).size > 1 && kaynaklar.get(b).has(n)) return n;
    if (!m || !bag.has(m[1].toLowerCase())) return b;
    const h = bag.get(m[1].toLowerCase()), e = h && modelGrubu.get(low(h)); // dosya sistemi büyük/küçük harf ayırmaz
    return e || (modelGrubu.has(low(b)) ? m[1] : b); // bağı başka yere giden rapor, adı tutan modele yazılmaz
  };
  for (const [f, m] of copilot) (RAW(groupOf(slash(m[1]) + '/')).copilot ||= []).push({ rest: slash(m[2]), path: slash(f.name), text: f.sql });
  for (const f of files) {
    const g = grup(f.name);
    if (/\.tmdl$/i.test(f.name)) RAW(g).tmdl.push({ path: slash(f.name), text: f.sql });
    else if (/\.(bim|pbit|pbix)$/i.test(f.name) && f.sql) { if (f.msModel) RAW(g).ms.push(f.msModel); else RAW(g).bim.push(f.sql); if (f.partial) RAW(g).partial = true; }
    if (f.layout) RAW(g).layouts.push(f.layout);
    for (const e of f.pbir || []) RAW(g).pbir.push({ path: slash(f.name + '/' + e.name), text: e.sql });
    if (isReportJson(f.name)) { if (isLegacyReport(f)) RAW(g).layouts.push(f.sql); else RAW(g).pbir.push({ path: slash(f.name), text: f.sql }); }
    if (/\.tmdl$/i.test(f.name)) { const m = parseTmdl(f.sql, f.name); if (m.tables.length || m.relationships.length) pbiSrc.models.push({ g, m }); }
    else if (/\.(bim|pbit|pbix)$/i.test(f.name) && f.sql) { const m = parseBimModel(f.sql, f.name); if (m) { if (f.partial) m.partial = true; pbiSrc.models.push({ g, m }); } }
    if (f.layout) { const l = parseLegacyLayout(f.layout, f.name); if (l) pbiSrc.layouts.push({ g, l }); }
    for (const e of f.pbir || []) pbiSrc.pbir.push({ g, f: { name: f.name + '/' + e.name, sql: e.sql } });
    if (isReportJson(f.name)) { if (isLegacyReport(f)) { const l = parseLegacyLayout(f.sql, f.name); if (l) pbiSrc.layouts.push({ g, l }); } else pbiSrc.pbir.push({ g, f }); }
  }
  files = files.filter(f => !f.note && !/\.(ya?ml|md)$/i.test(f.name) && !isReportJson(f.name));
  // Aynı modelin sorguları birbirine başvurabilir (TMDL'de ayrı dosyalarda dururlar): önce hepsi toplanır
  const mShared = new Map(), mDax = new Map(); // mDax: hesaplanmış tabloların DAX ifadesi
  for (const f of files) if (/\.(tmdl|bim|pbix|pbit)$/i.test(f.name) && f.sql) { const g = grup(f.name); if (!mShared.has(g)) mShared.set(g, new Map()); const M = mShared.get(g), q = modelQueries(f.name, f.sql); for (const [k, v] of q.shared) M.set(k, v); for (const t of q.tables) { if (t.exprs[0] && !M.has(t.name)) M.set(t.name, t.exprs[0]); if (t.dax) { if (!mDax.has(g)) mDax.set(g, new Map()); mDax.get(g).set(low(t.name), t.dax); } } }
  const mOnly = []; // SQL kaynağı olmayan Power BI tabloları (Excel, web…): zincirin ucunda söylenir
  const expanded = [];
  for (const f of files) { if (EMBED_EXT.test(f.name)) { const parts = extractEmbedded(f.name, f.sql, mShared.get(grup(f.name)), { all: true }).filter(p => !p.noSql || (mOnly.push(p), false)); if (parts.length) expanded.push(...parts); else if (!/\.(tmdl|bim|pbit|pbix)$/i.test(f.name)) notes.push({ name: f.name, error: 'noSqlSource', lines: 0, origin: { kind: /\.(dtsx)$/i.test(f.name) ? 'ssis' : /\.rdlc?$/i.test(f.name) ? 'ssrs' : 'powerbi', file: f.name, part: '' } }); } else expanded.push(f); }
  files = expanded;
  // 0.5.0: dbt modelleri — Jinja çözülür, dosya adı yazılan tablo olur (CREATE VIEW model AS …), modeller ref sırasına dizilir
  let dbtModels = 0;
  files = files.map(f => {
    if (!JINJA_RE.test(f.sql) || !/\.sql$/i.test(f.name)) return f;
    const model = dbtModelName(f.name), j = dbtJinja(f.sql, model);
    const mat = /materialized\s*=\s*['"](table|incremental|snapshot)['"]/i.test(f.sql) ? 'TABLE' : 'VIEW';
    const isModel = model && isSelectBody(j.sql) && !/(^|[\\/])(macros|tests|data-tests|analyses)[\\/]/i.test(f.name);
    if (isModel) dbtModels++;
    return { ...f, sql: isModel ? `CREATE ${mat} ${model} AS ` + j.sql : j.sql, ham: (isModel ? `CREATE ${mat} ${model} AS ` : '') + f.sql, dbt: { model: isModel ? model : null, refs: j.refs, sources: j.sources }, original: f.sql };
  });
  if (dbtModels) {
    const byModel = new Map(files.filter(f => f.dbt && f.dbt.model).map(f => [f.dbt.model.toLowerCase().replace(TR_FOLD, trFold), f]));
    const seen = new Set(), ordered = [];
    const visit = (f, depth = 0) => { if (seen.has(f) || depth > 200) return; seen.add(f); for (const r of (f.dbt && f.dbt.refs) || []) { const g = byModel.get(String(r).toLowerCase().replace(TR_FOLD, trFold)); if (g) visit(g, depth + 1); } ordered.push(f); };
    files.forEach(f => visit(f)); files = ordered;
  }
  if (files.length > (opts.maxFiles || PROJECT_MAX_FILES)) { const e = new Error('tooManyFiles'); e.code = 'tooManyFiles'; throw e; }
  const total = files.reduce((a, f) => a + f.sql.length, 0);
  if (total > (opts.maxChars || PROJECT_MAX_CHARS)) { const e = new Error('tooLarge'); e.code = 'tooLarge'; throw e; }
  const dialectOf = f => opts.dialect && opts.dialect !== 'auto' ? opts.dialect : detectDialect(f.sql).dialect;
  // Proje genelinde tek diyalekt: dosyaların çoğunluğu (tek dosyada tahmin zayıf olabilir)
  const votes = {}; for (const f of files) { const d = dialectOf(f); votes[d] = (votes[d] || 0) + f.sql.length; }
  const projDialect = opts.dialect && opts.dialect !== 'auto' ? opts.dialect : Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'tsql';

  // Karışık klasör (mysql/ ve postgres/ yan yana): izi açık olan dosya kendi lehçesiyle okunur
  const lehce = f => { if ((opts.dialect && opts.dialect !== 'auto') || f.origin || f.dbt) return projDialect; const d = detectDialect(f.sql), s = d.scores || {}; return d.dialect !== projDialect && s[d.dialect] >= 6 && s[d.dialect] >= 3 * (s[projDialect] || 0) ? d.dialect : projDialect; };

  // 1) şema: bütün CREATE TABLE / tablo değişkeni tanımları (türleriyle)
  const otoLehce = !(opts.dialect && opts.dialect !== 'auto'), projeTsql = projDialect === 'tsql' && (!otoLehce || files.some(f => (detectDialect(f.sql).scores || {}).tsql > 0)), testDisi = files.some(f => /\.sql$/i.test(f.name) && !ORNEK_YOLU.test(f.name.replace(/\\/g, '/')));
  const schemaParts = [], tanimlar = [], testMi = f => TEST_YOLU.test(f.name.replace(/\\/g, '/')), gercekVar = files.some(f => !testMi(f) && /\bCREATE\s+(?:\w+\s+){0,3}TABLE\b/i.test(f.sql));
  let schemaTables = 0;
  // ALTER TABLE t ADD sütun tür: başka dosyada sonradan eklenen sütun da şemadadır, "böyle bir sütun yok" denmez
  const eklenen = new Map();
  for (const f of files) if (/\bALTER\s+TABLE\b/i.test(f.sql)) for (const m of f.sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').matchAll(/\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|[\w$#]+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|[\w$#]+))*)\s+(?:WITH\s+(?:NO)?CHECK\s+)?(ADD\s[^;]{1,4000})/gi)) {
    const ad = normName(m[1]); let d = 0, x = ''; const L = []; for (const c of m[2].split(/\n\s*GO\b|\b(?:END|BEGIN|ALTER\s+TABLE|UPDATE|IF|EXEC)\b/i)[0]) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && d <= 0) { L.push(x); x = ''; } else x += c; } L.push(x);
    for (const y of L) { const z = /^\s*(?:ADD\s+)?(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?\(?\s*(\[[^\]]+\]|"[^"]+"|`[^`]+`|[\p{L}_][\p{L}\p{N}_$#]*)\s+([A-Za-z]\w*(?:\s*\([^)]*\))?)/iu.exec(y); if (z && !/^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|INDEX|KEY|DEFAULT|PARTITION|PERIOD|DROP|ALTER|RENAME|ADD|SET|FULLTEXT)$/i.test(z[1])) { if (!eklenen.has(ad)) eklenen.set(ad, []); eklenen.get(ad).push([z[1], z[2]]); } }
  }
  const sonradanEklenen = (metin, ad) => {
    const L = eklenen.get(ad) || (ad.includes('.') ? eklenen.get(ad.split('.').pop()) : [...eklenen].filter(([k]) => k.endsWith('.' + ad)).map(x => x[1])[0]); if (!L) return metin;
    const a = metin.indexOf('('); let d = 0, z = -1; for (let i = a; i >= 0 && i < metin.length; i++) { if (metin[i] === '(') d++; else if (metin[i] === ')' && !--d) { z = i; break; } } if (z < 0) return metin;
    const var_ = new Set([...metin.slice(a, z).matchAll(/[\p{L}_][\p{L}\p{N}_$#]*/gu)].map(x => low(x[0]))), yeni = L.filter(([c]) => { const k = low(c.replace(/[\[\]"`]/g, '')); return !var_.has(k) && var_.add(k); });
    return yeni.length ? metin.slice(0, z).replace(/\s*(?:--[^\n]*)?$/, x => x + '\n') + ', ' + yeni.map(([c, t]) => `${c} ${t}`).join(', ') + metin.slice(z) : metin;
  };
  for (const f of files) {
    if (!/\bCREATE\s+(OR\s+REPLACE\s+)?(GLOBAL\s+)?(TEMP\w*\s+)?TABLE\b/i.test(f.sql)) continue;
    let p; if (gercekVar && testMi(f)) continue; /* testin kurduğu küçük tablo asıl şemayı ezmesin */ try { p = parse(f.sql, lehce(f)); } catch { continue; }
    for (const st of p.statements) if (st.kind === 'create_table' && st.defs && st.target && !st.target.tableVar && !isTemp(normName(st.target.name))) { tanimlar.push({ ad: normName(st.target.name), metin: f.sql.slice(st.s, st.end).replace(/;?\s*$/, ';'), cols: st.defs, meta: st.meta || [] }); schemaTables++; }
  }
  // Aynı adlı tablo iki yerde ayrı sütunlarla kurulmuşsa (alıştırma klasörleri, eski ve yeni kurulum) hangisi geçerli bilinmez: sütunlar birleştirilir
  const ayniAd = new Map(); for (const x of tanimlar) { if (!ayniAd.has(x.ad)) ayniAd.set(x.ad, []); ayniAd.get(x.ad).push(x); }
  for (const [ad, L] of ayniAd) if (L.length > 1) { if (!eklenen.has(ad)) eklenen.set(ad, []); for (const x of L) for (const c of x.cols) { const m = x.meta.find(y => y.name === c); eklenen.get(ad).push([/^[\p{L}_][\p{L}\p{N}_$#]*$/u.test(c) ? c : `"${c}"`, (m && m.type) || 'varchar']); } }
  for (const x of tanimlar) schemaParts.push(sonradanEklenen(x.metin, x.ad));
  // Ayrı dosyadaki CREATE INDEX de şemadadır: yavaşlık uyarısının önemi dizine bağlı
  if (schemaParts.length) for (const f of files) if (!(gercekVar && testMi(f))) for (const [t, c] of dizinOku(f.sql)) schemaParts.push(`CREATE INDEX x ON ${t} (${/^[\p{L}_][\p{L}\p{N}_$#]*(?:\([^()]*\))?$/u.test(c) ? c : `"${c}"`});`);
  let schema = [opts.schema || '', schemaParts.join('\n')].filter(Boolean).join('\n');

  const kurulan = new Set(tanimlar.map(x => x.ad.split('.').pop())); // tablonun kurulduğu projede, geçiş klasörü dışındaki CREATE INDEX kurulum betiğidir

  // 2) dosyalar
  const out = [...notes];
  const ekSay = {}, ruleCounts = {}; const sev = { high: 0, mid: 0, info: 0 };
  let stmtTotal = 0, mappableTotal = 0, issueTotal = 0, ms = 0;
  files.forEach((f, idx) => {
    if (opts.onProgress) opts.onProgress(idx, files.length, f.name);
    let res;
    try { res = run(f.sql, { dialect: lehce(f), tahmin: otoLehce, projeTsql, schema, noFix: !!f.dbt, dbt: !!f.dbt, ham: f.ham, config: cfg }); }
    catch (e) { out.push({ name: f.name, error: String(e && e.code || e && e.message || e), lines: f.sql.split('\n').length }); return; }
    // Test, örnek veri ve tohum dosyası: bütün tabloyu boşaltmak ya da iki tek kaydı çarpmak bilerek yazılır. Ayarda önemi yazılmış kural değişmez
    if (GOC_YOLU.test(f.name.replace(/\\/g, '/'))) { let n = 0; for (const x of res.findings) if (/^(unknownColumn|nonSargable|joinFunc|joinOr)$/.test(x.rule) && x.sev !== 'info' && !(cfg && cfg.rules && cfg.rules.has && cfg.rules.has(x.rule))) { x.sev = 'info'; n++; } if (n) res.stats = res.statements.map(st => stmtStats(res, st.index)); }
    // Dosyalardan toplanan şema eksik olabilir: kullanıcının verdiği şema yoksa "böyle bir sütun yok" bilgi notudur. Dizin kurma ancak geçiş betiğinde canlı tabloyu bekletir
    { let n = 0; const gocte = GOC_YOLU.test(f.name.replace(/\\/g, '/')); for (const x of res.findings) if (x.sev === 'mid' && ((x.rule === 'unknownColumn' && !opts.schema && !x.params.yakin) || (x.rule === 'tableLock' && !gocte && kurulan.has(normName(x.params.table).split('.').pop()) && /^(index|dropIndex|reindex)$/.test(x.params.tur))) && !(cfg && cfg.rules && cfg.rules.has && cfg.rules.has(x.rule))) { x.sev = 'info'; n++; } if (n) res.stats = res.statements.map(st => stmtStats(res, st.index)); }
    if (TEST_YOLU.test(f.name.replace(/\\/g, '/'))) { let n = 0; for (const x of res.findings) if (x.sev !== 'info' && ((x.sev === 'mid' && testDisi) || TEST_KURAL.has(x.rule)) && !(cfg && cfg.rules && cfg.rules.has && cfg.rules.has(x.rule))) { x.sev = 'info'; n++; }
      if (n) res.stats = res.statements.map(st => stmtStats(res, st.index)); }
    const { reads, writes } = readsWrites(res);
    const { defines, calls } = objectsAndCalls(f.sql, res.dialect);
    const { metrics, colReads, flows, rets } = columnFacts(res, defines);
    const execs = []; for (const st of res.statements) if (st.kind === 'insert') {
      const x = /^\s*INSERT\s+(?:INTO\s+)?((?:\[[^\]]+\]|"[^"]+"|[\w#@$]+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|[\w#@$]+))*)\s*(?:\(([^()]*)\))?\s*EXEC(?:UTE)?\s+((?:\[[^\]]+\]|[\w$]+)(?:\s*\.\s*(?:\[[^\]]+\]|[\w$]+))*)/i.exec(f.sql.slice(st.s, st.end)); if (!x) continue;
      // Sütunlar yordamın çıktısına sırayla eşlenir; çözümleyicinin aynı ada göre tahmini bırakılır
      for (let i = flows.length - 1; i >= 0; i--) if (flows[i].stmt === st.index) flows.splice(i, 1);
      execs.push({ to: normName(x[1]), cols: x[2] ? x[2].split(',').map(c => normName(c.trim())) : null, proc: normName(x[3]), line: st.line, stmt: st.index });
    }
    // dbt: modelin sütunları sonraki modellerin şemasına eklenir (ref zinciri boyunca sütun soyu)
    // schema.yml'deki not_null / unique testleri NOT NULL ve tekil anahtar olur (çift sayım ve NULL kuralları için)
    if (f.dbt && f.dbt.model && res.statements.length) {
      const cols = outputsOf(res, 0).map(o => o.name).filter(n => n && /^[A-Za-z_]\w*$/.test(n));
      const tst = dbtMeta.tests.get(f.dbt.model) || dbtMeta.tests.get(f.dbt.model.toLowerCase().replace(TR_FOLD, trFold)) || new Map();
      const has = (c, t) => tst.has(c.toLowerCase().replace(TR_FOLD, trFold)) && tst.get(c.toLowerCase().replace(TR_FOLD, trFold)).has(t);
      const defs = cols.map(c => c + (has(c, 'not_null') ? ' NOT NULL' : '')).concat(cols.filter(c => has(c, 'unique')).map(c => `UNIQUE (${c})`));
      const tam = !res.issues.length && outputsOf(res, 0).every(o => o.name && o.name !== '*' && !/^\(/.test(o.name)); // okunamayan parça ya da açılmamış * varsa sütun listesi eksiktir
      if (cols.length && tam) schema += `\nCREATE TABLE ${f.dbt.model} (${defs.join(', ')});`;
    }
    // Power BI tablosunun SQL'i: çıktı sütunu → kaynak "tablo.sütun" (Power BI sütunlarını veritabanına bağlamak için)
    let pbiCols = null;
    if (f.origin && f.origin.kind === 'powerbi') {
      pbiCols = { cols: {}, single: null, bySrc: ((f.m && f.m.srcs) || []).map(() => null) };
      ((f.m && f.m.srcs) || []).forEach((s, i) => {
        if (s.kind !== 'sql') return; const o = pbiCols.bySrc[i] = { cols: {}, star: [], proc: (/^\s*(?:SET\s+NOCOUNT\s+ON\s*;?\s*)?EXEC(?:UTE)?\s+([\w.[\]"]+)/i.exec(s.sql) || [])[1] || null };
        for (const st of res.stats) if (st.mappable && st.line >= s.from && st.line <= s.to) for (const x of outputsOf(res, st.index)) { const L = [...new Set(x.sources.filter(y => !y.rows && y.table && y.column).map(y => `${normName(y.table)}.${low(y.column)}`))]; if (!L.length && x.kind === 'direct' && x.name !== '*') (o.lost ||= new Set()).add(low(x.name)); if (x.name && x.name !== '*') o.cols[low(x.name)] = [...new Set([...(o.cols[low(x.name)] || []), ...L])]; else o.star.push(...(L.length ? L.map(k => k.slice(0, k.lastIndexOf('.'))) : [])); }
        if (!Object.keys(o.cols).length || o.star.length) { const T = [...res.nodes.values()].filter(n => n.kind === 'table' && n.fromStmt == null && n.line >= s.from && n.line <= s.to).map(n => normName(n.name)); o.star = [...new Set(T.length ? T : o.star)]; }
      });
      for (const st of res.stats) if (st.mappable) for (const o of outputsOf(res, st.index)) if (o.name && o.name !== '*') pbiCols.cols[low(o.name)] = [...new Set(o.sources.filter(x => !x.rows && x.table && x.column).map(x => `${normName(x.table)}.${low(x.column)}`))];
      const rt = [...readsWrites(res).reads.keys()]; if (rt.length === 1) pbiCols.single = normName(rt[0]);
    }
    const m = res.stats.filter(s => s.mappable);
    const fsev = { high: 0, mid: 0, info: 0 };
    const teklenmis = tekrarsiz(res.findings);
    for (const x of teklenmis) if (x.ek) { ekSay[x.rule] = (ekSay[x.rule] || 0) + x.params.n; } else { fsev[x.sev]++; sev[x.sev]++; ruleCounts[x.rule] = (ruleCounts[x.rule] || 0) + 1; }
    const issues = res.issues.filter(i => COUNTED_ISSUES.has(i.code));
    stmtTotal += res.statements.length; mappableTotal += m.length; issueTotal += issues.length; ms += res.ms;
    out.push({
      name: f.name, lines: f.sql.split('\n').length, origin: f.origin || (f.dbt && f.dbt.model ? { kind: 'dbt', part: f.dbt.model } : null),
      // gömülü parça (Power BI / SSIS / SSRS): açılınca XML değil çıkarılan SQL gösterilir
      ...(f.origin ? { partSql: f.sql.slice(0, 200000) } : {}), statements: res.statements.length, mapped: m.length,
      ...fsev, issues: issues.length, issueCodes: [...new Set(issues.map(i => i.code))], ...((res.assumed || []).length ? { assumed: res.assumed } : {}),
      score: fileScore(res),
      reads: [...reads.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b) })),
      writes: [...writes.values()].map(e => ({ name: e.name, lines: [...e.lines].sort((a, b) => a - b), how: [...e.how] })),
      defines, calls,
      findings: teklenmis.map(x => ({ rule: x.rule, sev: x.sev, line: x.line, stmt: x.stmt, params: x.params, ...(x.yer ? { yer: x.yer } : {}), ...(x.ek ? { ek: x.ek } : {}), ...(x.rule === 'fanOut' ? { affects: summedCols(res, x.asil || x) } : {}) })),
      suppressed: (res.suppressed || []).length,
      dynamic: res.stats.some(s => s.dynamic),
      metrics, colReads, flows, rets, execs, links: tableLinks(res, f.dbt && f.dbt.model), ...((v => v && defines.length === 1 && defines[0].kind === 'FUNCTION' ? { retVar: { fn: defines[0].name, v: low(v[1]), line: defines[0].line } } : {})(/\bRETURNS\s+(@\w+)\s+TABLE\b/i.exec(f.sql))), ...(f.maps ? { maps: f.maps } : {}), ...(pbiCols ? { pbiCols } : {}), ...(f.m ? { m: f.m } : {})
    });
  });

  // Bir tabloda üç ayrı sütun birden "yok" görünüyorsa yazım hatası değildir: klasördeki tanım başka bir tablonun (ya da eski sürümün) tanımıdır
  const yok = new Map(); for (const f of out) for (const x of f.findings || []) if (x.rule === 'unknownColumn' && !x.params.outer) { const p = String(x.params.col).split('.'), k = normName(p.length > 1 ? p.slice(0, -1).join('.') : x.params.table); if (!yok.has(k)) yok.set(k, { c: new Set(), L: [] }); yok.get(k).c.add(low(p[p.length - 1])); yok.get(k).L.push([f, x]); }
  for (const { c, L } of yok.values()) if (c.size > 2) for (const [f, x] of L) if (x.sev === 'mid') { x.sev = 'info'; f.mid--; f.info++; sev.mid--; sev.info++; }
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

  // Yordam çıktısı ve onu tabloya yazan adımlar (INSERT … EXEC, SSIS veri akışı) sütun akışına katılır
  const procSets = new Map(); // yordam → döndürdüğü sonuç kümeleri (ifade başına sütun sırası); hiçbiri uymuyorsa ilki
  for (const f of out) if (f.rets) {
    // RETURNS @t TABLE: işlevin çıktısı o tablo değişkenidir
    if (f.retVar) for (const c of new Set(f.flows.filter(x => x.to.startsWith(f.retVar.v + '.')).map(x => x.to.slice(f.retVar.v.length + 1)))) f.rets.push({ proc: f.retVar.fn, col: c, from: [`${f.retVar.v}.${c}`], line: f.retVar.line, stmt: 0, idx: 0, direct: true });
    for (const r of f.rets) { const p = C(r.proc); if (!procSets.has(p)) procSets.set(p, new Map()); const S = procSets.get(p); if (!S.has(r.idx)) S.set(r.idx, []); if (!S.get(r.idx).includes(r.col)) S.get(r.idx).push(r.col); }
  }
  const colsOf = (p, n) => { const S = [...((procSets.get(C(p)) || new Map()).values())]; return S.find(L => L.length === n) || S[0] || []; };
  // Projede tanımlı olmayan işlevin (OPENJSON, STRING_SPLIT) sütunu kaynak sayılmaz
  const fns = new Set([...procSets.keys()]); for (const f of out) for (const x of [...(f.flows || []), ...(f.rets || [])]) if (x.fn) x.from = x.from.filter(k => { const t = C(k.slice(0, k.lastIndexOf('.'))); return fns.has(t) || all.has(t) || isTemp(t); }), x.direct = x.direct && x.from.length === 1;
  for (const f of out) if (f.flows) {
    for (const r of f.rets) f.flows.push({ to: `${r.proc}.${r.col}`, from: r.from, line: r.line, stmt: r.stmt, direct: r.direct, ret: true, ...(r.lost ? { lost: true } : {}), ...(r.fn ? { fn: true } : {}), at: r.at });
    for (const x of f.execs) { const L = colsOf(x.proc, (x.cols || []).length); L.forEach((c, i) => { const to = x.cols ? x.cols[i] : c; if (to) f.flows.push({ to: `${x.to}.${low(to)}`, from: [`${x.proc}.${c}`], line: x.line, stmt: x.stmt, direct: true }); }); }
    for (const m of f.maps || []) {
      const to = normName(m.to), L = m.exec ? colsOf(normName(m.exec), (m.sets || []).length) : null, old = new Map(f.flows.filter(x => x.to.startsWith(to + '.')).map(x => [x.to.slice(to.length + 1), x]));
      const src = n => { const k = low(n); if (!m.exec) return old.get(k) ? old.get(k).from : []; const i = m.sets && m.sets.length === L.length ? m.sets.findIndex(s => low(s) === k) : -1; return [`${normName(m.exec)}.${i >= 0 ? L[i] : k}`]; };
      f.flows = f.flows.filter(x => !(x.to.startsWith(to + '.') && !x.ret));
      for (const c of m.cols) { const from = [...new Set(c.from.flatMap(src))]; f.flows.push({ to: `${to}.${low(c.to)}`, from, line: 1, stmt: 0, direct: from.length === 1 && !c.calc && (m.exec ? true : !!(old.get(low(c.from[0])) || {}).direct) }); }
    }
    delete f.rets; delete f.execs; delete f.maps; delete f.retVar;
  }

  for (const f of out) if (f.links) f.links = f.links.map(b => ({ ...b, from: C(b.from), to: C(b.to) })).filter(b => b.from !== b.to);
  const CC = full => { const i = full.lastIndexOf('.'); return C(full.slice(0, i)) + full.slice(i); };
  // Geçici tablo ve tablo değişkeni dosyaya özeldir: anahtarına dosya sırası eklenir ki aynı adlı #a'lar karışmasın
  out.forEach((f, i) => { const own = k => (isTemp(k) || unknownTable(k.slice(0, k.lastIndexOf('.')))) && !/^__ssis_/.test(k) ? k.replace(/^(.*)(\.[^.]*)$/, `$1~${i}$2`) : k; for (const x of f.flows || []) { x.to = own(x.to); x.from = x.from.map(own); } });
  for (const f of out) {
    if (f.colReads) { const m = {}; for (const [t, cols] of Object.entries(f.colReads)) { const c = C(t); m[c] = [...new Set([...(m[c] || []), ...cols])]; } f.colReads = m; }
    if (f.flows) f.flows = f.flows.map(x => ({ ...x, to: CC(x.to), from: x.from.map(CC) }));
  }
  // Nitelemesiz sütun birden çok tabloya yazılmışsa (JOIN'de tablo adı verilmemiş) ve tabloların biri projede tanımlı bir
  // görünümse, sütunu üretmeyen görünüm elenir.
  const vcols = new Map(); for (const f of out) { const V = new Set([...(f.defines || []).filter(d => d.kind === 'VIEW' || d.kind === 'FUNCTION').map(d => d.name)]); for (const x of f.flows || []) { const i = x.to.lastIndexOf('.'), t = x.to.slice(0, i); if (!V.has(t)) continue; if (!vcols.has(t)) vcols.set(t, new Set()); vcols.get(t).add(x.to.slice(i + 1)); } }
  const prune = L => { if (L.length < 2 || !vcols.size) return L; const P = L.map(k => { const i = k.lastIndexOf('.'); return [k, k.slice(0, i), k.slice(i + 1)]; }); return P.filter(([, t, c]) => !(vcols.has(t) && !vcols.get(t).has(c) && P.some(q => q[2] === c && q[1] !== t && (!vcols.has(q[1]) || vcols.get(q[1]).has(c))))).map(x => x[0]); };
  for (const f of out) for (const x of f.flows || []) x.from = prune(x.from);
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
    // "Müşteri verisini hazırlık tablosuna al" adımı musteri_staging'e yazıyorsa ad doğrudur: yazılan ad, anılan adı içerir
    const same = b => wrote.some(w => w === b || w.split(/[_\W]+/).join('_').split('_').join(' ').includes(b.split(/[_\W]+/).join(' ')));
    const miss = named.filter(b => !same(b));
    if (miss.length && !named.some(same)) {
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
  for (const f of files) for (const v of descriptions(f.original || f.sql).values()) addDescription(gl, v);
  for (const d of dbtMeta.descriptions) { const k = d.table.split('.').pop().toLowerCase().replace(TR_FOLD, trFold) + (d.column ? '.' + d.column.toLowerCase().replace(TR_FOLD, trFold) : ''); if (!gl.has(k)) gl.set(k, { table: d.table.split('.').pop(), column: d.column, text: d.text, how: d.how }); }
  const base = n => String(n).split('.').pop().toLowerCase().replace(TR_FOLD, trFold);
  // 0.6.0: açıklama mirası (dbt Catalog'daki gibi): değiştirilmeden taşınan sütun kaynağın açıklamasını alır
  let inherited = 0;
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (const f of out) for (const fl of f.flows || []) {
      if (!fl.direct || !fl.from.length) continue;
      const to = fl.to, fr = fl.from[0], tablo = c => c.slice(0, c.lastIndexOf('.')), sutun = c => c.slice(c.lastIndexOf('.') + 1);
      const src = findDescription(gl, tablo(fr), sutun(fr)); if (!src || findDescription(gl, tablo(to), sutun(to))) continue;
      const p = tablo(to).split('.'), schema = p.length > 1 ? p[p.length - 2].toLowerCase().replace(TR_FOLD, trFold) : null;
      if (addDescription(gl, { table: p[p.length - 1], column: sutun(to), text: src.text, how: 'miras', from: fr, ...(schema ? { schema } : {}) })) { inherited++; changed = true; }
    }
    if (!changed) break;
  }
  const glossary = [...gl.values()].map(e => {
    const tb = e.table.toLowerCase().replace(TR_FOLD, trFold), cl = e.column && e.column.toLowerCase().replace(TR_FOLD, trFold);
    const used = out.filter(f => f.colReads && Object.entries(f.colReads).some(([t, cols]) => base(t) === tb && (!e.cakis || findDescription(gl, t, e.column) === e) && (!cl || cols.some(c => c.toLowerCase().replace(TR_FOLD, trFold) === cl)))).length;
    return { table: e.cakis ? `${e.schema}.${e.table}` : e.table, column: e.column, text: e.text, how: e.how, used, ...(e.schema ? { schema: e.schema } : {}), ...(e.from ? { from: e.from } : {}) };
  }).sort((a, b) => b.used - a.used || a.table.localeCompare(b.table) || String(a.column || '').localeCompare(String(b.column || '')));
  for (const t of tables.values()) { const d = findDescription(gl, t.name); if (d) t.description = d.text; }

  // Power BI sütunu → Power Query adımları → SQL çıktısı → "tablo.sütun". info: { sql, steps, unsure, other }
  function linkColumns(f) {
    const M = f.m, by = f.pbiCols ? f.pbiCols.bySrc : [], cache = new Map();
    const info = c => {
      if (cache.has(c)) return cache.get(c); const sql = new Set(), other = new Set(), steps = []; let unsure = false, calc = false, found = false;
      for (const t of M.traces) {
        const r = t.column(c); for (const s of t.steps) if (!steps.some(x => JSON.stringify(x) === JSON.stringify(s))) steps.push(s);
        if (!r) { unsure = unsure || t.unsure; continue; } found = true; calc = calc || r.calc; unsure = unsure || !!r.unsure;
        for (const x of r.from) {
          const i = t.map[x.src], s = M.srcs[i], k = low(x.col);
          if (s.kind === 'other') { other.add(s.fn); continue; }
          if (s.kind === 'table') { sql.add(CC(`${normName(s.name)}.${k}`)); continue; }
          const o = by[i] || { cols: {}, star: [] };
          if (o.cols[k]) { o.cols[k].forEach(y => sql.add(CC(y))); if (!o.cols[k].length) { if (o.lost && o.lost.has(k)) unsure = true; else calc = true; } } else if (o.proc) sql.add(CC(`${normName(o.proc)}.${k}`)); else if (o.star.length === 1) sql.add(CC(`${o.star[0]}.${k}`)); else unsure = true;
        }
      }
      const v = { sql: prune([...sql]), other: [...other], steps, unsure, calc, found }; cache.set(c, v); return v;
    };
    return { get: c => info(c).sql, info };
  }

  // 0.6.0: Power BI grupları — model, ölçüler, görseller; SQL sütunlarına bağlanır
  const groups = new Map(); const G = n => { if (!groups.has(n)) groups.set(n, { name: n, models: [], layouts: [], pbirFiles: [], sqlCols: new Map(), raw: pbiSrc.raw.get(n) || { ms: [], bim: [], tmdl: [], layouts: [], pbir: [], partial: false } }); return groups.get(n); };
  for (const x of pbiSrc.models) G(x.g).models.push(x.m);
  for (const x of pbiSrc.layouts) G(x.g).layouts.push(x.l);
  for (const x of pbiSrc.pbir) G(x.g).pbirFiles.push(x.f);
  // Rapor (X.Report) modelsiz kaldıysa ve tek model varsa ona bağlanır
  const withModel = [...groups.values()].filter(g => g.models.length);
  for (const g of [...groups.values()]) if (!g.models.length && withModel.length === 1 && g !== withModel[0]) { withModel[0].layouts.push(...g.layouts); withModel[0].pbirFiles.push(...g.pbirFiles); withModel[0].raw.layouts.push(...g.raw.layouts); withModel[0].raw.pbir.push(...g.raw.pbir); groups.delete(g.name); }
  for (const f of out) if (f.pbiCols && f.origin) {
    const g = groups.get(grup(f.origin.file)) || (groups.size === 1 ? [...groups.values()][0] : null); if (!g) continue;
    g.sqlCols.set(low(f.origin.part), linkColumns(f));
  }
  for (const p of mOnly) { const g = groups.get(grup(p.origin.file)) || (groups.size === 1 ? [...groups.values()][0] : null); if (g && !g.sqlCols.has(low(p.origin.part))) g.sqlCols.set(low(p.origin.part), linkColumns(p)); }
  const powerbi = [];
  for (const g of groups.values()) {
    if (g.pbirFiles.length) g.layouts.push(parsePbir(g.pbirFiles));
    if (!g.models.length && !g.layouts.some(l => l.visuals.length)) continue;
    const r = analyzeGroup({ name: g.name, models: g.models, layouts: g.layouts, sqlCols: { get: t => g.sqlCols.get(t) }, calcTables: mDax.get(g.name) || null });
    for (const f of out) if (f.m && f.origin && grup(f.origin.file) === g.name) f.pbiPart = f.origin.part;
    // Kullanılmayan ölçü ve sütun kararı Measure Sieve'den (tek kaynak); dosya/satır bilgisi Sorgu Haritası'nın okumasından eklenir
    if (bozukBag && withModel.length > 1) g.raw.partial = true; // bağlantı dosyası bozuk rapor hangi modelinse bilinmez
    let mu = null; try { mu = msUsage(g.raw, g.name); } catch { mu = null; }
    r.health = (mu && mu.health) || []; if (mu && !mu.measures) mu = null;
    // 19 Aralık 2026 kararı: ortak motor yüklenemez ya da karar veremezse basit hesabın listesi gösterilmez
    // (KPI hedefi, bütün tablo, gizli sayfa, yer imi bilmez; silme kararında yanlış "kullanılmıyor" veri kaybettirir).
    if (r.hasReport && !mu) { r.unusedMeasures = []; r.unusedColumns = []; r.usageUnknown = true; }
    if (mu) {
      const KEY = (t, n) => low(t) + '|' + low(n);
      const ms = new Map(r.measures.map(m => [KEY(m.table, m.name), m])), cs = new Map(r.columns.map(c => [KEY(c.table, c.name), c]));
      r.unusedMeasures = mu.measures.map(m => { const x = ms.get(KEY(m.table, m.name)) || {}; return { table: m.table, name: m.name, status: m.status, reason: m.reason, file: x.file, line: x.line }; });
      r.unusedColumns = mu.columns.map(c => { const x = cs.get(KEY(c.table, c.name)) || {}; return { table: c.table, name: c.name, hidden: c.hidden, calculated: c.calculated, status: c.status, reason: c.reason, file: x.file, line: x.line }; });
      r.usageEngine = 'measure-sieve';
      r.unreadParts = mu.unread || [];
    }
    r.noUsage = !!r.usageUnknown || (r.unreadParts || []).length > 0; // liste hesaplanamadı: boş liste "hepsi kullanılıyor" demek değildir
    r.findings = applyConfig(r.findings, cfg).kept;
    for (const x of r.findings) { sev[x.sev] = (sev[x.sev] || 0) + 1; ruleCounts[x.rule] = (ruleCounts[x.rule] || 0) + 1; }
    powerbi.push(r);
  }

  for (const f of out) { delete f.m; delete f.pbiCols; } // izleyici işlevleri taşınmaz (işçi iletisi yalnız veri taşır)
  const scored = out.filter(f => f.score != null);
  return {
    powerbi,
    glossary,
    dialect: projDialect, ms: Date.now() - t0, analyzeMs: ms,
    files: out,
    tables: [...tables.values()].sort((a, b) => (b.writers.length + b.readers.length) - (a.writers.length + a.readers.length) || a.name.localeCompare(b.name)),
    objects: [...objects.values()],
    feeds, metrics,
    totals: { consumers: { powerbi: out.filter(f => !f.error && f.origin && f.origin.kind === 'powerbi').length, ssis: out.filter(f => !f.error && f.origin && f.origin.kind === 'ssis').length, ssrs: out.filter(f => !f.error && f.origin && f.origin.kind === 'ssrs').length }, metricsInconsistent: metrics.filter(m => m.type === 'formula').length, metricsSource: metrics.filter(m => m.type === 'source').length, described: glossary.filter(g => g.column).length, inherited, dbtModels: out.filter(f => f.origin && f.origin.kind === 'dbt').length, pbiMeasures: powerbi.reduce((a, g) => a + g.measures.length, 0), pbiVisuals: powerbi.reduce((a, g) => a + g.visuals.length, 0), pbiUnusedMeasures: powerbi.reduce((a, g) => a + g.unusedMeasures.length, 0), pbiUnusedColumns: powerbi.reduce((a, g) => a + g.unusedColumns.length, 0), pbiUsageUnknown: powerbi.filter(g => g.noUsage).length, pbiFindings: powerbi.reduce((a, g) => a + g.findings.length, 0), pbiHigh: powerbi.reduce((a, g) => a + g.findings.filter(x => x.sev === 'high').length, 0), dbtTests: [...dbtMeta.tests.values()].reduce((a, m) => a + [...m.values()].reduce((b, x) => b + x.size, 0), 0), pbixCompressed: notes.filter(n => n.error === 'pbixCompressed').length, ignoredFiles, configRules: cfg.rules.size, configSource: cfgSource, threshold: cfg.threshold, filesHigh: out.filter(f => f.high).length, filesMid: out.filter(f => !f.high && f.mid).length, filesClean: out.filter(f => !f.error && !f.high && !f.mid && !f.issues).length, filesUnread: out.filter(f => !f.error && !f.high && !f.mid && f.issues).length, suppressed: out.reduce((a, f) => a + (f.suppressed || 0), 0),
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
  const pk = new Set(); for (const g of proj.powerbi || []) for (const c of g.columns) for (const s of c.sql) if (s.startsWith(t.name + '.')) pk.add(s);
  return { table: t.name, writers: t.writers, readers: t.readers, chain, powerbi: pbiImpacts(proj, pk) };
}

// Proje raporu (Markdown): ekip içi paylaşım ve denetim kaydı için
export function projectMarkdown(proj, lang = 'tr', label = (k, p) => k) {
  const tr = lang === 'tr';
  const L = [];
  const T = proj.totals;
  const pbiN = (proj.powerbi || []).reduce((n, g) => n + g.findings.length, 0);
  const pbiH = (proj.powerbi || []).reduce((n, g) => n + g.findings.filter(x => x.sev === 'high').length, 0);
  L.push((proj.powerbi || []).length ? (tr ? '# SQL ve Power BI proje taraması' : '# SQL and Power BI project scan') : (tr ? '# SQL proje taraması' : '# SQL project scan'), '');
  L.push(tr ? `${T.files} dosya · ${T.lines.toLocaleString('tr-TR')} satır · ${T.statements} ifade (${T.mapped} haritalandı) · ${T.tables} kalıcı tablo · diyalekt: ${proj.dialect}`
    : `${T.files} files · ${T.lines.toLocaleString('en-GB')} lines · ${T.statements} statements (${T.mapped} mapped) · ${T.tables} persistent tables · dialect: ${proj.dialect}`, '');
  L.push(tr ? `**${T.filesHigh} dosyada yüksek, ${T.filesMid} dosyada orta risk; ${T.filesClean} dosya temiz.**${pbiN ? ` Power BI modelinde ${pbiN} bulgu (${pbiH} yüksek); dosya tablosu yalnız SQL'i sayar.` : ''} Bulgular: ${T.high} yüksek, ${T.mid} orta, ${T.info} bilgi · okunamayan parça: ${T.issues} · ortalama dosya puanı: ${proj.score ?? '—'}/100`
    : `**${T.filesHigh} files with high, ${T.filesMid} with medium risk; ${T.filesClean} clean.**${pbiN ? ` Power BI model: ${pbiN} findings (${pbiH} high); the file table counts SQL only.` : ''} Findings: ${T.high} high, ${T.mid} medium, ${T.info} info · unreadable parts: ${T.issues} · average file score: ${proj.score ?? '—'}/100`, '');
  if (T.pbixCompressed) L.push(tr ? `> ${T.pbixCompressed} .pbix dosyasının modeli Power BI'ın kendi sıkıştırmasıyla saklanıyor, okunamadı. Power BI Desktop'ta Dosya → Dışarı aktar → Power BI şablonu (.pbit) ya da .pbip olarak kaydedip onu verin.` : `> The model of ${T.pbixCompressed} .pbix files uses Power BI's own compression and was not read. Export a .pbit template or save as .pbip in Power BI Desktop.`, '');
  if (T.dbtModels) L.push(tr ? `dbt: ${T.dbtModels} model; schema.yml'den ${T.dbtTests || 0} test (not_null, unique) şemaya eklendi.` : `dbt: ${T.dbtModels} models; ${T.dbtTests || 0} schema.yml tests (not_null, unique) added to the schema.`, '');
  L.push(tr ? '## Dosyalar (puana göre, en düşük önce)' : '## Files (by score, lowest first)', '');
  L.push(tr ? '| Dosya | Puan | Yüksek | Orta | Bilgi | Okunamayan | Yazdığı tablolar |' : '| File | Score | High | Medium | Info | Unreadable | Writes |', '|---|---:|---:|---:|---:|---:|---|');
  for (const f of [...proj.files].sort((a, b) => (a.score ?? 101) - (b.score ?? 101))) {
    L.push(`| ${md(f.name)} | ${f.error ? '!' : f.score ?? '—'} | ${f.high || 0} | ${f.mid || 0} | ${f.info || 0} | ${f.issues || 0} | ${(f.writes || []).slice(0, 6).map(w => '`' + md(w.name) + '`').join(', ')}${(f.writes || []).length > 6 ? ` +${f.writes.length - 6}` : ''} |`);
  }
  const av = assumedFiles(proj, lang, 200, md);
  if (av.length) L.push('', `## ${metin(lang, 'assumed.title')}`, '', av[0], '', ...av.slice(1));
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
  for (const g of proj.powerbi || []) {
    L.push('', `## Power BI · ${md(g.name)}`, '', tr ? `${g.tables.length} tablo · ${g.measures.length} ölçü · ${g.visuals.length} görsel · ${g.relationships.length} ilişki${g.noUsage ? ' · kullanılmayan alanlar hesaplanamadı' : g.hasReport ? ` · kullanılmayan: ${g.unusedMeasures.length} ölçü, ${g.unusedColumns.length} sütun` : ''}` : `${g.tables.length} tables · ${g.measures.length} measures · ${g.visuals.length} visuals · ${g.relationships.length} relationships${g.noUsage ? ' · unused fields could not be computed' : g.hasReport ? ` · unused: ${g.unusedMeasures.length} measures, ${g.unusedColumns.length} columns` : ''}`, '');
    for (const x of g.findings.slice(0, 200)) L.push(`- **${x.sev}** · ${md(label(x.rule))} · ${md(x.params.where || '')}${x.params.ref ? ' · `' + md(x.params.ref) + '`' : ''}`);
    const linked = g.columns.filter(c => c.sql.length);
    if (linked.length) { L.push('', tr ? '| Power BI sütunu | Veritabanındaki kaynağı |' : '| Power BI column | Source in the database |', '|---|---|'); for (const c of linked.slice(0, 300)) L.push(`| ${md(c.table)}[${md(c.name)}] | ${c.sql.map(s => '`' + md(s) + '`').join(', ')} |`); }
    if ((g.unreadParts || []).length) L.push('', tr ? `**Modelin ya da raporun bir parçası okunamadı:** ${g.unreadParts.map(md).join(', ')}. Orada kullanılan alan bilinmediği için hiçbir şey "kullanılmıyor" sayılmadı; dosyayı Power BI Desktop'ta yeniden kaydedip tekrar verin.` : `**Part of the model or report could not be read:** ${g.unreadParts.map(md).join(', ')}. What it uses is unknown, so nothing was marked unused; save the file again in Power BI Desktop and reload it.`);
    if (g.usageUnknown) L.push('', tr ? '**Kullanılmayan alanlar hesaplanamadı:** karar Measure Sieve motorundan gelir ve bu çalışmada motor yüklenemedi ya da raporu çözemedi. Hiçbir ölçü ya da sütun "kullanılmıyor" sayılmadı; sayfayı yenileyip yeniden deneyin ya da dosyayı Measure Sieve\'de açın.' : '**Unused fields could not be computed:** the decision comes from the Measure Sieve engine, which could not be loaded or could not read the report in this run. Nothing was marked unused; reload and try again, or open the file in Measure Sieve.');
    if (g.unusedMeasures.length) L.push('', tr ? '**Kullanılmayan ölçüler:** ' : '**Unused measures:** ', g.unusedMeasures.map(u => `${md(u.table)}[${md(u.name)}]`).join(', '));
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
// SQL sütun kümesinden Power BI ölçü ve görsellerine (grup başına)
function pbiImpacts(proj, keys) {
  if (!keys.size) return [];
  return (proj.powerbi || []).map(g => ({ group: g.name, ...powerbiImpact(g, keys) })).filter(x => x.columns.length || x.measures.length || x.visuals.length);
}
// Power BI içinden başlayan etki: 'Tablo[Sütun]' ya da 'Tablo[Ölçü]'
export function powerbiItemImpact(proj, ref) {
  const m = /^'?(.+?)'?\[(.+)\]$/.exec(String(ref).trim()); if (!m) return null;
  for (const g of proj.powerbi || []) {
    const isM = g.measures.some(x => low(x.table) === low(m[1]) && low(x.name) === low(m[2]));
    const isC = g.columns.find(x => low(x.table) === low(m[1]) && low(x.name) === low(m[2]));
    if (!isM && !isC) continue;
    const r = powerbiImpact(g, new Set(), { kind: isM ? 'measure' : 'column', table: m[1], name: m[2] });
    const meas = isM ? g.measures.find(x => low(x.table) === low(m[1]) && low(x.name) === low(m[2])) : null;
    return { group: g.name, ref: `${m[1]}[${m[2]}]`, kind: isM ? 'measure' : 'column', expr: meas ? meas.expr : null, refs: meas ? meas.refs : (isC.refs || []), sql: isC ? isC.sql : [], ...r };
  }
  return null;
}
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
      proj.files.forEach((f, fi) => { for (const fl of f.flows || []) if (fl.from.includes(col) && !seenC.has(fl.to)) { seenC.add(fl.to); const tmp = /^[#@][^.]*~\d+\.|\}[^.]*~\d+\.[^.]*$/.test(fl.to); if (!tmp && !fl.ret) derived.push({ col: fl.to, from: col.replace(/~\d+(?=\.)/, ''), file: fi, line: fl.line, depth }); next.push({ col: fl.to, depth: tmp || fl.ret ? depth : depth + 1 }); } });
    }
    frontier = next;
  }
  const writers = []; proj.files.forEach((f, fi) => { for (const fl of f.flows || []) if (fl.to === start) writers.push({ file: fi, lines: [fl.line], how: ['←' + (fl.from.join(', ') || '?')] }); });
  const gl = new Map(); for (const x of proj.glossary || []) if (x.column) addDescription(gl, x);
  const g = findDescription(gl, t.name, cname);
  return { table: start, column: true, description: g ? g.text : null, writers, readers: direct, chain, derived, powerbi: pbiImpacts(proj, new Set([start, ...derived.map(d => d.col)])) };
}

// 0.6.0: değişen dosyaların aşağı akış etkisi (PR yorumu için; Datafold/Paradime'ın "lineage diff"inin karşılığı)
// names: depo köküne göre yollar (git diff --name-only çıktısı). Dosya adı sonu eşleşmesiyle bulunur.
export function changeImpact(proj, names) {
  const norm = s => String(s).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase().replace(TR_FOLD, trFold);
  const out = [];
  for (const raw of names) {
    const n = norm(raw); if (!n) continue;
    const idx = proj.files.map((f, i) => [f, i]).filter(([f]) => { const fn = norm(f.name).replace(/ › .*$/, ''); return fn === n || fn.endsWith('/' + n) || n.endsWith('/' + fn); }).map(([, i]) => i);
    const item = { name: raw, files: idx, tables: [], readers: new Set(), indirect: new Map(), powerbi: new Map(), found: idx.length > 0 };
    for (const i of idx) {
      const f = proj.files[i];
      for (const w of f.writes || []) {
        item.tables.push(w.name);
        const im = impactOf(proj, w.name); if (!im) continue;
        for (const c of im.chain) { if (c.file === i) continue; if (c.depth === 1) item.readers.add(c.file); else if (!item.readers.has(c.file)) item.indirect.set(c.file, Math.min(item.indirect.get(c.file) || 99, c.depth)); }
        for (const p of im.powerbi || []) { const e = item.powerbi.get(p.group) || { measures: new Set(), pages: new Map() }; p.measures.forEach(m => e.measures.add(m)); for (const v of p.visuals) { if (!e.pages.has(v.page)) e.pages.set(v.page, new Set()); e.pages.get(v.page).add(v.title); } item.powerbi.set(p.group, e); }
      }
    }
    // Power BI model dosyası değiştiyse: o dosyadaki ölçülerin ve sütunların etkisi
    for (const g of proj.powerbi || []) {
      const mine = [...g.measures.filter(m => m.file && (norm(m.file) === n || norm(m.file).endsWith('/' + n)))];
      if (!mine.length) continue; item.found = true;
      const e = item.powerbi.get(g.name) || { measures: new Set(), pages: new Map() };
      for (const m of mine) { const r = powerbiItemImpact(proj, `${m.table}[${m.name}]`); if (!r) continue; r.measures.forEach(x => e.measures.add(x)); for (const v of r.visuals) { if (!e.pages.has(v.page)) e.pages.set(v.page, new Set()); e.pages.get(v.page).add(v.title); } }
      item.powerbi.set(g.name, e);
    }
    item.tables = [...new Set(item.tables)];
    out.push(item);
  }
  return out;
}
export function changeImpactMarkdown(proj, items, lang = 'tr') {
  const tr = lang === 'tr'; const F = i => md(proj.files[i].name);
  const L = [tr ? '## Değişikliğin etkisi' : '## Impact of the change', ''];
  if (!items.length) { L.push(tr ? 'Değişen SQL ya da Power BI dosyası yok.' : 'No changed SQL or Power BI files.'); return L.join('\n'); }
  for (const it of items) {
    L.push(`### ${md(it.name)}`);
    if (!it.found) { L.push(tr ? '_Taranan dosyalar arasında yok (silinmiş ya da kapsam dışı)._' : '_Not among the scanned files (deleted or out of scope)._', ''); continue; }
    if (it.tables.length) L.push(`- ${tr ? 'Yazdığı tablolar' : 'Writes'}: ${it.tables.map(t => '`' + md(t) + '`').join(', ')}`);
    L.push(`- ${tr ? 'Doğrudan okuyan dosyalar' : 'Read directly by'}: ${[...it.readers].map(F).join(', ') || '—'}`);
    if (it.indirect.size) L.push(`- ${tr ? 'Dolaylı etkilenen' : 'Indirectly affected'}: ${[...it.indirect].sort((a, b) => a[1] - b[1]).slice(0, 40).map(([i, d]) => `${F(i)} (${d}${tr ? '. halka' : ''})`).join(', ')}`);
    for (const [g, e] of it.powerbi) L.push(`- Power BI · ${md(g)}: ${e.measures.size} ${tr ? 'ölçü' : 'measures'}${e.pages.size ? `; ${tr ? 'sayfalar' : 'pages'}: ${[...e.pages].map(([p, v]) => `${md(p)} (${[...v].slice(0, 6).map(md).join(', ')})`).join('; ')}` : ''}`);
    L.push('');
  }
  L.push(tr ? '_Sorgu Haritası: tablo ve sütun bağları SQL metninden okunur; veri çalıştırılmaz._' : '_Query Map: links are read from the SQL text; no data is run._');
  return L.join('\n');
}
