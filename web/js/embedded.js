// Sorgu Haritası: rapor katmanındaki gömülü SQL. Power BI (PBIP/TMDL, model.bim), SSIS (.dtsx) ve SSRS (.rdl)
// dosyalarından SQL metni ve tablo başvuruları çıkarılır; proje taramasında bunlar "tüketici" dosyalar olarak görünür.
// Böylece "bu tablo değişirse hangi Power BI tablosu / SSIS paketi / SSRS raporu etkilenir?" sorusu cevaplanır.
// Çıkan her parça: { name, sql, origin: { kind: 'powerbi'|'ssis'|'ssrs', file, part } }

import { TR_FOLD, trFold } from './fold.js';
import { traceM } from './mquery.js';
const low = s => String(s || '').toLowerCase().replace(TR_FOLD, trFold);
export const EMBED_EXT = /\.(tmdl|bim|dtsx|rdl|rdlc|pbix|pbit)$/i; // .pbix/.pbit: readers.js model JSON'una çevirmiş olur

const xmlUnescape = s => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const qname = (schema, item) => [schema, item].filter(Boolean).map(x => /^[A-Za-z_][\w]*$/.test(x) ? x : `[${x.replace(/]/g, ']]')}]`).join('.');

// --- Power Query (M) ---
// M metni: "..." içinde "" kaçış, #(lf) #(cr) #(tab) #(#) özel karakterler
function mString(src, i) { // src[i] === '"'
  let out = '', j = i + 1;
  while (j < src.length) {
    const c = src[j];
    if (c === '"') { if (src[j + 1] === '"') { out += '"'; j += 2; continue; } return { value: out, end: j + 1 }; }
    if (c === '#' && src[j + 1] === '(') { const k = src.indexOf(')', j); const code = src.slice(j + 2, k).toLowerCase().replace(TR_FOLD, trFold); out += code === 'lf' ? '\n' : code === 'cr' ? '' : code === 'tab' ? '\t' : code === '#' ? '#' : ''; j = k + 1; continue; }
    out += c; j++;
  }
  return { value: out, end: j };
}
function stringAfter(src, idx) { const q = src.indexOf('"', idx); return q < 0 ? null : mString(src, q); }

