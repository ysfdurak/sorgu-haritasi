// Sorgu Haritası: ayrıştırılmış sorgudan harita (düğüm + kenar), ad çözümleme ve sütun kökeni üretir.
// Düğüm türleri: table (kaynak tablo), cte, derived (alt sorgu), func (tablo fonksiyonu), values,
// result (ifadenin sonucu), target (INSERT/CTAS/SELECT INTO/UPDATE hedefi), view.
// Her düğümün sütunları vardır; her sütun "deps" ile bir önceki adımdaki sütunlara bağlanır.
// Kaynak tablo sütunları zincirin yapraklarıdır.
import { TR_FOLD, trFold } from './fold.js';
import { parse, children, subqueries } from './parser.js';
import { detectDialect } from './lexer.js';

export const AGG = new Set('BIT_AND BIT_OR BIT_XOR STD VARIANCE ST_UNION ST_COLLECT_AGG ST_EXTENT ST_MEMUNION PRODUCT QUANTILE MAX_BY MIN_BY ARG_MAX ARG_MIN ENVELOPEAGGREGATE UNIONAGGREGATE COLLECTIONAGGREGATE CONVEXHULLAGGREGATE ST_COLLECT ST_UNION_AGG SUM COUNT AVG MIN MAX COUNT_BIG STDEV STDEVP VAR VARP STRING_AGG GROUP_CONCAT LISTAGG ARRAY_AGG MEDIAN PERCENTILE_CONT PERCENTILE_DISC ANY_VALUE BOOL_AND BOOL_OR EVERY APPROX_COUNT_DISTINCT CHECKSUM_AGG GROUPING GROUPING_ID STDDEV STDDEV_POP STDDEV_SAMP VARIANCE VAR_POP VAR_SAMP JSON_AGG JSONB_AGG JSON_ARRAYAGG JSON_OBJECTAGG BIT_AND BIT_OR XMLAGG MODE COUNTIF LOGICAL_AND LOGICAL_OR APPROX_QUANTILES CORR COVAR_POP COVAR_SAMP REGR_SLOPE REGR_INTERCEPT REGR_R2 REGR_COUNT REGR_AVGX REGR_AVGY REGR_SXX REGR_SYY REGR_SXY COUNT_IF AVG_IF SUM_IF MIN_BY MAX_BY ARG_MIN ARG_MAX APPROX_TOP_COUNT APPROX_TOP_SUM APPROX_TOP_K APPROX_PERCENTILE APPROX_COUNT APPROX_SUM APPROX_RANK PERCENTILE PERCENTILE_APPROX ARRAY_CONCAT_AGG ARRAY_UNION_AGG ARRAY_UNIQUE_AGG OBJECT_AGG JSON_OBJECT_AGG JSONB_OBJECT_AGG JSON_GROUP_ARRAY JSON_GROUP_OBJECT MAP_AGG RANGE_AGG COLLECT COLLECT_LIST COLLECT_SET FIRST LAST ARBITRARY MEASURE BOOLOR_AGG BOOLAND_AGG BITOR_AGG BITAND_AGG BITXOR_AGG BIT_XOR SKEWNESS KURTOSIS SKEW STATS_MODE WM_CONCAT HLL HLL_ACCUMULATE'.split(' '));
// Adından toplama işlevi olduğu anlaşılan, listede olmayan işlevler (eklenti ve kullanıcı işlevleri): benim_agg, approx_…, tdigest_…
export const aggLike = u => AGG.has(u) || /^STATS_|^REGR_/.test(u) || /_(?:AGG(?:REGATE)?|UNION)$|^(APPROX_|HLL_|TDIGEST|COLLECT_|REGR_)|^(?:SUM|COUNT|AVG|MIN|MAX|ANY|ANYLAST|ANYHEAVY|ARGMIN|ARGMAX|UNIQ\w*|GROUPARRAY\w*|QUANTILES?\w*|TOPK)(?:IF|SIMPLESTATE|STATE|MERGE|ORNULL|DISTINCT)+$|^(?:UNIQ|UNIQEXACT|UNIQCOMBINED|GROUPARRAY|GROUPUNIQARRAY|ARGMIN|ARGMAX|ANYLAST)$/.test(u); // son satır ClickHouse

const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
// Şema kaydı gerçekten bu nesnenin mi? satis.Urun ile web.Urun yalnız son adıyla eşleşir ama ayrı nesnelerdir
const sameObject = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
const KINDS_WITH_COLS = new Set(['cte', 'derived', 'result', 'target', 'view', 'values']);

