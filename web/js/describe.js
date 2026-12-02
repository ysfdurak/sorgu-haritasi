// Sütun ve tablo açıklamaları (iş sözlüğü).
// Kaynaklar: SQL Server MS_Description (sp_addextendedproperty), COMMENT ON COLUMN/TABLE (PostgreSQL, Oracle, Snowflake),
// sütun tanımındaki COMMENT '…' (MySQL, Snowflake, Databricks) ve BigQuery OPTIONS(description="…").
// Anahtar: "tablo.sütun" ya da tablo için "tablo" (küçük harf, şema öneki atılır; çakışma olmasın diye tam ad da tutulur).

import { TR_FOLD, trFold } from './fold.js';
const unbr = s => String(s || '').trim().replace(/^[\["`]|[\]"`]$/g, '');
const lastPart = s => unbr(String(s).split('.').pop());
const strLit = s => { const m = /^N?'((?:[^']|'')*)'$/s.exec(String(s).trim()) || /^"((?:[^"]|"")*)"$/s.exec(String(s).trim()); return m ? m[1].replace(/''/g, "'").replace(/""/g, '"') : null; };

// Ad listesindeki tırnaklı/köşeli parçaları ayırır: [dbo].[Orders] → ['dbo','Orders']
const nameParts = s => (String(s).match(/\[[^\]]+\]|"[^"]+"|`[^`]+`|[^.\s]+/g) || []).map(unbr);

function put(map, table, column, text, how) {
  if (!table || !text) return;
  const t = lastPart(table).toLowerCase().replace(TR_FOLD, trFold), key = column ? `${t}.${unbr(column).toLowerCase().replace(TR_FOLD, trFold)}` : t;
  if (!map.has(key)) map.set(key, { table: lastPart(table), column: column ? unbr(column) : null, text: text.trim(), how });
}

export function descriptions(sql) {
  const map = new Map();
  if (!sql || !/MS_Description|COMMENT|description/i.test(sql)) return map;
  const src = String(sql);
  // 0.6.0: şema sorgusu çıktısı (TABLE_NAME, COLUMN_NAME, …, DESCRIPTION başlıklı tablo)
  const first = src.split(/\r?\n/, 1)[0] || '';
  if (/column_name/i.test(first) && /description|aciklama|açıklama|comment/i.test(first)) {
    const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : first.includes('|') ? '|' : ',';
    const head = first.split(sep).map(h => h.trim().replace(/^["']|["']$/g, '').toLowerCase().replace(TR_FOLD, trFold));
    const ti = head.indexOf('table_name'), ci = head.indexOf('column_name'), di = head.findIndex(h => /^(description|aciklama|açıklama|comment)$/.test(h));
    if (ti >= 0 && ci >= 0 && di >= 0) for (const l of src.split(/\r?\n/).slice(1)) { const f = l.split(sep); const d = f.slice(di).join(sep).trim().replace(/^["']|["']$/g, ''); if (d && !/^(null)?$/i.test(d)) put(map, f[ti].trim(), f[ci].trim(), d, 'şema sorgusu'); }
  }

  // 1) sp_addextendedproperty — adlı (@name = …) ya da sıralı parametreler
  const spRe = /\bsp_(?:add|update)extendedproperty\b\]?([\s\S]*?)(?=;|\n\s*GO\b|\bEXEC(?:UTE)?\b|$)/gi;
  let m;
  while ((m = spRe.exec(src))) {
    const body = m[1];
    const vals = []; const named = {};
    const argRe = /(@\w+)\s*=\s*(N?'(?:[^']|'')*'|\[[^\]]+\]|[\w.]+)|(N?'(?:[^']|'')*'|\[[^\]]+\]|[A-Za-z_][\w]*)/gi; let a;
    while ((a = argRe.exec(body))) { const v = a[1] ? a[2] : a[3]; const val = strLit(v) ?? (/^NULL$/i.test(v) ? null : unbr(v)); if (a[1]) named[a[1].toLowerCase().replace(TR_FOLD, trFold)] = val; else vals.push(val); }
    const get = (k, i) => named[k] ?? vals[i];
    if (String(get('@name', 0)).toLowerCase().replace(TR_FOLD, trFold) !== 'ms_description') continue;
    const value = get('@value', 1), l1 = String(get('@level1type', 4) || '').toUpperCase(), l1n = get('@level1name', 5);
    const l2 = String(get('@level2type', 6) || '').toUpperCase(), l2n = get('@level2name', 7);
    if (!/TABLE|VIEW/.test(l1) || !l1n) continue;
    if (l2 === 'COLUMN' && l2n) put(map, l1n, l2n, value, 'MS_Description'); else if (!l2) put(map, l1n, null, value, 'MS_Description');
  }

  // 2) COMMENT ON COLUMN a.b.c IS '…' / COMMENT ON TABLE a.b IS '…'
  const coRe = /\bCOMMENT\s+ON\s+(COLUMN|TABLE|VIEW)\s+([\w."\[\]`$]+)\s+IS\s+('(?:[^']|'')*'|\$\$[\s\S]*?\$\$)/gi;
  while ((m = coRe.exec(src))) {
    const parts = nameParts(m[2]); const text = m[3].startsWith('$$') ? m[3].slice(2, -2) : strLit(m[3]);
    if (m[1].toUpperCase() === 'COLUMN') { if (parts.length >= 2) put(map, parts[parts.length - 2], parts[parts.length - 1], text, 'COMMENT ON'); }
    else put(map, parts[parts.length - 1], null, text, 'COMMENT ON');
  }

  // 3) CREATE TABLE … ( sütun tür … COMMENT '…', … ) COMMENT = '…'  ve BigQuery OPTIONS(description="…")
  const ctRe = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL|LOCAL|TEMP\w*|TRANSIENT|EXTERNAL)\s+)*TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w."\[\]`$-]+)\s*\(/gi;
  while ((m = ctRe.exec(src))) {
    const table = nameParts(m[1]).pop();
    // dengeli parantez gövdesi
    let i = ctRe.lastIndex, dep = 1, q = null; const start = i;
    for (; i < src.length && dep > 0; i++) { const c = src[i]; if (q) { if (c === q) { if (src[i + 1] === q) i++; else q = null; } continue; } if (c === "'" || c === '"' || c === '`') q = c; else if (c === '(') dep++; else if (c === ')') dep--; }
    const body = src.slice(start, i - 1);
    // üst düzey virgüllere böl
    const items = []; let cur = '', d = 0; q = null;
    for (let k = 0; k < body.length; k++) { const c = body[k]; if (q) { cur += c; if (c === q) q = null; continue; } if (c === "'" || c === '"' || c === '`') q = c; if (c === '(') d++; if (c === ')') d--; if (c === ',' && d === 0) { items.push(cur); cur = ''; continue; } cur += c; }
    if (cur.trim()) items.push(cur);
    for (const it of items) {
      const col = (/^\s*([\w$]+|"[^"]+"|`[^`]+`|\[[^\]]+\])/.exec(it) || [])[1];
      if (!col || /^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|INDEX|KEY)$/i.test(unbr(col))) continue;
      const c1 = /\bCOMMENT\s*=?\s*('(?:[^']|'')*')/i.exec(it); if (c1) put(map, table, col, strLit(c1[1]), 'COMMENT');
      const c2 = /\bdescription\s*=\s*("(?:[^"]|"")*"|'(?:[^']|'')*')/i.exec(it); if (c2) put(map, table, col, strLit(c2[1]), 'OPTIONS');
    }
    const tail = src.slice(i, i + 400).split(/;|\n\s*\n/)[0];
    const tc = /^\s*(?:[\w\s=]*?)\bCOMMENT\s*=?\s*('(?:[^']|'')*')/i.exec(tail); if (tc) put(map, table, null, strLit(tc[1]), 'COMMENT');
  }
  return map;
}

// Bir sütunun açıklaması: önce tablo.sütun, yoksa boş
export function describeColumn(map, table, column) {
  if (!map || !table || !column) return null;
  const e = map.get(`${lastPart(table).toLowerCase().replace(TR_FOLD, trFold)}.${unbr(column).toLowerCase().replace(TR_FOLD, trFold)}`);
  return e ? e.text : null;
}
export function describeTable(map, table) { const e = map && table ? map.get(lastPart(table).toLowerCase().replace(TR_FOLD, trFold)) : null; return e ? e.text : null; }