export function fromM(m) {
  const queries = [], tables = [];
  // Sql.Database("srv", "db", [Query="SELECT …"]) ve benzerleri (Sql.Databases, Oracle.Database, Snowflake…)
  for (const mm of m.matchAll(/\bQuery\s*=\s*"/g)) { const s = mString(m, mm.index + mm[0].length - 1); if (s.value.trim()) queries.push(s.value); }
  // Value.NativeQuery(Kaynak, "SELECT …", …)
  for (const mm of m.matchAll(/Value\.NativeQuery\s*\(/g)) { const comma = m.indexOf(',', mm.index); const s = comma > 0 ? stringAfter(m, comma) : null; if (s && s.value.trim()) queries.push(s.value); }
  // Gezinme: Source{[Schema="dbo",Item="FactSales"]}[Data]
  for (const mm of m.matchAll(/\{\s*\[\s*Schema\s*=\s*"([^"]*)"\s*,\s*Item\s*=\s*"([^"]*)"\s*\]\s*\}/g)) tables.push(qname(mm[1], mm[2]));
  for (const mm of m.matchAll(/\{\s*\[\s*Item\s*=\s*"([^"]*)"\s*,\s*Schema\s*=\s*"([^"]*)"\s*\]\s*\}/g)) tables.push(qname(mm[2], mm[1]));
  // Snowflake / Databricks gezinmesi: {[Name="SALES",Kind="Schema"]}[Data]{[Name="ORDERS",Kind="Table"]}
  let schema = null;
  for (const mm of m.matchAll(/\{\s*\[\s*Name\s*=\s*"([^"]*)"\s*,\s*Kind\s*=\s*"(Schema|Table|View)"\s*\]\s*\}/g)) { if (mm[2] === 'Schema') schema = mm[1]; else tables.push(qname(schema, mm[1])); }
  return { queries, tables: [...new Set(tables)] };
}

// TMDL'de "source =" ya da "expression X =" değerinin metni: aynı satırdaki kısım ve ondan daha içerideki satırlar
const ind = l => { let n = 0; for (const c of l) { if (c === '\t') n += 4; else if (c === ' ') n++; else break; } return n; };
// obj: "expression X =" bir nesnedir, kendi özellikleri bir düzey içeride durur; "source =" ise özelliktir, altındaki her satır ifadedir
function block(lines, i, rest, obj = false) {
  const base = ind(lines[i]), out = [rest.replace(/^\s*```/, '')]; let j = i + 1;
  if (/^\s*```/.test(rest)) { for (; j < lines.length && !/^\s*```\s*$/.test(lines[j]); j++) out.push(lines[j]); return out.join('\n').trim(); }
  const body = obj && !rest.trim() ? base + 4 : base;
  for (; j < lines.length; j++) { if (!lines[j].trim()) { out.push(''); continue; } if (ind(lines[j]) <= body) break; out.push(lines[j]); }
  return out.join('\n').trim();
}
/** Bir modelin Power Query metinleri: { tables: [{ name, exprs, sqls, entities }], shared: [[ad, ifade]] } */
export function modelQueries(name, text) {
  const tables = [], shared = [];
  if (/\.tmdl$/i.test(name)) {
    const L = String(text).replace(/\r/g, '').split('\n'); let t = null, ent = null;
    L.forEach((l, i) => {
      let m; const lv = ind(l);
      if (lv === 0 && l.trim()) { ent = null; t = (m = /^table\s+(.+?)\s*$/.exec(l)) ? { name: m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'"), exprs: [], sqls: [], entities: [] } : null; if (t) tables.push(t); if ((m = /^expression\s+('(?:[^']|'')+'|\S+)\s*=(.*)$/.exec(l))) shared.push([m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'"), block(L, i, m[2], true)]); return; }
      if (!t) return;
      if (/^\s*partition\s/.test(l)) { ent = /=\s*entity\s*$/.test(l) ? { name: null, schema: null, from: null } : null; if (ent) t.entities.push(ent); t.part = lv; t.dax = /=\s*calculated\s*$/.test(l) ? '' : null; return; }
      if (t.part != null && lv <= t.part && l.trim()) { t.part = null; ent = null; }
      if (t.part == null) return;
      if (ent && (m = /^\s*(entityName|schemaName|expressionSource)\s*:\s*(.+?)\s*$/.exec(l))) { const v = m[2].replace(/^['"](.*)['"]$/, '$1'); if (m[1] === 'entityName') ent.name = v; else if (m[1] === 'schemaName') ent.schema = v; else ent.from = v; }
      else if (!ent && (m = /^\s*source\s*=(.*)$/.exec(l)) && !t.inSrc) { const e = block(L, i, m[1]); if (e && t.dax != null) t.dax = e; else if (e) t.exprs.push(e); }
      else if (!ent && (m = /^\s*query\s*=(.*)$/.exec(l))) { const e = block(L, i, m[1]); if (/select|exec/i.test(e)) t.sqls.push(e.replace(/^"([\s\S]*)"$/, '$1')); }
    });
    return { tables, shared };
  }
  let j; try { j = JSON.parse(text.replace(/^\ufeff/, '')); } catch { return { tables, shared }; }
  const model = j.model || j, str = v => Array.isArray(v) ? v.join('\n') : String(v || '');
  for (const x of model.expressions || []) if (x.expression) shared.push([x.name, str(x.expression)]);
  for (const t of model.tables || []) {
    const o = { name: t.name, exprs: [], sqls: [], entities: [] };
    for (const p of t.partitions || []) { const s = p.source || {}; if (s.type === 'calculated') { o.dax = str(s.expression); continue; } if (s.query) o.sqls.push(str(s.query)); if (s.expression) o.exprs.push(str(s.expression)); if (s.type === 'entity' && s.entityName) o.entities.push({ name: s.entityName, schema: s.schemaName || null, from: s.expressionSource || null }); }
    tables.push(o);
  }
  return { tables, shared };
}
/** Tablo başına bir parça: kaynak SQL'leri ve sütunların o SQL'e nasıl bağlandığı (m). shared: aynı modelin öteki sorguları. */
function fromModel(name, text, shared) {
  const out = [];
  for (const t of modelQueries(name, text).tables) {
    const m = [], srcs = [], index = s => { const k = JSON.stringify(s); let i = srcs.findIndex(x => JSON.stringify(x) === k); if (i < 0) i = srcs.push(s) - 1; return i; };
    const direct = s => ({ map: [index(s)], steps: [], unsure: false, column: n => ({ from: [{ src: 0, col: n }], calc: false }) });
    for (const e of new Set(t.exprs)) {
      const r = traceM(e, shared, t.name), known = r.sources.some(s => s.kind !== 'other');
      if (!known && !(r.sources.length && r.sources.every(s => /^(AnalysisServices|AzureDataExplorer|Kusto)\./.test(s.fn)))) { const ex = fromM(e); if (ex.queries.length || ex.tables.length) { for (const q of ex.queries) m.push({ ...direct({ kind: 'sql', sql: q }), unsure: true }); for (const x of ex.tables) m.push({ ...direct({ kind: 'table', name: x }), unsure: true }); continue; } }
      m.push({ map: r.sources.map(index), steps: r.steps, unsure: r.unsure, column: r.column });
      // Sonuca sütun vermeyen kaynak da (süzgeçte kullanılan liste, yarım kalmış adım) okunan tablo sayılır: etki listesinden düşmesin
      const ex = fromM(e), have = new Set(srcs.map(s => low(s.sql || s.name).replace(/[\s;[\]]+/g, '')));
      for (const s of [...ex.queries.map(q => ({ kind: 'sql', sql: q })), ...ex.tables.map(x => ({ kind: 'table', name: x }))]) if (!have.has(low(s.sql || s.name).replace(/[\s;[\]]+/g, ''))) index(s);
    }
    for (const q of t.sqls) m.push(direct({ kind: 'sql', sql: q }));
    // DirectLake / DirectQuery bölümü: varlık veritabanı tablosudur; bağlantı Analysis Services ise başka bir Power BI modelidir
    for (const x of t.entities) if (x.name) m.push(direct(/\bAnalysisServices\.|\bPowerBI\./.test((x.from && shared.get(x.from)) || '') ? { kind: 'other', fn: 'AnalysisServices.Database' } : { kind: 'table', name: qname(x.schema, x.name) }));
    const other = [...new Set(srcs.filter(s => s.kind === 'other').map(s => s.fn))], db = srcs.filter(s => s.kind !== 'other');
    if (!db.length) { if (other.length || m.length) out.push({ name: `${name} › ${t.name}`, sql: '', noSql: true, origin: { kind: 'powerbi', file: name, part: t.name }, m: { traces: m, srcs, other } }); continue; }
    // Parçanın SQL metni: önce sorgular, sonra tablolar; her kaynağın satır aralığı tutulur ki çıktı sütunu hangi kaynaktan belli olsun
    let sql = '', line = 1; for (const s of [...db.filter(s => s.kind === 'sql'), ...db.filter(s => s.kind === 'table')]) { const x = (s.kind === 'sql' ? s.sql.trim().replace(/;\s*$/, '') : `SELECT * FROM ${s.name}`) + ';\n'; s.from = line; line += x.split('\n').length - 1; s.to = line - 1; sql += x; }
    out.push({ name: `${name} › ${t.name}`, sql: sql.trimEnd(), origin: { kind: 'powerbi', file: name, part: t.name }, m: { traces: m, srcs, other } });
  }
  return out;
}

// --- SSIS ---
// Execute SQL görevleri (SqlStatementSource) ve veri akışı bileşenleri (OLE DB/ADO.NET kaynak: SqlCommand ya da
// OpenRowset tablosu; hedef: OpenRowset tablosu). Aynı veri akışında kaynak → hedef "INSERT … SELECT" olarak yazılır.
// Hedef sütun ← veri akışı sütunu: paket bunu lineageId ile yazar ("…\\Kaynak.Outputs[…].Columns[Tutar]"). Türetilmiş
// sütunda (Derived Column) ifadedeki sütunlar alınır; adı değişmeden geçen sütunda (Lookup, Sort) kendi adı.
const attr = (s, n) => { const m = new RegExp(`\\b${n}="([^"]*)"`).exec(s); return m ? xmlUnescape(m[1]) : null; };
const lastCol = id => { const m = /Columns\[([\s\S]*)\]$/.exec(id || ''); return m ? m[1] : null; };
function derivedCols(pipe) {
  const D = new Map();
  for (const m of pipe.matchAll(/<outputColumn\b([^>]*[^/])>([\s\S]*?)<\/outputColumn>/g)) {
    const id = attr(m[1], 'lineageId') || attr(m[1], 'refId'), x = /<property\b[^>]*name="(?:Friendly)?Expression"[^>]*>([^<]*)</.exec(m[2]); if (!id || !x) continue;
    const e = xmlUnescape(x[1]), refs = [...e.matchAll(/#\{([\s\S]*?Columns\[[^\]]*\])\}/g)].map(r => lastCol(r[1])); D.set(id, { refs: [...new Set(refs.length ? refs : [...e.replace(/"[^"]*"/g, '').matchAll(/\[([^\]:]+)\]/g)].map(r => r[1]))] });
  }
  return D;
}
function destCols(body, calcs) {
  const out = [];
  for (const m of body.matchAll(/<inputColumn\b([^>]*)>/g)) { const to = lastCol(attr(m[1], 'externalMetadataColumnId')), id = attr(m[1], 'lineageId'); if (!to || !id) continue; const d = calcs.get(id), n = lastCol(id) || attr(m[1], 'cachedName'); if (d || n) out.push({ to, from: d ? d.refs : [n], calc: !!d }); }
  return out;
}
// EXEC … WITH RESULT SETS (( [Ad] tür, … )): sütunlar yordamın çıktısına sırayla ad verir
function resultSets(sql) {
  const m = /WITH\s+RESULT\s+SETS\s*\(\s*\(([\s\S]*)\)\s*\)/i.exec(sql); if (!m) return null;
  const out = []; let d = 0, cur = ''; for (const c of m[1] + ',') { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ',' && !d) { const n = /^\s*(?:\[([^\]]+)\]|"([^"]+)"|(\w+))/.exec(cur); if (n) out.push(n[1] || n[2] || n[3]); cur = ''; } else cur += c; }
  return out;
}
function fromDtsx(name, text) {
  const out = [];
  // Görev adı: SQL'den önceki en yakın DTS:ObjectName (görevin kendi adı)
  const names = [...text.matchAll(/DTS:ObjectName="([^"]*)"/g)].map(m => ({ at: m.index, name: xmlUnescape(m[1]) }));
  const nameBefore = at => { let n = null; for (const x of names) { if (x.at > at) break; n = x.name; } return n || 'Task'; };
  for (const m of text.matchAll(/SQLTask:SqlStatementSource="([^"]*)"/g)) {
    const sql = xmlUnescape(m[1]); const task = nameBefore(m.index);
    if (sql.trim()) out.push({ name: `${name} › ${task}`, sql, origin: { kind: 'ssis', file: name, part: task } });
  }
  // Veri akışları
  for (const pm of text.matchAll(/<pipeline\b[\s\S]*?<\/pipeline>/g)) {
    const pipe = pm[0]; const sources = [], dests = [], calcs = derivedCols(pipe), maps = [];
    for (const cm of pipe.matchAll(/<component\b([^>]*)>([\s\S]*?)<\/component>/g)) {
      const attrs = cm[1], body = cm[2];
      const cls = (/componentClassID="([^"]*)"/.exec(attrs) || [])[1] || '';
      const cname = xmlUnescape((/\bname="([^"]*)"/.exec(attrs) || [])[1] || '');
      const prop = n => { const r = new RegExp(`<property\\b[^>]*name="${n}"[^>]*>([^<]*)</property>`).exec(body); return r ? xmlUnescape(r[1]).trim() : ''; };
      const sqlCmd = prop('SqlCommand'), rowset = prop('OpenRowset') || prop('TableOrViewName');
      if (/Destination/i.test(cls) || /Destination/i.test(cname)) { if (rowset) dests.push({ table: rowset, cname, cols: destCols(body, calcs) }); }
      else if (/Source|DataReader/i.test(cls)) { if (sqlCmd) sources.push({ sql: sqlCmd, cname }); else if (rowset) sources.push({ sql: `SELECT * FROM ${rowset}`, cname }); }
    }
    const task = nameBefore(pm.index);
    const src = sources[0];
    const parts = [];
    const asSource = sq => { const t = sq.trim().replace(/;\s*$/, ''); if (/^EXEC(UTE)?\b/i.test(t)) return { exec: t.replace(/\bWITH\s+RESULT\s+SETS\b[\s\S]*$/i, '').trim() }; return { select: t }; };
    for (const d of dests) {
      if (!src) { parts.push(`INSERT INTO ${d.table} SELECT * FROM __ssis_kaynak`); continue; }
      const a = asSource(src.sql);
      if (d.cols.length) maps.push({ to: d.table, cols: d.cols, exec: a.exec ? (/^EXEC(?:UTE)?\s+([\w.\[\]"]+)/i.exec(a.exec) || [])[1] || null : null, sets: a.exec ? resultSets(src.sql) : null });
      parts.push(a.exec ? `INSERT INTO ${d.table}\n${a.exec}` : `INSERT INTO ${d.table}\nSELECT * FROM (\n${a.select}\n) kaynak`);
    }
    if (!dests.length) for (const s of sources) parts.push(s.sql);
    for (const s of sources.slice(1)) parts.push(s.sql);
    if (parts.length) out.push({ name: `${name} › ${task}`, sql: parts.join(';\n') + ';', origin: { kind: 'ssis', file: name, part: task }, ...(maps.length ? { maps } : {}) });
  }
  return out;
}

// --- SSRS ---
function fromRdl(name, text) {
  const out = [];
  for (const m of text.matchAll(/<DataSet\b[^>]*Name="([^"]*)"[^>]*>([\s\S]*?)<\/DataSet>/g)) {
    const ds = xmlUnescape(m[1]); const body = m[2];
    const cmd = (/<CommandText>([\s\S]*?)<\/CommandText>/.exec(body) || [])[1];
    if (!cmd) continue;
    const type = (/<CommandType>([^<]*)<\/CommandType>/.exec(body) || [])[1] || 'Text';
    const sql = /StoredProcedure/i.test(type) ? `EXEC ${xmlUnescape(cmd).trim()}` : /TableDirect/i.test(type) ? `SELECT * FROM ${xmlUnescape(cmd).trim()}` : xmlUnescape(cmd);
    out.push({ name: `${name} › ${ds}`, sql, origin: { kind: 'ssrs', file: name, part: ds } });
  }
  return out;
}

/** opts.all: veritabanı kaynağı olmayan Power BI tabloları da (noSql) döner; proje taraması zincirin ucunu bunlarla söyler. */
export function extractEmbedded(name, text, shared, opts = {}) {
  if (/\.(tmdl|bim|pbix|pbit)$/i.test(name)) return fromModel(name, text, shared || new Map(modelQueries(name, text).shared)).filter(p => opts.all || !p.noSql);
  if (/\.dtsx$/i.test(name)) return fromDtsx(name, text);
  if (/\.rdlc?$/i.test(name)) return fromRdl(name, text);
  return [];
}