export function snippet(sql, e, max = 160) {
  if (!e || e.s == null) return '';
  const t = sql.slice(e.s, e.end).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// Gezgin: ifade ağacındaki sütun başvurularını ve alt sorguları sırayla verir
export function walk(e, fn) {
  if (!e) return;
  // Kendi yığınıyla: 1.200 halkalı a OR b OR c… tarayıcı işçisinin çağrı yığınını taşırıyordu (Node'un yığını daha büyük, testte görünmüyordu)
  const y = [e];
  while (y.length) { const x = y.pop(); if (!x || fn(x) === false) continue; const c = [...children(x)]; for (let i = c.length - 1; i >= 0; i--) y.push(c[i]); }
}

export function analyze(sql, opts = {}) {
  const det = detectDialect(sql);
  const dialect = opts.dialect && opts.dialect !== 'auto' ? opts.dialect : det.dialect;
  const parsed = parse(sql, dialect);
  const schema = new Schema();
  if (opts.schema && opts.schema.trim()) schema.addText(opts.schema, dialect);
  for (const st of parsed.statements) if (st.kind === 'create_table' && st.defs && !st.defs.benzer && st.target) { schema.add(st.target.parts, st.defs, 'script', st.meta, st.keys, st.s); for (const m of sql.slice(st.s, st.end).matchAll(IC_DIZIN)) schema.dizin(st.target.name, yalin(m[1])); }
  for (const d of dizinOku(sql)) schema.dizin(...d);
  const A = new Analyzer(sql, parsed, schema, dialect);
  A.run();
  // 0.4.0: kurallar için sütun türü / NULL olabilirlik sorgusu. Doğrudan geçen sütunlarda (CTE, alt sorgu) kaynağa kadar izlenir.
  const baseOf = (key, guard = 0) => {
    const c = A.cols.get(key); if (!c || guard > 20) return null;
    const n = A.nodes.get(c.node);
    if (n && n.kind === 'table') return { c, n };
    if (c.kind === 'direct' && c.deps && c.deps.length === 1) return baseOf(c.deps[0].key, guard + 1);
    return null;
  };
  const metaOf = (expr) => {
    if (!expr || expr.k !== 'col' || !expr.ref || !expr.ref.keys || expr.ref.keys.length !== 1) return null;
    const b = baseOf(expr.ref.keys[0]); if (!b || !b.n.schemaTypes) return null;
    return b.n.schemaTypes.get(low(b.c.name)) || null;
  };
  const colType = (expr) => { const m = metaOf(expr); return m && m.type ? m.type : null; };
  const colNullable = (expr) => { const m = metaOf(expr); return m && m.notNull !== null ? !m.notNull : null; };
  const colKeysOf = (expr) => { // sütunun ait olduğu tablonun anahtarları ve tablo düğümü
    if (!expr || expr.k !== 'col' || !expr.ref || !expr.ref.keys || expr.ref.keys.length !== 1) return null;
    const b = baseOf(expr.ref.keys[0]); return b && b.n.schemaKeys ? { node: b.n.id, col: low(b.c.name), keys: b.n.schemaKeys } : null;
  };
  const dizinli = (expr, fn) => { // sütun bir dizinin ya da anahtarın ilk sütunu mu (bilinmiyorsa hayır)
    if (!expr || expr.k !== 'col' || !expr.ref || !expr.ref.keys || expr.ref.keys.length !== 1) return false;
    const b = baseOf(expr.ref.keys[0]); if (!b) return false; const c = low(b.c.name), d = schema.diz && schema.diz.get(low(b.n.name).split('.').pop());
    if (fn) return !!(d && d.has(`${low(fn)}(${c})`)); return !!(d && d.has(c)) || !!(b.n.schemaKeys && b.n.schemaKeys.some(k => k.cols[0] === c));
  };
  const tableOf = parts => schema.lookup(parts) || null;
  const hasTypes = [...schema.full.values()].some(e => e.types && [...e.types.values()].some(t => t.type || t.notNull !== null));
  return {
    dialect, tahmin: !(opts.dialect && opts.dialect !== 'auto') || !!opts.tahmin, projeTsql: !!opts.projeTsql, detected: det || (opts.tahmin ? detectDialect(sql) : det), sql, colType: hasTypes ? colType : null, colNullable: hasTypes ? colNullable : null, colKeysOf, dizinli, tableOf,
    statements: A.stmts, nodes: A.nodes, cols: A.cols, edges: A.edges, blocks: A.blocks,
    condUses: A.condUses, unusedCtes: A.unusedCtes, unionDistinct: A.unionDistinct, setOrders: A.setOrders, setOps: A.setOps, ambiguous: A.ambiguous, issues: [...parsed.issues, ...A.issues], assumed: A.assumed, schema: schema.summary(), parsed
  };
}

// --- şema ---
// lower(eposta) AS eposta … GROUP BY lower(eposta): GROUP BY'daki eposta takma ad değil, tablonun sütunudur
const kendiAdi = (e, ln) => { let var_ = false; const gez = x => { if (var_ || !x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(gez); if (x.k === 'col') { if (low(x.parts[x.parts.length - 1]) === ln) var_ = true; return; } if (x.type === 'select' || x.body) return; for (const k in x) if (k !== 'ref') gez(x[k]); }; if (e && e.k !== 'col') gez(e); return var_; };
// Şemalı niteleyicinin (satis.siparis) gösterdiği takma adsız kaynak: tam ad, yoksa bir yanda yazılmamış veritabanı adıyla tek eşleşen
const semaliKaynak = (srcs, full) => { const aday = srcs.filter(s => !s.alias && s.fullL && s.fullL.includes('.')); const tam = aday.find(s => s.fullL === full); if (tam) return tam; const u = aday.filter(s => s.fullL.endsWith('.' + full) || full.endsWith('.' + s.fullL)); return u.length === 1 ? u[0] : null; };
const SATIR_ADI = new Set(['postgres', 'bigquery', 'databricks']); // tablo adı ifade içinde satır değeri olan lehçeler
// LEFT SEMI / ANTI JOIN'in sağındaki tablo yalnız o birleşimin ON koşulunda görünür; SELECT ve WHERE onu görmez
const gorunen = (sc, join) => sc && sc.sources.some(s => s.yari && !(join && join.right.includes(s))) ? Object.create(sc, { sources: { value: sc.sources.filter(s => !s.yari || (join && join.right.includes(s))) } }) : sc;
export const semaOkuma = { n: 0 }; // şema metni kaç kez baştan okundu (klasör taramasının hız denetimi)
// Dizinlerin ilk sütunu: CREATE INDEX … ON t (a, b), ALTER TABLE t ADD PRIMARY KEY (a), tablo içinde INDEX ix (a). İfade dizini (LOWER(ad)) sayılmaz
const ADP = '(?:\\[[^\\]]+\\]|"[^"]+"|`[^`]+`|[\\p{L}_#][\\p{L}\\p{N}_$#]*)', ADZ = `${ADP}(?:\\s*\\.\\s*${ADP})*`;
const DIZIN = new RegExp(`\\bCREATE\\s+(?:UNIQUE\\s+)?(?:(?:NON)?CLUSTERED\\s+)?INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:${ADZ}\\s+)?ON\\s+(?:ONLY\\s+)?(${ADZ})\\s*(?:USING\\s+\\w+\\s*)?\\(\\s*(${ADP})\\s*(?=[,)]|ASC\\b|DESC\\b|NULLS\\b|COLLATE\\b|\\w+_ops\\b|\\(\\s*\\d)`, 'giu');
const IFADE_DIZIN = new RegExp(`\\bCREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:${ADZ}\\s+)?ON\\s+(?:ONLY\\s+)?(${ADZ})\\s*(?:USING\\s+\\w+\\s*)?\\(\\s*\\(?\\s*(\\w+)\\s*\\(\\s*(${ADP})(?:::\\w+)?\\s*\\)`, 'giu');
const ANAHTAR_EKLE = new RegExp(`\\bALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?(${ADZ})\\s+(?:WITH\\s+(?:NO)?CHECK\\s+)?ADD\\s+(?:CONSTRAINT\\s+${ADP}\\s+)?(?:PRIMARY\\s+KEY|UNIQUE|INDEX|KEY)\\s*(?:(?:NON)?CLUSTERED\\s*)?(?:${ADP}\\s*)?\\(\\s*(${ADP})`, 'giu');
const IC_DIZIN = new RegExp(`[,(]\\s*(?:UNIQUE\\s+)?(?:INDEX|KEY)\\s+(?:${ADP}\\s+)?(?:UNIQUE\\s+)?(?:(?:NON)?CLUSTERED\\s*)?\\(\\s*(${ADP})`, 'giu');
const yalin = x => x.replace(/[\[\]"`\s]/g, '');
export const dizinOku = text => { if (!/\b(?:INDEX|KEY|UNIQUE)\b/i.test(text)) return []; const t = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  return [...t.matchAll(DIZIN), ...t.matchAll(ANAHTAR_EKLE)].map(m => [yalin(m[1]), yalin(m[2])]).concat([...t.matchAll(IFADE_DIZIN)].map(m => [yalin(m[1]), `${m[2]}(${yalin(m[3])})`])); };
class Schema {
  dizin(ad, sutun) { const k = low(ad).split('.').pop(); if (!this.diz) this.diz = new Map(); if (!this.diz.has(k)) this.diz.set(k, new Set()); this.diz.get(k).add(low(sutun)); }
  constructor() { this.full = new Map(); this.last = new Map(); this.adas = new Map(); this.count = 0; }
  add(parts, columns, from, meta, keys, yer) {
    const clean = parts.filter(Boolean);
    const full = low(clean.join('.')), last = low(clean[clean.length - 1]);
    // 0.4.0: sütun türü, NULL olabilirlik ve anahtarlar (CREATE TABLE ya da INFORMATION_SCHEMA'dan)
    const types = new Map();
    for (const m of meta || []) types.set(low(m.name), { type: m.type || null, notNull: m.notNull === undefined ? null : !!m.notNull });
    const entry = { name: clean.join('.'), columns: [...new Set(columns)], from, types, keys: (keys || []).map(k => ({ ...k, orig: k.cols, cols: k.cols.map(low) })) };
    // Aynı betikte DROP + CREATE ile başka sütunlarla yeniden kurulan tablo: sorgu, kendisinden önceki son tanımı görür
    if (yer != null) { const o = this.full.get(full); entry.yer = yer; if (o && o.yer != null) entry.onceki = o; }
    this.full.set(full, entry);
    const l = this.last.get(last); this.last.set(last, l && l !== entry ? 'ambiguous' : entry); if (!this.adas.has(last)) this.adas.set(last, new Set()); this.adas.get(last).add(entry); // aynı adlı tablolar (başka şemalarda)
    this.count++;
  }
  lookup(parts, yer) {
    let e = this.bul(parts);
    if (e && e.onceki && yer != null) while (e.yer > yer && e.onceki) e = e.onceki;
    return e;
  }
  bul(parts) {
    const clean = parts.filter(Boolean);
    for (let k = 0; k < clean.length; k++) { const e = this.full.get(low(clean.slice(k).join('.'))); if (e) return e; }
    const l = this.last.get(low(clean[clean.length - 1]));
    return l && l !== 'ambiguous' ? l : null;
  }
  // Proje taramasında aynı şema her dosyada yeniden okunmaz: son metnin add çağrıları saklanır, tablolar her seferinde yeniden kurulur
  addText(text, dialect) {
    if (Schema.son && Schema.son.text === text && Schema.son.dialect === dialect) { for (const a of Schema.son.L) this.add(...a); for (const a of Schema.son.D) this.dizin(...a); return; }
    const L = [], D = []; this.add = (...a) => { L.push(a); Schema.prototype.add.apply(this, a); }; this.dizin = (...a) => { D.push(a); Schema.prototype.dizin.apply(this, a); };
    try { this.metniOku(text, dialect); } finally { delete this.add; delete this.dizin; }
    Schema.son = { text, dialect, L, D };
  }
  metniOku(text, dialect) {
    semaOkuma.n++;
    // MySQL, BigQuery, Databricks: çift tırnak bu lehçelerde metindir; başka bir araçtan yapıştırılan şemadaki "ad" yine addır
    if (['mysql', 'bigquery', 'databricks'].includes(dialect) && /\bTABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:\w+\.)?"|[(,]\s*"[^"\n]+"\s+[a-z]/i.test(text)) text = text.replace(/"([^"`\n]{1,128})"/g, '`$1`');
    if (/\bCREATE\s+(OR\s+REPLACE\s+)?(TEMP\w*\s+)?TABLE\b/i.test(text)) {
      for (const st of parse(text, dialect).statements) if (st.kind === 'create_table' && st.defs && !st.defs.benzer) { this.add(st.target.parts, st.defs, 'schema', st.meta, st.keys); for (const m of text.slice(st.s, st.end).matchAll(IC_DIZIN)) this.dizin(st.target.name, yalin(m[1])); }
      for (const d of dizinOku(text)) this.dizin(...d);
      return;
    }
    // INFORMATION_SCHEMA çıktısı ya da "tablo,sütun" satırları
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    // Ayraç başlık satırından seçilir (SSMS "Copy with Headers" sekme, CSV virgül/noktalı virgül); açıklamadaki virgül sütun kaydırmasın
    const h0 = lines[0] || ''; const sep = h0.includes('\t') ? /\t/ : h0.includes(';') ? /;/ : h0.includes('|') ? /\|/ : /,/;
    const split = l => l.split(sep).map(x => x.trim().replace(/^["'`\[]|["'`\]]$/g, ''));
    let ti = 0, ci = 1, si = -1, start = 0;
    const head = split(lines[0] || '').map(low);
    if (head.includes('column_name') || head.includes('sutun') || head.includes('sütun')) {
      ti = head.findIndex(h => h === 'table_name' || h === 'tablo'); ci = head.findIndex(h => h === 'column_name' || h === 'sutun' || h === 'sütun'); si = head.indexOf('table_schema'); start = 1;
    }
    // INFORMATION_SCHEMA.COLUMNS: data_type ve is_nullable sütunları varsa tür bilgisi de alınır
    const di = head.findIndex(h => h === 'data_type' || h === 'tur' || h === 'tür'), ni = head.findIndex(h => h === 'is_nullable' || h === 'bos_olabilir');
    const ki = head.findIndex(h => h === 'is_key' || h === 'anahtar' || h === 'pk' || h === 'is_primary_key'), xi = head.findIndex(h => h === 'is_indexed' || h === 'dizinli');
    const by = new Map();
    for (const l of lines.slice(start)) {
      let f = split(l), parts, col;
      if (f.length === 1 && f[0].includes('.')) { const p = f[0].split('.'); col = p.pop(); parts = p; }
      else { if (f.length <= Math.max(ti, ci)) continue; col = f[ci]; parts = si >= 0 && f[si] ? [f[si], f[ti]] : [f[ti]]; }
      if (!col || !parts.length) continue;
      const k = parts.join('.'); if (!by.has(k)) by.set(k, { parts, cols: [], meta: [] }); by.get(k).cols.push(col);
      by.get(k).meta.push({ name: col, type: di >= 0 && f[di] ? f[di].toLowerCase().replace(TR_FOLD, trFold) : null, notNull: ni >= 0 && f[ni] ? /^(no|n|hayır|hayir|false|0)$/i.test(f[ni]) : undefined });
      if (ki >= 0 && /^(yes|y|evet|true|1|pk|pri)$/i.test(f[ki] || '')) (by.get(k).key = by.get(k).key || []).push(col);
      if (xi >= 0 && /^(yes|y|evet|true|1)$/i.test(f[xi] || '')) this.dizin(k, col);
    }
    // is_key sütunları birlikte tablonun (birleşik olabilecek) birincil anahtarıdır
    for (const { parts, cols, meta, key } of by.values()) this.add(parts, cols, 'schema', meta, key ? [{ cols: key, pk: true }] : undefined);
  }
  summary() { return { tables: this.count, list: [...this.full.values()].map(e => ({ name: e.name, columns: e.columns.length, from: e.from })) }; }
}

const KARSILASTIRMA = /^(=|<>|!=|<|>|<=|>=|<=>|!<|!>|LIKE|ILIKE|RLIKE|REGEXP|IS (NOT )?DISTINCT FROM)$/i;
const ONEK = /^(p|v|l|g|i|o|io|in|out|lv|gv|pi|po|par|prm|param|var)_/i; // yordam değişkeninin alışılmış önekleri
class Analyzer {
  constructor(sql, parsed, schema, dialect) {
    this.sql = sql; this.parsed = parsed; this.schema = schema; this.d = dialect;
    this.nodes = new Map(); this.cols = new Map(); this.edges = []; this.bagDizini = new Map(); this.blocks = []; this.condUses = []; this.issues = []; this.assumed = [];
    this.stmts = []; this.produced = new Map(); this.emptied = new Set(); this.n = 0;
  }
  run() {
    for (const st of this.parsed.statements) {
      try { this.statement(st); this.markEmptied(st); }
      catch (e) { if (e && e.code === 'tooDeep') this.issues.push({ code: 'tooDeep', line: st.line }); else throw e; }
    }
    for (const g of (this.sharedUse || new Map()).values()) if (!g.refs) this.unusedCtes.push({ cte: g.cte, stmt: g.stmt });
  }
  // Önceki satırları olmayan (bu betikte kurulan ya da boşaltılan) tablolar: sütunun kaynağı yalnız betikte yazılan değerdir
  markEmptied(st) {
    const names = st.kind === 'other' && (st.keyword === 'TRUNCATE' || st.keyword === 'DROP') ? st.objects || [] : st.kind === 'delete' ? (st.target && !st.where && !(st.from || []).length ? [st.target.name] : [])
      : st.target && (['create_table', 'ctas', 'select_into'].includes(st.kind) || st.overwrite) ? [st.target.name] : [];
    for (const n of names) if (n) this.emptied.add(low(n));
  }
  // Sütun en az bir tablo sütununa bağlanıyor mu? (yalnız sabit yazılmışsa hayır)
  rooted(key, seen = new Set()) {
    if (seen.has(key)) return false; seen.add(key);
    const c = this.cols.get(key); if (!c) return false;
    return c.deps.length ? c.deps.some(d => this.rooted(d.key, seen)) : this.nodes.get(c.node).kind === 'table';
  }
  snip(e, max) { return snippet(this.sql, e, max); }

  // --- düğüm ve sütun ---
  node(stmt, kind, name, at, extra) {
    const id = `s${stmt}:${kind}:${++this.n}`;
    const n = Object.assign({ id, stmt, kind, name, line: at ? at.line : 1, s: at ? at.s : 0, end: at ? at.end : 0, cols: new Map(), order: [], unknownStars: [] }, extra);
    this.nodes.set(id, n); this.cur.nodes.push(id);
    return n;
  }
  tableNode(stmt, parts, at) {
    const name = parts.filter(Boolean).join('.');
    const key = low(name);
    const ex = this.cur.tables.get(key);
    if (ex) { ex.uses++; return ex; }
    const sch = this.schema.lookup(parts, at && at.s);
    const prod = (!(at && at.eskiHal) && this.produced.get(key)) || null;
    const n = this.node(stmt, 'table', name, at, { schema: sch ? sch.columns : null, producedBy: prod || null, uses: 1, schemaTypes: sch ? sch.types : null, schemaKeys: sch ? sch.keys : null, inUserSchema: !!(sch && sch.from === 'schema' && !prod && sameObject(low(sch.name), key)) });
    if (prod) {
      const pn = this.nodes.get(prod);
      n.temp = /^#/.test(name); n.fromStmt = pn.stmt;
      // üreten ifadenin sütunları bilinir
      n.schema = pn.order.map(k => this.cols.get(k).name).filter(x => x !== '*');
      if (pn.unknownStars.length) n.schema = null;
      // UPDATE/DELETE/MERGE/OUTPUT INTO yalnız değişen sütunları bilir; kalıcı tabloya INSERT de sütunların bir kısmını yazabilir.
      // Bunlar tablonun tam sütun listesi sayılmaz (sayılırsa sonraki ifadelerde WHERE sütunları "çözülemedi" görünüyordu).
      const partial = ['UPDATE', 'DELETE', 'MERGE', 'OUTPUT INTO'].includes(pn.op) || (['INSERT', 'COPY', 'SWITCH'].includes(pn.op) && !/^[#@]/.test(name));
      if (partial || (n.schema && n.schema.some(c => c.startsWith('(')))) n.schema = sch ? sch.columns : null; // sütun listesiz INSERT … VALUES: adlar bilinmez
    }
    this.cur.tables.set(key, n);
    return n;
  }
  addCol(node, name, spec) {
    let base = name, lname = low(name), k = 2;
    while (node.cols.has(lname)) { name = `${base}~${k++}`; lname = low(name); }
    const key = `${node.id}::${lname}`;
    const col = Object.assign({ key, node: node.id, name, kind: 'direct', deps: [] }, spec);
    node.cols.set(lname, key); node.order.push(key); this.cols.set(key, col);
    return col;
  }
  // Bir düğümün bir sütununa başvuru: yoksa (tablo, yıldız, fonksiyon) üretilir
  colOf(node, name, depthGuard = 0) {
    const l = low(name);
    if (node.cols.has(l)) return this.cols.get(node.cols.get(l));
    if (node.kind === 'table') {
      const col = this.addCol(node, name, { kind: 'base', inSchema: node.schema ? node.schema.some(c => low(c) === l) : null });
      if (node.producedBy) {
        const pn = this.nodes.get(node.producedBy);
        if (pn && depthGuard < 30) { const pc = pn.cols.has(l) ? this.cols.get(pn.cols.get(l)) : (pn.unknownStars.length ? this.colOf(pn, name, depthGuard + 1) : null); 
          // Var olan kalıcı tabloya sabit yazıldıysa (INSERT … VALUES, UPDATE … SET x = NULL) öteki satırlar durur: köken tablonun kendi sütunudur (sorgu-haritasi-2-02)
          const own = pc && !/^[#@]/.test(node.name) && !this.emptied.has(low(node.name)) && ['INSERT', 'COPY', 'SWITCH', 'UPDATE', 'MERGE', 'OUTPUT INTO'].includes(pn.op) && !this.rooted(pc.key);
          if (pc && !own) { col.kind = 'stage'; col.deps.push({ key: pc.key }); } }
      }
      return col;
    }
    if (node.unknownStars.length && depthGuard < 30) {
      const deps = [];
      for (const src of node.unknownStars) { const c = this.srcCol(src, name, depthGuard + 1); if (c) deps.push({ key: c.key, inferred: true, ambiguous: node.unknownStars.length > 1 }); }
      return this.addCol(node, name, { kind: 'star', deps, inferred: true });
    }
    if (node.kind === 'func' || node.kind === 'pivot') {
      return this.addCol(node, name, { kind: node.kind === 'pivot' ? 'pivot' : 'func', deps: (node.argDeps || []).map(k => ({ key: k, inferred: true })), inferred: true });
    }
    return this.addCol(node, name, { kind: 'missing', missing: true });
  }
  srcCol(src, name, g = 0) { return this.colOf(src.node, name, g); }
  edge(from, to, kind, label, cond, at) {
    // Kendine bağ yalnız özyinelemeli CTE'de anlamlıdır (JOIN agac g ON g.id = c.ust_id): koşulu haritada ve belgede görünür
    if (!from || !to || (from === to && kind !== 'cte')) return;
    const anahtar = from + '\0' + to, ex = this.bagDizini.get(anahtar); // binlerce ifadelik betikte her bağ için bütün bağları taramak saniyeler alıyordu
    if (ex) { ex.count++; if (label && !ex.labels.includes(label)) ex.labels.push(label); if (cond) ex.conds.push(cond); return; }
    const bag = { stmt: this.cur.index, from, to, kind, labels: label ? [label] : [], conds: cond ? [cond] : [], line: at ? at.line : null, count: 1 }; this.edges.push(bag); this.bagDizini.set(anahtar, bag);
  }

  // --- ifade ---
  statement(st) {
    const info = { index: st.index, kind: st.kind, line: st.line, s: st.s, end: st.end, keyword: st.keyword, target: st.target ? st.target.name : null, ...(st.islem ? { islem: st.islem } : {}), ...(st.actions ? { actions: st.actions } : {}), ...(st.deleteBySource ? { deleteBySource: true, sourceFiltered: st.sourceFiltered } : {}), ...(st.dynamic ? { dynamic: true } : {}), ...(st.assembled ? { assembled: st.assembled } : {}), ...(st.cursor ? { cursor: true } : {}), ...(st.objects ? { objects: st.objects } : {}), nodes: [], tables: new Map(), result: null };
    this.cur = info; this.stmts.push(info); this.agac = st;
    const env = { ctes: new Map(), parent: null };
    if (st.withCtes) { const b0 = this.blocks.length; this.ctes(st.withCtes, env, st.index); if (st.onCtes) for (const b of this.blocks.slice(b0)) b.ikinci = true; /* aynı adımlar asıl ifadede de çözülür; uyarı orada */ }
    switch (st.kind) {
      case 'select': case 'select_into': {
        if (!st.query) break;
        const into = st.query.into;
        const out = into ? this.node(st.index, 'target', into.name, into, { op: 'SELECT INTO' }) : this.node(st.index, 'result', null, st);
        this.query(st.query, env, out, null, into ? 'insert' : 'top');
        if (into) this.produced.set(low(into.name), out.id);
        info.result = out.id;
        break;
      }
      case 'insert': case 'view': case 'ctas': {
        if (!st.target) break;
        const kind = st.kind === 'view' ? 'view' : 'target';
        const out = this.node(st.index, kind, st.target.name, st.target, { op: st.islem ? st.islem : st.kind === 'insert' ? 'INSERT' : st.kind === 'ctas' ? 'CREATE TABLE AS' : 'VIEW' });
        // Sütun listesiz INSERT: hedefin şeması biliniyorsa (CREATE TABLE, DECLARE @t TABLE, yapıştırılan şema) sütunlar sırayla eşlenir
        const tsch = st.kind === 'insert' && !st.columns ? this.schema.lookup(st.target.parts || [st.target.name], st.target.s) : null;
        const names = st.columns || (tsch ? tsch.columns : null);
        if (st.query) this.query(st.query, env, out, null, st.kind === 'view' ? 'view' : 'insert', names);
        else if (st.execProc) {
          // INSERT … EXEC yordam: satırlar yordamdan gelir; sütun listesi yazıldıysa çıktı sütunları bilinir
          const fn = this.node(st.index, 'func', st.execProc.name, st.execProc, { argDeps: [], proc: true });
          this.edge(fn.id, out.id, 'func', 'EXEC', null, st);
          for (const c of st.columns || []) { const fc = this.addCol(fn, c, { kind: 'func', deps: [], inferred: true }); this.addCol(out, c, { kind: 'direct', deps: [{ key: fc.key, inferred: true }] }); }
          if (!st.columns) fn.unknownStars = fn.unknownStars || [];
        }
        // Kaynağı okunamayan INSERT (EXEC ile gelen satırlar) tablonun sütunlarını bilmez: CREATE TABLE'dan bilinenlerin yerine geçmez
        if (st.kind !== 'insert' || st.query || st.execProc) this.produced.set(low(st.target.name), out.id);
        info.result = out.id;
        break;
      }
      case 'update': case 'delete': case 'merge': this.dml(st, env); break;
      case 'create_table': info.defs = st.defs ? st.defs.length : 0; break;
      default: break;
    }
    // OUTPUT … INTO kayıt_tablosu: DML'in değiştirdiği satırlar ikinci bir tabloya yazılır
    if (st.outputInto && info.result) {
      const lg = this.node(st.index, 'target', st.outputInto.name, st.outputInto, { op: 'OUTPUT INTO' });
      this.edge(info.result, lg.id, 'target', 'OUTPUT INTO', null, st);
      this.produced.set(low(st.outputInto.name), lg.id);
    }
    // Birden çok eklemenin paylaştığı CTE birinde kullanılmayabilir: hiçbirinde kullanılmıyorsa ilkinde söylenir
    if (env.own) for (const c of env.own) { if (st.onCtes) continue; /* asıl ifadede söylenir */ if (st.sharedCtes) { const o = this.sharedUse || (this.sharedUse = new Map()); const g = o.get(c.def) || { cte: c, stmt: st.index, refs: 0 }; g.refs += c.refs; o.set(c.def, g); } else if (!c.refs) this.unusedCtes.push({ cte: c, stmt: st.index }); }
    info.nodeCount = info.nodes.length;
    delete info.tables;
  }

  ctes(list, env, stmt) {
    for (const c of list) {
      const n = this.node(stmt, 'cte', c.name, c, { recursive: c.recursive });
      const info = { name: c.name, node: n, refs: 0, def: c, dis: env.ctes.get(low(c.name)) };
      env.ctes.set(low(c.name), info);
      (env.own = env.own || []).push(info);
      info.analyzing = true;
      if (c.query) this.query(c.query, env, n, null, 'cte', c.columns);
      info.analyzing = false;
    }
  }

  // Bir sorgu ifadesi (WITH + gövde + ORDER BY) → consumer düğümüne yazar
  query(q, env, consumer, outerScope, role, names) {
    const inner = { ctes: new Map(env.ctes), parent: env };
    if (q.ctes && q.ctes.length) {
      for (const c of q.ctes) {
        const n = this.node(this.cur.index, 'cte', c.name, c, { recursive: c.recursive });
        const info = { name: c.name, node: n, refs: 0, def: c, dis: env.ctes.get(low(c.name)) };
        inner.ctes.set(low(c.name), info);
        inner.own = inner.own || []; inner.own.push(info);
        info.analyzing = true;
        if (c.query) this.query(c.query, inner, n, outerScope, 'cte', c.columns);
        info.analyzing = false;
      }
    }
    if (!q.body) return [];
    const res = this.setExpr(q.body, inner, consumer, outerScope, role, names, q);
    if (inner.own) for (const c of inner.own) if (!c.refs) this.unusedCtes.push({ cte: c, stmt: this.cur.index });
    return res;
  }
  get unusedCtes() { return this._unused || (this._unused = []); }

  setKolu(body, env, consumer, outerScope, role, q, names) {
    const before = (this._tmp && this._tmp.real === consumer ? this._tmp : consumer).order.slice();
    const filterOp = body.op !== 'UNION' ? body.op : null;
    const prevOp = this.branchOp; this.branchOp = filterOp || prevOp;
    const rightSpecs = this.specsOnly(() => this.setExpr(body.right, env, consumer, outerScope, role, null, null, 2), consumer, body);
    this.branchOp = prevOp;
    this.setOps.push({ stmt: this.cur.index, node: consumer.id, op: body.op, all: body.all, at: body.opAt, line: body.line, widths: this.widths(body, before.length, rightSpecs) });
    // sağ dalın sütunları konum olarak sol dalın sütunlarına eklenir
    // BY NAME / CORRESPONDING: sıra değil ad eşleşir. Yalnız sağda olan sütun sona eklenir (BigQuery: LEFT eklemez, INNER ortak olmayanı iki yandan da atar, ON/BY listesi yalnız yazılanları o sırayla döndürür)
    const adi = c => low(c.asilAd || c.name), sol = body.byName ? new Map(before.map(k => [adi(this.cols.get(k)), k])) : null, tmp = this._tmp && this._tmp.real === consumer ? this._tmp : consumer;
    if (sol && (body.liste || body.yan === 'INNER') && !sol.has('*') && !rightSpecs.some(sp => adi(sp) === '*')) {
      const sag = new Set(rightSpecs.map(adi)), L = body.liste && body.liste.map(low), kalan = (L ? L.filter(a => sol.has(a)) : [...sol.keys()]).filter(a => body.yan !== 'INNER' || sag.has(a)).map(a => sol.get(a));
      if (L) for (let i = rightSpecs.length - 1; i >= 0; i--) if (!L.includes(adi(rightSpecs[i]))) rightSpecs.splice(i, 1);
      if (kalan.length) { const eski = new Set(before), dur = new Set(kalan); for (const k of before) if (!dur.has(k)) { for (const [a, v] of tmp.cols) if (v === k) tmp.cols.delete(a); this.cols.delete(k); sol.forEach((v, a) => v === k && sol.delete(a)); } tmp.order.splice(0, tmp.order.length, ...tmp.order.filter(k => !eski.has(k)), ...kalan); }
    }
    rightSpecs.forEach((sp, i) => {
      let key = sol ? sol.get(adi(sp)) || sol.get('*') : before[i];
      if (sol && !key && !filterOp && !/^(INNER|LEFT)$/.test(body.yan || '')) { const { key: _k, node: _n, ...yeni } = sp; yeni.asilAd = sp.asilAd || sp.name; yeni.name = names && names[tmp.order.length] || sp.name; this.writeSpec(consumer, yeni); return; }
      if (!key) return; const col = this.cols.get(key);
      // Çıkan değer yalnız birinci koldan gelir; ikinci kol hangi satırların kalacağını belirler
      if (filterOp) { for (const d of sp.deps) this.condUses.push({ key: d.key, node: consumer.id, role: filterOp, line: body.line, stmt: this.cur.index }); col.union = body.op + (body.all ? ' ALL' : ''); return; }
      col.deps.push(...sp.deps); if (col.kind !== sp.kind) col.kind = 'calc'; (col.branchExprs = col.branchExprs || []).push(sp.expr || ''); col.union = body.op + (body.all ? ' ALL' : '');
    });
    if (q) this.orderAndLimit(q, null, consumer, role);
    if (body.op === 'UNION' && !body.all) this.unionDistinct.push({ node: consumer.id, line: body.line, s: body.opAt.s, stmt: this.cur.index });
  }
  setExpr(body, env, consumer, outerScope, role, names, q, branch = 0) {
    if (body.type === 'query') return this.query(body, env, consumer, outerScope, role, names);
    if (body.type === 'set') {
      // Zincir soldan iç içe ağaçtır; kol kol dönülür, iç içe çağrılmaz (binlerce kollu UNION ALL yığını taşırıyordu)
      const kollar = []; let ilk = body; while (ilk.type === 'set') { kollar.push(ilk); ilk = ilk.left; }
      const left = this.setExpr(ilk, env, consumer, outerScope, role, names, null, 1);
      while (kollar.length) this.setKolu(kollar.pop(), env, consumer, outerScope, role, kollar.length ? null : q, names);
      return left;
    }
    if (body.type === 'values') {
      const width = body.rows[0] ? body.rows[0].length : 0;
      // LATERAL / APPLY (VALUES (…, s.tutar), (…, s.kdv)): her satırın i. değeri i. sütunun kaynağıdır
      const inner = outerScope || { sources: [], parent: null, outAliases: new Map(), block: null, env };
      for (let i = 0; i < width; i++) {
        const deps = [], parts = new Set(); // Set: 50 bin satırlık VALUES 15 sn sürüyordu
        for (const row of body.rows) {
          const e = row[i]; if (!e) continue;
          if (outerScope) this.refs(e, inner, 'SELECT', consumer, deps);
          else walk(e, x => { if (subqueries(x).length) { this.refs(x, inner, 'SELECT', consumer, deps); return false; } }); // INSERT … VALUES ((SELECT …))
          const tx = this.snip(e, 60); if (tx) parts.add(tx);
        }
        const uniq = [...new Map(deps.map(d => [d.key, d])).values()];
        const only = body.rows.length === 1 && body.rows[0][i];
        this.writeSpec(consumer, { name: names && names[i] || `column${i + 1}`, kind: !uniq.length ? 'const' : only ? classify(only) : 'calc', deps: uniq, expr: uniq.length ? [...parts].join(', ').slice(0, 240) : '' });
      }
      return [];
    }
    if (body.type === 'select') {
      const scope = this.select(body, env, consumer, outerScope, role, names, branch, q);
      if (q) this.orderAndLimit(q, scope, consumer, role);
      return scope;
    }
    return [];
  }
  get setOps() { return this._sop || (this._sop = []); }
  // Küme işleminin iki kolundaki sütun sayısı; yıldız varsa bilinmez (null)
  widths(body, l, right) {
    const star = b => !b ? true : b.type === 'set' ? star(b.left) || star(b.right) : b.type === 'query' ? star(b.body) : b.type === 'values' ? false : !b.items || !b.items.length || b.items.some(it => it.star ? !this.tamAcilan.has(it) : it.assignVar);
    return body.byName || star(body.left) || star(body.right) ? null : [l, right.length];
  }
  get ambiguous() { return this._amb || (this._amb = []); }
  get unionDistinct() { return this._ud || (this._ud = []); }
  // sağ dalı ayrı bir geçici düğüme yazıp tanımları geri döndürür
  specsOnly(fn, consumer, body) {
    const tmp = { id: consumer.id, stmt: consumer.stmt, kind: consumer.kind, cols: new Map(), order: [], unknownStars: [], tmp: true, real: consumer };
    const prev = this._tmp; this._tmp = tmp; fn.call(this); this._tmp = prev;
    const out = tmp.order.map(k => { const c = this.cols.get(k); this.cols.delete(k); return c; });
    return out;
  }
  writeSpec(consumer, spec) {
    const target = this._tmp && this._tmp.real === consumer ? this._tmp : consumer;
    if (spec.star) { target.unknownStars.push(...spec.sources); if (target !== consumer) consumer.unknownStars.push(...spec.sources); }
    const col = target.tmp ? this.addColTmp(target, spec.name, spec) : this.addCol(target, spec.name, spec);
    return col;
  }
  addColTmp(node, name, spec) {
    const key = `${node.id}::tmp${++this.n}`;
    const col = Object.assign({ key, node: node.id, name, kind: 'direct', deps: [] }, spec);
    node.order.push(key); this.cols.set(key, col); return col;
  }
  orderAndLimit(q, scope, consumer, role) {
    const block = scope && scope.block;
    if (block) { block.orderBy = q.orderBy; block.limit = q.limit; }
    if (q.orderBy && q.orderBy.length && scope) for (const o of q.orderBy) {
      // ORDER BY tutar: seçilen s.tutar'ın çıktı adıdır (AS yazılmasa da). Yalnız çıplak adda: ORDER BY tutar + 1 PostgreSQL'de belirsizdir; SQLite çıplak adda da hata verir.
      this.ciktiAdi = this.d !== 'sqlite' && o.e && o.e.k === 'col' && o.e.parts.length === 1;
      this.refs(o.e, scope, 'ORDER BY', consumer);
      this.ciktiAdi = false;
    }
    if (!block && (q.orderBy.length || q.limit)) this.setOrders.push({ node: consumer.id, orderBy: q.orderBy, limit: q.limit, role, set: !!(q.body && q.body.type === 'set') });
  }
  get setOrders() { return this._so || (this._so = []); }

  // --- SELECT bloğu ---
  select(sel, env, consumer, outerScope, role, names, branch, q) {
    const consumerReal = consumer;
    const scope = { sources: [], parent: outerScope, outAliases: new Map(), block: null, env };
    const block = { id: `b${this.blocks.length}`, stmt: this.cur.index, sel, scope, consumer: consumerReal.id, role, branch, joins: [], fromGroups: [], line: sel.line, s: sel.s, end: sel.end, orderBy: [], limit: null, hasAgg: false };
    scope.block = block; this.blocks.push(block);
    const label0 = branch ? (branch === 2 && this.branchOp ? `${branch}. dal · ${this.branchOp}` : `${branch}. dal`) : null;
    for (const item of sel.from) {
      const group = this.from(item, scope, env, consumerReal, 'FROM', label0, block);
      block.fromGroups.push(group);
    }
    // join koşulları
    for (const j of block.joins) {
      this.curJoin = j;
      if (j.on) this.refs(j.on, scope, 'JOIN', consumerReal);
      this.curJoin = null;
      if (j.using) for (const c of j.using) { for (const s of [...j.left, ...j.right]) { if (!s.known || s.colNames.has(low(c))) this.markUse(s, c, 'JOIN', consumerReal); } }
    }
    // seçilen sütunlar
    const specs = [];
    let unnamed = 0;
    sel.items.forEach((it, idx) => {
      if (it.assignVar) { this.refs(it.expr, scope, 'SELECT', consumerReal); return; }
      if (it.star) { specs.push(...this.expandStar(it, scope)); return; }
      const deps = [];
      const sub = [];
      this.refs(it.expr, scope, 'SELECT', consumerReal, deps, sub);
      const kind = classify(it.expr);
      if (kind === 'agg') block.hasAgg = true;
      const adli = it.expr.k === 'col' || (it.expr.k === 'param' && it.expr.degisken); // yordam değişkeni: çıktı sütunu onun adını taşır
      let name = it.alias || (adli ? it.expr.parts[it.expr.parts.length - 1] : (it.expr.pseudo || null));
      if (!name) { unnamed++; name = `(adsız ${unnamed})`; }
      const asilAd = name; if (names && names[specs.length]) name = names[specs.length];
      specs.push({ name, asilAd, kind, deps, expr: this.snip(it.expr, 240), line: it.line, unnamed: !it.alias && !adli && !it.expr.pseudo });
      if (it.alias) scope.outAliases.set(low(it.alias), it.expr);
      else if (it.expr.k === 'col') { const ad = low(name), once = (scope.outNames = scope.outNames || new Map()).get(ad); scope.outNames.set(ad, scope.outNames.has(ad) && once !== it.expr ? null : it.expr); }
    });
    // INSERT INTO t (a, b) SELECT * FROM kaynak: yıldızın açıldığı sütunlar biliniyorsa listedeki adları alır
    if (names && names.length === specs.length && specs.some(x => x.viaStar) && !specs.some(x => x.star)) specs.forEach((x, i) => { x.asilAd = x.asilAd || x.name; x.name = names[i]; });
    for (const sp of specs) this.writeSpec(consumer, sp);
    if (sel.where) this.refs(sel.where, scope, 'WHERE', consumerReal);
    if (this.d === 'oracle' && sel.where) this.plusJoins(sel.where, block, consumerReal);
    if (sel.hier) for (const h of sel.hier) this.refs(h, scope, 'CONNECT BY', consumerReal);
    for (const g of sel.groupBy) this.refs(g, scope, 'GROUP BY', consumerReal);
    if (sel.distinctOn) for (const g of sel.distinctOn) this.refs(g, scope, 'DISTINCT ON', consumerReal);
    if (sel.having) this.refs(sel.having, scope, 'HAVING', consumerReal);
    if (sel.qualify) this.refs(sel.qualify, scope, 'QUALIFY', consumerReal);
    if (sel.groupBy.length) block.hasAgg = true;
    return scope;
  }
  // Oracle (+): işaretli sütunun tablosu dış join'in boş kalabilen tarafıdır. Koşullar bloğa ayrı yazılır, kenara LEFT JOIN etiketi konur.
  plusJoins(where, block, consumer) {
    const conj = e => e && e.k === 'bin' && e.op === 'AND' ? [...conj(e.l), ...conj(e.r)] : [e];
    const by = new Map();
    for (const c of conj(where)) {
      const plus = new Set(), other = new Set();
      walk(c, x => { if (x.k === 'col' && x.ref && x.ref.src && !x.ref.outer) (x.outerPlus ? plus : other).add(x.ref.src); });
      for (const s of plus) { if (!by.has(s)) by.set(s, { conds: [], left: new Set() }); const g = by.get(s); g.conds.push(c); other.forEach(o => o !== s && g.left.add(o)); }
    }
    block.plusJoins = [...by].map(([s, g]) => ({ kind: 'LEFT', plus: true, conds: g.conds, left: [...g.left], right: [s], line: g.conds[0].line }));
    for (const j of block.plusJoins) this.edge(j.right[0].node.id, consumer.id, j.right[0].kind, 'LEFT JOIN (+)', j.conds.map(c => this.snip(c, 200)).join(' AND '), j.right[0]);
  }
  get tamAcilan() { return this._tamAcilan || (this._tamAcilan = new WeakSet()); } // sütunları tek tek bilinen yıldızlar
  expandStar(it, scope) {
    const out = this.yildiziAc(it, scope), sel = scope.block && scope.block.sel;
    if (out.length && !out.some(x => x.star) && !(sel && scope.block.joins.some(j => j.using || j.natural))) this.tamAcilan.add(it); // USING ve NATURAL ortak sütunu tek yazar
    return out;
  }
  yildiziAc(it, scope) {
    const q = it.star.q;
    let srcs = scope.sources.filter(s => !s.yari);
    if (q && q.length) {
      const ql = low(q[q.length - 1]), full = low(q.join('.'));
      const kesin = q.length > 1 ? semaliKaynak(scope.sources, full) : null;
      srcs = kesin ? [kesin] : scope.sources.filter(s => s.aliasL === ql || (!s.alias && (s.nameL === ql || s.fullL === full)));
      // BigQuery / Databricks yapı yıldızı: takma.yapi_sutunu.* (alanları şemasız bilinmez; bildirim yok)
      if (!srcs.length && q.length >= 2 && (this.d === 'bigquery' || this.d === 'databricks') && scope.sources.some(s => s.aliasL === low(q[0]) || s.nameL === low(q[0]))) return [];
      if (!srcs.length && q.length === 1 && (this.d === 'bigquery' || this.d === 'databricks') && scope.sources.some(s => !s.known || s.colNames.has(low(q[0])))) return []; // yapı sütunu.*
      if (!srcs.length) { this.issues.push({ code: 'unknownAlias', line: it.line, text: q.join('.') }); return []; }
    }
    const except = new Set((it.star.except || []).map(low));
    // Snowflake: * ILIKE 'net_%' yalnız uyan sütunları alır; * RENAME (a AS b) çıktı adını değiştirir (köken aynı kalır)
    const pat = it.star.ilike != null ? new RegExp('^' + it.star.ilike.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'is') : null;
    const has = except.has.bind(except); except.has = c => has(c) || (!!pat && !pat.test(c));
    const ren = new Map((it.star.rename || []).map(([a, b]) => [low(a), b])), outName = c => ren.get(low(c)) || c;
    const out = [];
    for (const s of srcs) {
      s.used = true; s.starUsed = true;
      if (!s.known && (s.kind === 'derived' || s.kind === 'cte') && s.node.order.length) {
        // bir kısmı bilinen ara adım: bilinen sütunlar tek tek, bilinmeyen yıldız yer tutucu olarak geçer
        for (const k of s.node.order) {
          const c = this.cols.get(k);
          if (c.name === '*') out.push({ name: '*', kind: 'star', deps: [{ key: c.key, inferred: true }], star: true, sources: s.node.unknownStars.slice(), expr: `${s.alias || s.name}.*`, line: it.line });
          else if (!except.has(low(c.name))) out.push({ name: outName(c.name), kind: 'direct', deps: [{ key: c.key }], expr: `${s.alias || s.name}.${c.name}`, line: it.line, viaStar: true });
        }
        if (srcs.length === 1) { const var_ = new Set(s.node.order.map(k => low(this.cols.get(k).name))); for (const [a, b] of it.star.rename || []) if (!var_.has(low(a))) out.push({ name: b, kind: 'direct', deps: [{ key: this.srcCol(s, a).key }], expr: `${s.alias || s.name}.${a}`, line: it.line, viaStar: true }); }
        continue;
      }
      if (s.known) {
        for (const c of s.colList) { if (except.has(low(c))) continue; const col = this.srcCol(s, c); out.push({ name: outName(c), kind: 'direct', deps: [{ key: col.key }], expr: `${s.alias || s.name}.${c}`, line: it.line, viaStar: true }); }
      } else {
        const col = this.srcCol(s, '*');
        if (srcs.length === 1) for (const [a, b] of it.star.rename || []) out.push({ name: b, kind: 'direct', deps: [{ key: this.srcCol(s, a).key }], expr: `${s.alias || s.name}.${a}`, line: it.line, viaStar: true }); // şema bilinmese de RENAME (a AS b) yazılı: b, a'dan gelir
        out.push({ name: '*', kind: 'star', deps: [{ key: col.key, inferred: true }], star: true, sources: [s], expr: `${s.alias || s.name}.*`, line: it.line });
      }
    }
    return out;
  }

  // FROM öğesi → kaynak(lar); harita kenarları burada çizilir
  from(item, scope, env, consumer, label, branchLabel, block) {
    const group = [];
    const add = (src, edgeLabel, cond) => {
      src.aliasL = low(src.alias); src.nameL = low(src.parts ? src.parts[src.parts.length - 1] : src.name); src.fullL = low(src.name);
      scope.sources.push(src); group.push(src);
      this.edge(src.node.id, consumer.id, src.kind, [branchLabel, edgeLabel].filter(Boolean).join(' · '), cond, src);
      return src;
    };
    const leaf = (it, edgeLabel, cond, lateral) => {
      if (it.type === 'join') return join(it, edgeLabel, cond);
      // BigQuery: FROM t, t.dizi AS x = CROSS JOIN UNNEST(t.dizi). İlk parça önceki bir kaynağın adıysa tablo değil o satırın dizisidir.
      if (it.type === 'table' && this.d === 'bigquery' && it.parts.length > 1 && scope.sources.some(s => (s.aliasL || s.nameL) === low(it.parts[0]))) {
        const col = { k: 'col', parts: it.parts, s: it.s, end: it.end, line: it.line };
        it = { ...it, type: 'func', name: 'UNNEST', parts: ['UNNEST'], fn: { k: 'fn', name: 'UNNEST', u: 'UNNEST', args: [col], s: it.s, end: it.end, line: it.line } };
      }
      if (it.type === 'table') {
        const parts = it.parts;
        let cte = parts.length === 1 ? env.ctes.get(low(parts[0])) : null;
        // kendine başvuru yalnız özyinelemeli (UNION'lı) CTE'de anlamlıdır; değilse aynı adlı tablodur
        if (cte && cte.analyzing && !(cte.def.query && cte.def.query.body && cte.def.query.body.type === 'set')) cte = cte.dis && !cte.dis.analyzing ? cte.dis : null; // içteki WITH x AS (SELECT … FROM x): dıştaki x CTE'si
        if (cte) {
          cte.refs++;
          const n = cte.node;
          const known = !n.unknownStars.length;
          return add({ kind: 'cte', node: n, alias: it.alias, name: it.name, parts, line: it.line, s: it.s, end: it.end, known, colNames: new Set([...n.cols.keys()]), colList: n.order.map(k => this.cols.get(k).name), hints: it.hints, srcItem: it }, edgeLabel, cond);
        }
        const n = this.tableNode(this.cur.index, parts, it);
        const known = !!n.schema;
        return add({ kind: 'table', node: n, alias: it.alias, name: it.name, parts, line: it.line, s: it.s, end: it.end, known, colNames: new Set((n.schema || []).map(low)), colList: n.schema || [], hints: it.hints, srcItem: it, tableVar: it.tableVar }, edgeLabel, cond);
      }
      if (it.type === 'subquery') {
        const n = this.node(this.cur.index, 'derived', it.alias || null, it, { lateral: lateral || it.lateral });
        this.query(it.query, env, n, lateral || it.lateral ? scope : scope.parent, 'derived', it.colAliases);
        const known = !n.unknownStars.length;
        return add({ kind: 'derived', node: n, alias: it.alias, name: it.alias || 'alt sorgu', line: it.line, s: it.s, end: it.end, known, colNames: new Set([...n.cols.keys()]), colList: n.order.map(k => this.cols.get(k).name), srcItem: it }, edgeLabel, cond);
      }
      if (it.type === 'func') {
        const n = this.node(this.cur.index, 'func', it.name, it, { argDeps: [] });
        const deps = [];
        // T-SQL tam metin araması: CONTAINSTABLE/FREETEXTTABLE(tablo, sütun|*, …) — ilk bağımsız değişken bir tablodur
        if (/^(CONTAINSTABLE|FREETEXTTABLE)$/i.test(it.fn.u) && it.fn.args[0] && it.fn.args[0].k === 'col') {
          const tn = this.tableNode(this.cur.index, it.fn.args[0].parts, it);
          this.edge(tn.id, n.id, 'func', 'FULLTEXT', null, it);
          const rest = it.fn.args.slice(2);
          for (const a of rest) this.refs(a, scope, 'FROM', consumer, deps);
          n.argDeps = deps.map(d => d.key);
          for (const c of ['KEY', 'RANK']) this.addCol(n, c, { kind: 'func', deps: [], inferred: true });
          return add({ kind: 'func', node: n, alias: it.alias, name: it.name, parts: it.parts, line: it.line, s: it.s, end: it.end, known: true, colNames: new Set(['key', 'rank']), colList: ['KEY', 'RANK'], srcItem: it }, edgeLabel, cond);
        }
        for (const a of it.fn.args) this.refs(a, scope, 'FROM', consumer, deps);
        n.argDeps = deps.map(d => d.key);
        const cols = it.colAliases || null;
        if (cols) for (const c of cols) this.addCol(n, c, { kind: 'func', deps: deps.slice(), inferred: true });
        if (it.offsetAlias) this.addCol(n, it.offsetAlias, { kind: 'const', deps: [], inferred: true });
        return add({ kind: 'func', node: n, alias: it.alias, name: it.name, parts: it.parts, line: it.line, s: it.s, end: it.end, known: !!cols, colNames: new Set((cols || []).map(low)), colList: cols || [], srcItem: it }, edgeLabel, cond);
      }
      if (it.type === 'values') {
        const n = this.node(this.cur.index, 'values', it.alias || 'VALUES', it);
        this.setExpr(it.values, env, n, scope, 'derived', it.colAliases);
        return add({ kind: 'values', node: n, alias: it.alias, name: it.alias || 'VALUES', line: it.line, s: it.s, end: it.end, known: true, colNames: new Set([...n.cols.keys()]), colList: n.order.map(k => this.cols.get(k).name), srcItem: it }, edgeLabel, cond);
      }
      if (it.type === 'pivot') {
        const n = this.node(this.cur.index, 'pivot', it.alias || it.op, it, { argDeps: [] });
        const innerScope = { sources: [], parent: scope.parent, outAliases: new Map(), block: null, env };
        const inner = this.from(it.source, innerScope, env, n, it.op, null, null);
        for (const s of inner) s.used = true;
        const sp = it.spec;
        if (!sp) {
          // dinamik PIVOT: IN (SELECT …) alt sorgusunun okuduğu tablo da bu düğümün kaynağıdır
          if (it.dyn) for (const s of this.from({ type: 'subquery', query: it.dyn, alias: null, s: it.dyn.s, end: it.dyn.end, line: it.dyn.line }, innerScope, env, n, 'IN', null, null)) s.used = true;
          for (const s of inner) n.unknownStars.push(s);
          return add({ kind: 'pivot', node: n, alias: it.alias, name: it.alias || it.op, line: it.line, s: it.s, end: it.end, known: false, colNames: new Set(), colList: [], srcItem: it }, edgeLabel, cond);
        }
        // Çıktı = kaynağın geri kalan sütunları (gruplama) + IN listesinden doğan sütunlar.
        const used = new Set(sp.forCols.map(low));
        const valName = (v) => {
          if (v.alias) return v.alias;
          const e = v.e;
          if (e.k === 'col') return e.parts[e.parts.length - 1];
          if (e.k === 'lit' || e.k === 'str' || e.k === 'num') return String(e.v ?? e.value ?? this.snip(e, 60)).replace(/^'(.*)'$/, '$1');
          return this.snip(e, 60).replace(/^'(.*)'$/, '$1');
        };
        if (it.op === 'PIVOT') {
          const aggDeps = [];
          for (const a of sp.aggs) { const d = []; this.refs(a.e, innerScope, 'PIVOT', n, d); aggDeps.push(d); walk(a.e, x => { if (x.k === 'col') used.add(low(x.parts[x.parts.length - 1])); }); }
          const forDeps = []; for (const f of sp.forCols) this.refs({ k: 'col', parts: [f], line: it.line }, innerScope, 'PIVOT', n, forDeps);
          const passthrough = inner.every(s => s.known) ? inner.flatMap(s => s.colList).filter(c => !used.has(low(c))) : null;
          if (passthrough) for (const c of passthrough) { const d = []; this.refs({ k: 'col', parts: [c], line: it.line }, innerScope, 'SELECT', n, d); this.addCol(n, c, { kind: 'direct', deps: d }); }
          else for (const s of inner) n.unknownStars.push(s);
          for (const v of sp.vals) for (let ai = 0; ai < sp.aggs.length; ai++) {
            const nm = sp.aggs.length > 1 ? `${valName(v)}_${sp.aggs[ai].alias || ai + 1}` : valName(v);
            this.addCol(n, nm, { kind: 'agg', deps: [...aggDeps[ai], ...forDeps].map(d => ({ ...d })), expr: this.snip(sp.aggs[ai].e, 120) + ' · ' + sp.forCols.join(',') + ' = ' + valName(v), line: v.line });
          }
        } else {
          const inCols = [];
          for (const v of sp.vals) { const items = v.e.k === 'row' ? v.e.items : [v.e]; for (const c of items) if (c.k === 'col') inCols.push(c.parts[c.parts.length - 1]); }
          inCols.forEach(c => used.add(low(c)));
          const valDeps = []; for (const c of inCols) this.refs({ k: 'col', parts: [c], line: it.line }, innerScope, 'UNPIVOT', n, valDeps);
          const passthrough = inner.every(s => s.known) ? inner.flatMap(s => s.colList).filter(c => !used.has(low(c))) : null;
          if (passthrough) for (const c of passthrough) { const d = []; this.refs({ k: 'col', parts: [c], line: it.line }, innerScope, 'SELECT', n, d); this.addCol(n, c, { kind: 'direct', deps: d }); }
          else for (const s of inner) n.unknownStars.push(s);
          for (const f of sp.forCols) this.addCol(n, f, { kind: 'const', deps: [], expr: 'IN (' + inCols.join(', ') + ')' });
          for (const vc of sp.valueCol) this.addCol(n, vc, { kind: 'calc', deps: valDeps.map(d => ({ ...d })), expr: 'UNPIVOT ' + inCols.join(', ') });
        }
        const known = !n.unknownStars.length;
        return add({ kind: 'pivot', node: n, alias: it.alias, name: it.alias || it.op, line: it.line, s: it.s, end: it.end, known, colNames: new Set([...n.cols.keys()]), colList: n.order.map(k => this.cols.get(k).name), srcItem: it }, edgeLabel, cond);
      }
      return null;
    };
    const sourcesOf = (it) => {
      const before = scope.sources.length; return () => scope.sources.slice(before);
    };
    // lab, dis: a LEFT JOIN (b JOIN c ON …) ON k yazımında dış birleşimin türü ve koşulu parantezin ilk kaynağının bağına yazılır (sessizce düşüyordu)
    const join = (j, lab = label, dis = null) => {
      const lAt = sourcesOf(); leaf(j.left, lab, dis); const left = lAt();
      const rAt = sourcesOf();
      const apply = /APPLY/.test(j.kind);
      const jl = j.kind === 'CROSS' || apply ? j.kind.replace('CROSS', 'CROSS JOIN').replace('CROSS JOIN APPLY', 'CROSS APPLY') : `${j.kind} ${j.yari ? j.yari + ' ' : ''}JOIN`;
      leaf(j.right, (j.natural ? 'NATURAL ' : '') + jl, j.on ? this.snip(j.on, 200) : j.using ? `USING (${j.using.join(', ')})` : null, apply);
      const right = rAt();
      for (const s of right) { s.joinKind = j.kind; if (j.yari) s.yari = true; }
      if (j.usingAd) (scope.usingAd ||= new Map()).set(low(j.usingAd), { cols: new Set(j.using.map(low)), left }); // JOIN b USING (id) AS j: j.id
      if (j.using) for (const c of j.using) { const k = low(c); scope.birlesik ||= new Map(); if (!scope.birlesik.has(k) || j.kind === 'RIGHT') scope.birlesik.set(k, j.kind === 'FULL' ? null : j.kind === 'RIGHT' ? right : left); }
      if (block) block.joins.push({ kind: j.kind, yari: j.yari || null, natural: j.natural, on: j.on, using: j.using, left, right, line: j.line, s: j.s, end: j.end, solSon: j.left && j.left.end });
      return null;
    };
    leaf(item, label, null);
    return group;
  }

  // İfadedeki başvuruları çözer; deps'e değer köken başvurularını, alt sorguların çıktısını ekler
  refs(e, scope, role, consumer, deps, subOut) {
    if (!e) return;
    // Sıradaki düğümleri döndürür; dolaşma aşağıda kendi yığınıyla yapılır (uzun a + b + c… zinciri çağrı yığınını taşırıyordu)
    const visit = x => {
      if (!x) return;
      // to_jsonb(t.*), COUNT(t.*): işlev tablonun bütün satırını alır
      if (x.k === 'star' && x.q && x.q.length) { const q = low(x.q[x.q.length - 1]), s0 = scope.sources.find(s => s.aliasL === q || (!s.alias && s.nameL === q)); if (s0) { s0.used = true; this.use(s0); if (!this.curJoin) s0.starUsed = true; } }
      if (x.k === 'col') {
        let r = x.degisken ? this.degiskenMi(x, scope, role) : this.resolve(x.parts, scope, role);
        // Tablo adı verilmemiş coğrafi sütunun özelliği (Konum.Lat): "Konum" takma ad değil sütundur
        if (r.unresolved && x.parts.length === 2 && /^(Lat|Long|STX|STY|STSrid|HasZ|HasM|M|Z)$/.test(x.parts[1])) { const g = this.resolve([x.parts[0]], scope, role); if (g.keys) r = g; }
        if (r.karar) this.varsayilan(x, r.karar);
        // Değişken: T-SQL'deki @p gibi davranır; köken, koşul ve bulgu üretmez
        if (x.degisken && !r.keys && !r.alias) { x.k = 'param'; x.v = x.parts.join('.'); return; }
        if (x.pos && r.unresolved && x.parts.length === 1) { // $2: tek kaynağın ikinci sütunu
          const s0 = scope.sources.length === 1 ? scope.sources[0] : null;
          if (!s0) return; r = this.refTo(s0, s0.known && s0.colList[x.pos - 1] || x.parts[0], false, false);
        }
        x.ref = r;
        if ((r.ambiguous || r.guessed) && !r.outer && !x.degisken) this.ambiguous.push({ guessed: !!r.guessed, stmt: this.cur.index, block: scope.block ? scope.block.id : null, node: consumer.id, name: x.parts.join('.'), line: x.line, s: x.s, candidates: r.srcs.map(s => s.alias || s.name) });
        if (r.keys) {
          for (const k of r.keys) {
            if (deps) deps.push({ key: k, ambiguous: r.ambiguous, inferred: r.inferred, outer: r.outer });
            if (!deps || role !== 'SELECT') this.condUses.push({ key: k, node: consumer.id, role, line: x.line, stmt: this.cur.index });
          }
        } else if (r.alias) {
          // çıktı takma adına başvuru (ORDER BY toplam)
        } else if (r.unresolved && scope.block && scope.block.sel && scope.block.sel.synth) {
          // IF v_adet > (SELECT …): FROM'u olmayan koşuldaki ad sütun değil betik değişkenidir, "çözülemedi" denmez
        } else if (!r.keys && !(r.qualifier && this.parsed.plVars && this.parsed.plVars.has(r.qualifier)) && !(x.parts.length === 1 && this.parsed.scriptVars && this.parsed.scriptVars.has(low(x.parts[0])))) this.issues.push({ code: 'unresolved', line: x.line, text: x.parts.join('.') });
        return;
      }
      // COUNT(*) ve COUNT(1): değer, bloktaki kaynakların satırlarından gelir
      if (x.k === 'fn' && x.args.length === 1 && ((x.args[0].k === 'star' && x.args[0].count) || (/^COUNT(_BIG)?$/.test(x.u) && x.args[0].k === 'lit' && x.args[0].lt === 'num')) && deps) {
        for (const s of scope.sources) { s.used = true; this.use(s); deps.push({ key: this.srcCol(s, '*').key, rows: true }); }
      }
      const qs = subqueries(x);
      if (qs.length) {
        for (const q of qs) {
          const n = this.node(this.cur.index, 'derived', null, q, { subRole: x.k === 'exists' ? 'EXISTS' : x.k === 'in' ? (x.not ? 'NOT IN' : 'IN') : 'alt sorgu', where: role });
          this.query(q, scope.env || { ctes: new Map(), parent: null }, n, scope, 'sub');
          this.edge(n.id, consumer.id, 'derived', `${role} · ${n.subRole}`, null, q);
          if (x.k === 'subq' && deps && n.order.length) deps.push({ key: n.order[0] });
          if (x.k === 'in' && x.query) return [x.e];
        }
        if (x.k === 'in') return;
        return x.k !== 'subq' && x.k !== 'exists' ? children(x) : null;
      }
      return children(x);
    };
    const y = [e]; while (y.length) { const c = visit(y.pop()); if (c) { const l = [...c]; for (let i = l.length - 1; i >= 0; i--) y.push(l[i]); } }
  }

  markUse(src, name, role, consumer) {
    src.used = true; (src.usedCols = src.usedCols || new Set()).add(low(name));
    const c = this.srcCol(src, name);
    this.condUses.push({ key: c.key, node: consumer.id, role, stmt: this.cur.index });
  }

  // Yordam değişkeni ile aynı adı taşıyabilecek çıplak ad. Şema varsa ona, yoksa betikteki kanıta, o da yoksa veritabanının kendi kuralına (x.ayniAd) bakılır.
  // Emin olunamayan her karar r.karar ile söylenir: 'degisken' | 'sutun' | 'kazanan' (değişken, sütun olsa da kazanır: MySQL)
  degiskenMi(x, scope, role) {
    const ad = x.parts[x.parts.length - 1], ln = low(ad);
    if (x.parts.length > 1) { // r.id: döngü kaydının ya da STRUCT değişkeninin alanı
      const r = this.resolve(x.parts, scope, role, true); if (!r.degisken || x.atanan === 'dongu') return r;
      if (x.ayniAd === 'sutun' && !x.atanan && !ONEK.test(x.parts[0])) return Object.assign(this.resolve(x.parts, scope, role), { inferred: true, karar: 'sutun' });
      r.karar = 'degisken'; return r;
    }
    if (x.ayniAd === 'degisken') {
      if (/^(ORDER BY|GROUP BY|HAVING)$/.test(role) && scope.outAliases.has(ln)) return { alias: true, name: ad };
      let cakisan = false;
      for (let sc = scope; sc && !cakisan; sc = sc.parent) cakisan = sc.sources.some(s => s.known ? s.colNames.has(ln) : !ONEK.test(ad) || !!this.sutunKaniti(s, ln, sc.block && sc.block.sel));
      return { name: ad, karar: cakisan ? 'kazanan' : null };
    }
    const r = this.resolve(x.parts, scope, role, x.ayniAd === 'sutun' && x.atanan && x.atanan !== 'dongu' ? 'atanan' : true);
    if (!r.degisken) return r;
    // Yalnız başka adlı bir sütunla karşılaştırılan parametre (s.mid = musteri_no): kural ancak tabloda o adda sütun varsa işler, betikte izi yok
    const b = scope.block && (scope.block.sel || scope.block.dml), yan = x.par && this.yanKaniti.get(b), sabit = this.sabitKaniti.get(b);
    if (x.ayniAd === 'sutun' && !x.atanan && !ONEK.test(ad) && !(yan && yan.has(ln) && !(sabit && sabit.aday.has(ln)))) { const c = this.resolve(x.parts, scope, role); if (c.keys) { c.inferred = true; c.karar = 'sutun'; return c; } }
    r.karar = 'degisken'; return r;
  }

  resolve(parts, scope, role, degisken) {
    const name = parts[parts.length - 1];
    const ln = low(name);
    if (parts.length >= 2) {
      const q = low(parts[parts.length - 2]), full = low(parts.slice(0, -1).join('.'));
      let depth = 0;
      if (parts.length === 2) for (let sc = scope, dp = 0; sc; sc = sc.parent, dp++) { const u = sc.usingAd && sc.usingAd.get(q); if (u && u.cols.has(ln) && u.left.length) return this.refTo(u.left.find(s => s.known && s.colNames.has(ln)) || u.left[0], name, dp > 0, false); }
      // satis.Siparis.id: şema yazıldıysa önce o şemadaki tablo; iki şemada aynı adlı tablo varken ilk yazılana bağlanıyordu
      if (parts.length > 2) for (let sc = scope, dp = 0; sc; sc = sc.parent, dp++) { const src = semaliKaynak(sc.sources, full); if (src) return this.refTo(src, name, dp > 0, false); }
      // Takma ad verilen tablonun kendi adı gizlenir: "from l i" içinde l.pid dıştaki l'dir. Hiçbir yerde yoksa adın kendisi kabul edilir.
      for (const gizli of [false, true]) { depth = 0;
        for (let sc = scope; sc; sc = sc.parent, depth++) {
          const src = gizli ? sc.sources.find(s => s.fullL === full) : (parts.length > 2 && (this.d === 'bigquery' || this.d === 'databricks') ? null : sc.sources.find(s => s.aliasL === q)) || sc.sources.find(s => !s.alias && (s.nameL === q || s.fullL === full));
          if (src) return this.refTo(src, name, depth > 0, false);
        }
      }
      // BigQuery yapı alanı: tablo.sütun.alan ya da sütun.alan. Yalnız BigQuery'de: diğer diyalektlerde "x.a"
      // tanımsız bir takma addır; yapı alanı sayılırsa hata sessizce yutulur ve köken yanlış tabloya bağlanırdı (GH-020).
      // T-SQL CLR tür özelliği: takma.Konum.Lat (geography/geometry/hierarchyid) — sütun "Konum"dur
      if (parts.length >= 3 && this.d === 'tsql') {
        const head = this.resolve(parts.slice(0, 2), scope, role);
        if (head.keys) return Object.assign(head, { field: parts.slice(2).join('.') });
      }
      // Oracle JSON nokta yazımı: b.metadata."KEY"."EMPNO" — sütun metadata'dır, kaynak b
      if (parts.length >= 3 && this.d === 'oracle') for (let sc = scope, dp = 0; sc; sc = sc.parent, dp++) { const src = sc.sources.find(s => s.aliasL === low(parts[0])); if (src) return Object.assign(this.refTo(src, parts[1], dp > 0, false), { field: parts.slice(2).join('.') }); }
      // Snowflake: vt.sema.tablo.sütun.alan: tablonun tam adı yazılıysa sonrası sütun ve alanıdır
      if (parts.length >= 5 && this.d === 'snowflake') for (let sc = scope, dp = 0; sc; sc = sc.parent, dp++) { const src = sc.sources.find(s => !s.alias && s.fullL === low(parts.slice(0, 3).join('.'))); if (src) return Object.assign(this.refTo(src, parts[3], dp > 0, false), { field: parts.slice(4).join('.') }); }
      if (parts.length >= 2 && (this.d === 'bigquery' || this.d === 'databricks')) { // Databricks/Spark: struct alanı da a.b.c
        // takma.yapi.alan (t.adres.il, proje.veri.tablo.adres.il): önce baştaki kaynak aranır; yoksa "t" tablonun bir sütunu sanılıyordu
        for (let k = parts.length - 2; k >= 1; k--) {
          const pre = low(parts.slice(0, k).join('.')); let dp = 0;
          for (let sc = scope; sc; sc = sc.parent, dp++) {
            const src = sc.sources.find(s => (k === 1 && s.aliasL === pre) || (!s.alias && ((k === 1 && s.nameL === pre) || s.fullL === pre)));
            if (src) return Object.assign(this.refTo(src, parts[k], dp > 0, false), { field: parts.slice(k + 1).join('.') });
          }
        }
        const head = this.resolve([parts[0]], scope, role, degisken);
        if (head.degisken) return { degisken: true, name };
        if (head.keys) return Object.assign(head, { field: parts.slice(1).join('.') });
      }
      return { unresolved: true, name, qualifier: q };
    }
    if (this.ciktiAdi && role === 'ORDER BY' && scope.outNames && !scope.outAliases.has(ln)) { const o = scope.outNames.get(ln); if (o && o.parts.length > 1) return this.resolve(o.parts, scope, role); }
    let depth = 0, kanitsiz = false;
    for (let sc = gorunen(scope, this.curJoin); sc; sc = gorunen(sc.parent, null), depth++) {
      if (depth === 0 && (role === 'ORDER BY' || role === 'GROUP BY' || role === 'HAVING' || role === 'QUALIFY') && sc.outAliases.has(ln) && !(role === 'GROUP BY' && kendiAdi(sc.outAliases.get(ln), ln))) {
        const withCol = sc.sources.filter(s => s.known && s.colNames.has(ln));
        if (role === 'ORDER BY' || !withCol.length) return { alias: true, name };
      }
      // UNNEST(dizi) AS k [WITH OFFSET AS sira]: tek başına "k" ve "sira" o kaynağın kendisidir
      const own = sc.sources.find(s => s.kind === 'func' && (s.aliasL === ln || (s.srcItem && s.srcItem.offsetAlias && low(s.srcItem.offsetAlias) === ln)));
      if (own) return this.refTo(own, name, depth > 0, false);
      // USING (id): tek başına "id" birleşmiş sütundur; LEFT ve INNER JOIN'de değeri soldaki tablodan gelir, sağda eşi olmayan satırda da doludur
      const bir = sc.birlesik && sc.birlesik.get(ln);
      if (bir && bir.length) { const s = bir.find(x => x.known && x.colNames.has(ln)) || bir.find(x => !x.known); if (s) return this.refTo(s, name, depth > 0, !s.known && bir.length > 1); }
      const withCol = sc.sources.filter(s => s.known && s.colNames.has(ln));
      if (withCol.length === 1) return this.refTo(withCol[0], name, depth > 0, false);
      if (withCol.length > 1) return this.multi(withCol, name, depth > 0);
      const unknown = sc.sources.filter(s => !s.known);
      // row_to_json(t), TO_JSON_STRING(t), islev(t): kaynağın adı tek başına satırın tamamıdır
      const satir = SATIR_ADI.has(this.d) && !degisken && sc.sources.length > 1 && sc.sources.find(s => s.aliasL === ln || (!s.alias && s.nameL === ln));
      if (satir) { const cs = satir.known && satir.colList.length ? satir.colList : ['*']; let r = null; for (const c of cs) { const o = this.refTo(satir, c, depth > 0, false); if (r) r.keys.push(...o.keys); else r = o; } satir.starUsed = true; return r; }
      // Yordam değişkeni şemasız tabloda da aranır; sütun olduğunun kanıtı yoksa (sutunKaniti) değişken sayılır ve bu kullanıcıya söylenir
      if (degisken && unknown.length) {
        const g = unknown.map(s => this.sutunKaniti(s, ln, sc.block && (sc.block.sel || sc.block.dml), degisken === 'atanan')), kesin = unknown.filter((s, i) => g[i] === 2), kanit = kesin.length ? kesin : unknown.filter((s, i) => g[i]);
        if (!kanit.length) { kanitsiz = true; continue; }
        return Object.assign(kanit.length === 1 ? this.refTo(kanit[0], name, depth > 0, true) : this.multi(kanit, name, depth > 0), { karar: kesin.length ? null : 'sutun' });
      }
      if (unknown.length === 1) return this.refTo(unknown[0], name, depth > 0, sc.sources.length > 1);
      if (unknown.length > 1) {
        // Şema yok, birden çok tablo: ad öneki kuralı (ss_ → store_sales, c_ → customer) tek tabloyu gösteriyorsa ona
        // "tahmini" bağla; yoksa sütunu her aday tabloya eklemek haritayı şişirir (13 tabloda her tablo 29 sütun görünüyordu).
        const g = prefixGuess(unknown, ln);
        if (g) return Object.assign(this.refTo(g, name, depth > 0, true), { guessed: true, srcs: unknown });
        return this.multi(unknown, name, depth > 0);
      }
      if (depth === 0 && sc.outAliases.has(ln)) return { alias: true, name };
    }
    return kanitsiz ? { degisken: true, name } : { unresolved: true, name };
  }
  // Emin olunamayan karar: ifade ve karar başına adlar, ilk görüldükleri satırla
  varsayilan(x, karar) {
    const ad = x.parts.join('.'), k = this.assumed.find(y => y.stmt === this.cur.index && y.karar === karar);
    if (!k) this.assumed.push({ stmt: this.cur.index, line: x.line, karar, names: [ad] }); else { k.line = Math.min(k.line, x.line); if (!k.names.some(y => low(y) === low(ad))) k.names.push(ad); }
  }
  // Betikte ad, o kaynağın sütunu olarak yazılmış mı: takma.ad, UPDATE hedefinin SET sütunu, INSERT'in sütun listesi.
  // Dönen 2: sütunun varlığı betikte yazılı. Dönen 1: değişken olsa anlamsız kalan yazım: bir yanı yalnız bu ad olan karşılaştırmanın öteki yanında da o ad (gun < ADD_MONTHS(gun, -12), id = f.id, bolge = $1),
  // aynı sorgunun GROUP BY'ında ya da SUM, COUNT, AVG, MIN, MAX içinde tek başına, SELECT ad INTO ad. p_, v_ gibi değişken önekli adda 1 sayılmaz (GROUP BY p_donem, NVL(a, v_bos) <> NVL(b, v_bos)).
  // Sütunun kazandığı lehçede değer atanan ad (atanan): VE ile bağlı koşulda sabitle karşılaştırılıyorsa da 1 (WHERE durum = 'A'); değişken olsa koşul bütün satırlarda aynı çıkardı.
  // VEYA'nın içi (durum = 'HEPSI' OR s.durum = durum), CASE ve HAVING sayılmaz: orada değişkenle açıp kapatma olağandır.
  sutunKaniti(src, ln, sel, atanan) {
    if (!this.kanitlar) {
      this.kanitlar = new Map(); this.tabloKaniti = new Map();
      this.blokKaniti = new Map(); this.sabitKaniti = new Map(); this.yanKaniti = new Map();
      const koy = (m, a, b) => { if (a) { const k = low(a); if (!m.has(k)) m.set(k, new Set()); m.get(k).add(low(b)); } }, son = l => l[l.length - 1];
      // İfadedeki sütun başvuruları; alt sorgunun içi ayrı sorgudur
      const adlar = (e, l = []) => { if (e && typeof e === 'object') { if (Array.isArray(e)) for (const y of e) adlar(y, l); else if (e.k === 'col') l.push(e); else if (e.type !== 'select' && !e.body) for (const k in e) if (k !== 'ref') adlar(e[k], l); } return l; };
      const tek = y => y.degisken && y.parts.length === 1 && !ONEK.test(y.parts[0]);
      // Bütün adları değişken olan ifade sabittir; toplanıyor ya da gruplanıyorsa içindeki ad aslında sütundur
      const sabitse = e => { const l = adlar(e); return l.some(y => !y.degisken) ? [] : l.filter(tek).map(y => y.parts[0]); };
      const ikiYan = (m, a, b) => {
        const p = adlar(a), q = adlar(b);
        for (const [x, y] of [[p, q], [q, p]]) if (x.length && tek(x[0]) && x.every(c => c.parts.length === 1 && low(c.parts[0]) === low(x[0].parts[0])) && y.some(z => low(son(z.parts)) === low(x[0].parts[0]))) koy(m, '=', x[0].parts[0]);
        for (const [x, y] of [[a, b], [b, a]]) if (x && y && x.k === 'col' && tek(x) && y.k === 'param' && /^\$\d+$/.test(y.v)) koy(m, '=', x.parts[0]);
      };
      const deger = e => !!e && ((e.k === 'lit' && /^(str|num|date)$/.test(e.lt)) || (e.k === 'un' && deger(e.e)) || (e.k === 'cast' && deger(e.e)) || (e.k === 'fn' && !e.over && e.args.length > 0 && e.args.every(deger)));
      // VE ile bağlı koşullar tek tek: ad yalnız sabitle karşılaştırılıyorsa aday; aynı koşulda bir sütunun yanında da geçiyorsa değil (sinir > 0 AND tutar > sinir: değişkenin önce kendisi yoklanıyor)
      const sabitle = (sel, e) => {
        if (!e) return; if (e.k === 'bin' && e.op === 'AND') { sabitle(sel, e.l); sabitle(sel, e.r); return; }
        if (!this.sabitKaniti.has(sel)) this.sabitKaniti.set(sel, { aday: new Set(), engel: new Set() });
        const { aday, engel } = this.sabitKaniti.get(sel), c = e.k === 'bin' && KARSILASTIRMA.test(e.op) ? (deger(e.r) ? e.l : deger(e.l) ? e.r : null) : (e.k === 'is' && e.what === 'NULL') || (e.k === 'in' && e.list && e.list.length && e.list.every(deger)) || (e.k === 'between' && deger(e.lo) && deger(e.hi)) ? e.e : null;
        if (c && c.k === 'col') { if (tek(c)) aday.add(low(c.parts[0])); return; }
        const l = adlar(e); if (l.some(y => !y.degisken)) for (const y of l) if (tek(y)) engel.add(low(y.parts[0]));
      };
      // Karşılaştırmanın bir yanında tek başına (sabit ya da başka değişkenle) duran ad, öteki yanında başka adlı sütun
      const yanYana = (sel, a, b) => {
        const p = adlar(a), q = adlar(b);
        for (const [x, y] of [[p, q], [q, p]]) if (x.length && x.every(c => c.degisken && c.parts.length === 1) && y.some(c => !c.degisken)) for (const c of x) if (tek(c)) { if (!this.yanKaniti.has(sel)) this.yanKaniti.set(sel, new Set()); this.yanKaniti.get(sel).add(low(c.parts[0])); }
      };
      for (const st of this.parsed.statements) {
        if (/^(update|delete|merge)$/.test(st.kind)) sabitle(st, st.where);
        const m = new Map(), takma = new Map(), goren = new WeakSet(), yigin = [[st, null]];
        while (yigin.length) {
          let [o, sel] = yigin.pop(); if (!o || typeof o !== 'object' || goren.has(o)) continue; goren.add(o);
          if (o.type === 'table' && o.parts) takma.set(low(o.alias || son(o.parts)), low(son(o.parts)));
          if (o.k === 'col' && o.parts && o.parts.length > 1) koy(m, o.parts[o.parts.length - 2], son(o.parts));
          const s0 = sel || st;
          if (o.k === 'bin' && KARSILASTIRMA.test(o.op)) yanYana(s0, o.l, o.r); else if (o.k === 'between') { yanYana(s0, o.e, o.lo); yanYana(s0, o.e, o.hi); } else if (o.k === 'in' && o.list) yanYana(s0, o.e, o.list);
          if (o.k === 'bin' && KARSILASTIRMA.test(o.op)) ikiYan(m, o.l, o.r);
          else if (o.k === 'between') { ikiYan(m, o.e, o.lo); ikiYan(m, o.e, o.hi); } else if (o.k === 'in' && o.list) ikiYan(m, o.e, o.list);
          if (o.on && o.type === 'join' && sel) sabitle(sel, o.on);
          if (o.type === 'select') {
            sel = o; sabitle(sel, sel.where); if (!this.blokKaniti.has(sel)) this.blokKaniti.set(sel, new Set());
            // SELECT ad INTO ad; CURSOR c IS SELECT ad … FETCH c INTO ad: değişken kendisine atanmaz
            for (const it of o.items || []) if (it.expr && it.expr.k === 'col' && tek(it.expr)) { const a = low(it.expr.parts[0]); if ((o.intoAd || []).some(y => low(y) === a) || (st.cursor && this.parsed.fetchler && this.parsed.fetchler.has(a))) this.blokKaniti.get(sel).add(a); }
            for (let g of o.groupBy || []) {
              // GROUP BY 1 ve GROUP BY takma_ad: seçilen ifadenin kendisi
              const it = g.k === 'lit' && g.lt === 'num' ? o.items[g.v - 1] : g.k === 'col' && g.parts.length === 1 ? o.items.find(x => x.alias && low(x.alias) === low(g.parts[0])) : null;
              for (const a of sabitse(it && it.expr || g)) this.blokKaniti.get(sel).add(low(a));
            }
          } else if (sel && o.k === 'fn' && /^(SUM|COUNT|AVG|MIN|MAX)$/.test(o.u) && o.args.length === 1) for (const a of sabitse(o.args)) this.blokKaniti.get(sel).add(low(a));
          for (const k in o) if (k !== 'ref' && k !== 'parts') yigin.push([o[k], sel]);
        }
        this.kanitlar.set(st, m); for (const [q, l] of m) for (const c of l) koy(this.tabloKaniti, takma.get(q) || q, c);
        const h = st.target && st.target.parts ? takma.get(low(son(st.target.parts))) || son(st.target.parts) : null;
        for (const c of (Array.isArray(st.columns) ? st.columns : [])) if (typeof c === 'string') koy(this.tabloKaniti, h, c);
        for (const x of st.sets || []) if (x.col && x.col.k === 'col') koy(this.tabloKaniti, h, son(x.col.parts));
      }
    }
    const m = this.kanitlar.get(this.agac), v = (k, q) => !!(k && q && k.has(q) && k.get(q).has(ln));
    if (v(m, src.aliasL) || (src.kind === 'table' && v(this.tabloKaniti, src.nameL))) return 2;
    const adas = l => src.kind === 'table' && !!l && [...l].some(e => e.columns.some(c => low(c) === ln)); // tanımı iki şemada olan tablo: hangisi olduğu bilinmiyor, ama birinde bu sütun var
    return v(m, '=') || adas(this.schema.adas.get(src.nameL)) || (atanan && this.sabitKaniti.has(sel) && this.sabitKaniti.get(sel).aday.has(ln) && !this.sabitKaniti.get(sel).engel.has(ln)) || (sel && this.blokKaniti.has(sel) && this.blokKaniti.get(sel).has(ln)) ? 1 : 0;
  }
  use(src) {
    if (this.curJoin) (src.joinUses = src.joinUses || new Set()).add(this.curJoin); else src.otherUse = true;
  }
  refTo(src, name, outer, inferred) {
    this.use(src);
    src.used = true; (src.usedCols = src.usedCols || new Set()).add(low(name));
    const c = this.srcCol(src, name);
    return { keys: [c.key], src, outer, inferred };
  }
  multi(srcs, name, outer) {
    const keys = []; for (const s of srcs) { this.use(s); s.used = true; (s.usedCols = s.usedCols || new Set()).add(low(name)); keys.push(this.srcCol(s, name).key); }
    return { keys, srcs, ambiguous: true, outer };
  }

  // UPDATE / DELETE: hedef + kaynaklar, WHERE ve SET
  dml(st, env) {
    const info = this.cur;
    const scope = { sources: [], parent: null, outAliases: new Map(), block: null, env };
    const block = { id: `b${this.blocks.length}`, stmt: st.index, sel: null, dml: st, scope, consumer: null, role: 'dml', joins: [], fromGroups: [], line: st.line, s: st.s, end: st.end, orderBy: [], limit: null };
    scope.block = block;
    const tgt = st.target;
    let targetName = tgt && tgt.type === 'table' ? tgt.name : (tgt && tgt.alias) || '?';
    // T-SQL: UPDATE s SET ... FROM siparis s → hedef, FROM'daki takma addır
    const out = this.node(st.index, 'target', targetName, st, { op: st.kind.toUpperCase() });
    block.consumer = out.id; this.blocks.push(block);
    if (st.from && st.from.length) for (const it of st.from) block.fromGroups.push(this.from(it, scope, env, out, 'FROM', null, block));
    const tl = tgt && tgt.type === 'table' && tgt.parts.length === 1 ? low(tgt.parts[0]) : null;
    let aliasSrc = tl ? scope.sources.find(s => s.aliasL === tl) : null;
    // T-SQL: UPDATE dbo.T SET … FROM dbo.T t JOIN … — hedef adı FROM'da tek kez geçiyorsa (takma adla bile) aynı tablodur
    if (!aliasSrc && tgt && tgt.type === 'table' && st.from && st.from.length) {
      const full = low(tgt.parts.join('.'));
      let same = scope.sources.filter(s => s.kind === 'table' && (s.fullL === full || low((s.parts || []).join('.')) === full));
      // UPDATE T … FROM dbo.T x: şeması yalnız birinde yazılı, tek kez geçiyor
      if (!same.length && this.d === 'tsql') { const ad = low(tgt.parts[tgt.parts.length - 1]), y = scope.sources.filter(s => s.kind === 'table' && s.parts && low(s.parts[s.parts.length - 1]) === ad); if (y.length === 1 && (tgt.parts.length === 1 || y[0].parts.length === 1)) same = y; }
      if (same.length === 1) aliasSrc = same[0];
      else if (tgt.alias) aliasSrc = same.find(s => s.aliasL === low(tgt.alias)) || null; // MySQL: UPDATE t a JOIN t b ON … SET a.x = b.x — hedef, FROM'daki a'dır
    }
    if (aliasSrc) { out.name = aliasSrc.name; out.aliasOf = aliasSrc.node.id; if (aliasSrc.kind === 'table') info.target = aliasSrc.name; } // cümlede ve listede takma ad değil tablo adı (SQH-07)
    else if (tgt && tgt.type !== 'unknown') { const g = this.from(tgt, scope, env, out, st.kind.toUpperCase(), null, block); block.fromGroups.unshift(g); block.targetSrc = g[0]; }
    if (aliasSrc) block.targetSrc = aliasSrc;
    for (const j of block.joins) { this.curJoin = j; if (j.on) this.refs(j.on, scope, 'JOIN', out); this.curJoin = null; }
    if (st.sets) for (const s of st.sets) {
      const deps = []; this.refs(s.e, scope, 'SET', out, deps);
      const cname = s.col && s.col.k === 'col' ? s.col.parts[s.col.parts.length - 1] : '(ROW)';
      // MERGE: aynı sütunu hem UPDATE hem INSERT yazar; ikincisi "Adet~2" değil "Adet (INSERT)" (SQH-07)
      this.addCol(out, s.act && out.cols.has(low(cname)) ? `${cname} (${s.act})` : cname, { kind: classify(s.e), deps, expr: this.snip(s.e, 240), line: s.line });
    }
    if (st.where) this.refs(st.where, scope, st.kind === 'merge' ? 'ON' : 'WHERE', out);
    if (st.conds) for (const c of st.conds) this.refs(c, scope, 'WHEN', out);
    info.result = out.id;
    this.produced.set(low(out.name), out.id);
  }
}

// TPC-DS, Oracle EBS gibi şemalarda sütun adı tablonun baş harfleriyle başlar: store_sales.ss_item_sk, date_dim.d_year.
// Önek tam olarak bir adayın baş harflerine (yoksa tek harfli önekte ilk harfine) uyuyorsa o aday döner; aksi halde null.
export function prefixGuess(srcs, ln) {
  const m = /^([a-z]{1,4})_[a-z0-9]/.exec(ln);
  if (!m) return null;
  const p = m[1];
  const base = (s) => (s.nameL || '').replace(/^[#@]+/, '');
  const ini = (s) => base(s).split(/[_\s]+/).filter(Boolean).map((w) => w[0]).join('');
  let hit = srcs.filter((s) => s.nameL && ini(s) === p);
  if (!hit.length && p.length === 1) hit = srcs.filter((s) => s.nameL && base(s)[0] === p);
  const tables = new Set(hit.map((s) => base(s)));
  return tables.size === 1 && hit.length >= 1 ? hit[0] : null;
}

// mozfun.glam.percentile(…): şemalı kullanıcı işlevi, adı toplama işlevine benzese de toplama değildir (SAFE.SUM, sys.sum, geography::UnionAggregate toplamadır)
export const toplar = x => AGG.has(x.u) && !x.graf && /* WITHIN GROUP (GRAPH PATH): satırları değil yolun düğümlerini toplar */ (!/[^:]\.[^.]+$/.test(String(x.name || '')) || /^(safe|sys|pg_catalog|dbms_\w+)\./i.test(x.name) || /::/.test(x.name));
export function classify(e) {
  if (!e) return 'const';
  if (e.k === 'col') return 'direct';
  let agg = false, win = false, hasCol = false, sub = false;
  walk(e, x => {
    if (x.k === 'fn') { if (x.over) win = true; else if (toplar(x) || (x.orderArgs && /^(RANK|DENSE_RANK|PERCENT_RANK|CUME_DIST)$/.test(x.u))) agg = true; }
    if (x.k === 'col') hasCol = true;
    if (x.k === 'subq' || x.k === 'exists' || (x.k === 'in' && x.query)) sub = true;
  });
  if (win) return 'window';
  if (agg) return 'agg';
  if (!hasCol && !sub) return 'const';
  return 'calc';
}

// --- köken sorguları ---
// Bir sütunun kaynak tablo sütunlarına kadar zinciri (yukarı)
// adim: geçici tablo ve aynı betikte daha önce yazılmış tabloda durur (tek zincir her adımı ayrı gösterir)
export function traceUp(res, key, max = 400, adim = false) {
  const steps = []; const leaves = new Map(); const seen = new Set();
  const go = (k, depth, via) => {
    if (seen.has(k) || steps.length > max) return; seen.add(k);
    const c = res.cols.get(k); if (!c) return;
    const n = res.nodes.get(c.node);
    steps.push({ key: k, depth, via, col: c, node: n });
    if (n.kind === 'table' && (!c.deps.length || (adim && n.fromStmt != null))) { leaves.set(k, { col: c, node: n, inferred: !!via?.inferred, ambiguous: !!via?.ambiguous, rows: !!via?.rows || c.name === '*' && !via?.inferred }); return; }
    for (const d of c.deps) go(d.key, depth + 1, d);
  };
  go(key, 0, null);
  return { steps, leaves: [...leaves.values()] };
}
// Bir sütunun etkilediği çıktılar (aşağı): değer olarak ve koşul olarak
export function traceDown(res, key) {
  if (!res._rev) {
    res._rev = new Map();
    for (const c of res.cols.values()) for (const d of c.deps) { if (!res._rev.has(d.key)) res._rev.set(d.key, []); res._rev.get(d.key).push(c.key); }
  }
  const values = new Set(), conds = [], seen = new Set();
  const go = (k) => {
    if (seen.has(k)) return; seen.add(k);
    for (const u of res.condUses) if (u.key === k) conds.push(u);
    for (const up of res._rev.get(k) || []) { values.add(up); go(up); }
  };
  go(key);
  const finals = [...values].filter(k => { const n = res.nodes.get(res.cols.get(k).node); return n.kind === 'result' || n.kind === 'target' || n.kind === 'view'; });
  return { values: [...values], finals, conds };
}
// İfade sonucu sütunları ve kaynak yaprakları
export function outputsOf(res, stmtIndex, adim = false) {
  const st = res.statements[stmtIndex]; if (!st || !st.result) return [];
  const n = res.nodes.get(st.result);
  return n.order.map(k => { const c = res.cols.get(k); const t = traceUp(res, k, 400, adim); return { key: k, name: c.name, kind: c.kind, expr: c.expr, sources: t.leaves.map(l => ({ table: l.node.name, column: l.col.name, inferred: !!(l.inferred || l.col.inferred), ambiguous: !!l.ambiguous, rows: !!l.rows })) }; });
}
