// Sorgu Haritası: rapor katmanındaki gömülü SQL. Power BI (PBIP/TMDL, model.bim), SSIS (.dtsx) ve SSRS (.rdl)
// dosyalarından SQL metni ve tablo başvuruları çıkarılır; proje taramasında bunlar "tüketici" dosyalar olarak görünür.
// Böylece "bu tablo değişirse hangi Power BI tablosu / SSIS paketi / SSRS raporu etkilenir?" sorusu cevaplanır.
// Çıkan her parça: { name, sql, origin: { kind: 'powerbi'|'ssis'|'ssrs', file, part } }

import { TR_FOLD, trFold } from './fold.js';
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
const toSql = ({ queries, tables }) => [...queries.map(q => q.trim().replace(/;\s*$/, '')), ...tables.map(t => `SELECT * FROM ${t}`)].join(';\n') + (queries.length || tables.length ? ';' : '');

// TMDL: "table Ad" ve altındaki "partition … = m / source = …" blokları. Tablo başına bir parça.
function fromTmdl(name, text) {
  const out = [];
  const tm = /^table\s+(.+?)\s*$/m.exec(text); const table = tm ? tm[1].replace(/^'(.*)'$/, '$1') : name;
  const parts = text.split(/^\s*partition\s+/m).slice(1);
  const ex = fromM(parts.join('\n'));
  // "partition X = entity/directQuery" ve "source = 'select …'" gibi SQL bölümleri
  for (const p of parts) { const q = /^\s*query\s*=\s*([\s\S]*?)(?=^\s*\w+\s*[:=]|\Z)/m.exec(p); if (q && /select/i.test(q[1])) ex.queries.push(q[1].replace(/^\s*```|```\s*$/g, '').trim()); }
  if (ex.queries.length || ex.tables.length) out.push({ name: `${name} › ${table}`, sql: toSql(ex), origin: { kind: 'powerbi', file: name, part: table } });
  return out;
}
// model.bim (tablo modeli JSON): partitions[].source { type: m, expression } ya da { type: query, query }
function fromBim(name, text) {
  let j; try { j = JSON.parse(text.replace(/^﻿/, '')); } catch { return []; }
  const model = j.model || j; const out = [];
  for (const t of model.tables || []) {
    const ex = { queries: [], tables: [] };
    for (const p of t.partitions || []) {
      const s = p.source || {}; const str = v => Array.isArray(v) ? v.join('\n') : String(v || '');
      if (s.query) ex.queries.push(str(s.query));
      if (s.expression) { const r = fromM(str(s.expression)); ex.queries.push(...r.queries); ex.tables.push(...r.tables); }
    }
    ex.tables = [...new Set(ex.tables)];
    if (ex.queries.length || ex.tables.length) out.push({ name: `${name} › ${t.name}`, sql: toSql(ex), origin: { kind: 'powerbi', file: name, part: t.name } });
  }
  return out;
}

// --- SSIS ---
// Execute SQL görevleri (SqlStatementSource) ve veri akışı bileşenleri (OLE DB/ADO.NET kaynak: SqlCommand ya da
// OpenRowset tablosu; hedef: OpenRowset tablosu). Aynı veri akışında kaynak → hedef "INSERT … SELECT" olarak yazılır.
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
    const pipe = pm[0]; const sources = [], dests = [];
    for (const cm of pipe.matchAll(/<component\b([^>]*)>([\s\S]*?)<\/component>/g)) {
      const attrs = cm[1], body = cm[2];
      const cls = (/componentClassID="([^"]*)"/.exec(attrs) || [])[1] || '';
      const cname = xmlUnescape((/\bname="([^"]*)"/.exec(attrs) || [])[1] || '');
      const prop = n => { const r = new RegExp(`<property\\b[^>]*name="${n}"[^>]*>([^<]*)</property>`).exec(body); return r ? xmlUnescape(r[1]).trim() : ''; };
      const sqlCmd = prop('SqlCommand'), rowset = prop('OpenRowset') || prop('TableOrViewName');
      if (/Destination/i.test(cls) || /Destination/i.test(cname)) { if (rowset) dests.push({ table: rowset, cname }); }
      else if (/Source|DataReader/i.test(cls)) { if (sqlCmd) sources.push({ sql: sqlCmd, cname }); else if (rowset) sources.push({ sql: `SELECT * FROM ${rowset}`, cname }); }
    }
    const task = nameBefore(pm.index);
    const src = sources[0];
    const parts = [];
    const asSource = sq => { const t = sq.trim().replace(/;\s*$/, ''); if (/^EXEC(UTE)?\b/i.test(t)) return { exec: t.replace(/\bWITH\s+RESULT\s+SETS\b[\s\S]*$/i, '').trim() }; return { select: t }; };
    for (const d of dests) {
      if (!src) { parts.push(`INSERT INTO ${d.table} SELECT * FROM __ssis_kaynak`); continue; }
      const a = asSource(src.sql);
      parts.push(a.exec ? `INSERT INTO ${d.table}\n${a.exec}` : `INSERT INTO ${d.table}\nSELECT * FROM (\n${a.select}\n) kaynak`);
    }
    if (!dests.length) for (const s of sources) parts.push(s.sql);
    for (const s of sources.slice(1)) parts.push(s.sql);
    if (parts.length) out.push({ name: `${name} › ${task}`, sql: parts.join(';\n') + ';', origin: { kind: 'ssis', file: name, part: task } });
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

export function extractEmbedded(name, text) {
  if (/\.tmdl$/i.test(name)) return fromTmdl(name, text);
  if (/\.(bim|pbix|pbit)$/i.test(name)) return fromBim(name, text);
  if (/\.dtsx$/i.test(name)) return fromDtsx(name, text);
  if (/\.rdlc?$/i.test(name)) return fromRdl(name, text);
  return [];
}
