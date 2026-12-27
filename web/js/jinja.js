// dbt / Jinja ön işleme.
// Amaç: {{ ref('x') }}, {{ source('a','b') }}, {% if %} gibi şablon parçalarını, satır ve konumlar
// değişmeden okunabilir SQL'e çevirmek. Her parça aynı uzunlukta metinle değiştirilir; satır sonları korunur,
// böylece bulguların satır numaraları dosyadaki satırla aynı kalır.

import { TR_FOLD, trFold } from './fold.js';
export const JINJA_RE = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/;
export const hasJinja = sql => /\{\{[\s\S]*?\}\}|\{%-?\s*(if|for|set|macro|call|config|snapshot|materialization)\b/.test(sql);

// Gün, ay gibi tarih parçası adları tırnaktan çıkarılınca sütun sanılmasın
const DATE_PARTS = new Set(['day', 'week', 'month', 'quarter', 'year', 'hour', 'minute', 'second', 'millisecond', 'dayofweek', 'isoweek']);

// Metni, kaplayacağı yerin uzunluğuna eşitler; yer yetmezse yedeği (ör. NULL) kullanır. Satır sonları yerinde kalır.
function fit(orig, text, fallback = '') {
  const nl = (orig.match(/\n/g) || []).length, room = orig.length - nl;
  const t = text.length <= room ? text : fallback.length <= room ? fallback : '';
  // Metin ilk satıra yazılır, satır sonları ardından gelir; toplam uzunluk ve satır sayısı aynı kalır
  return t + '\n'.repeat(nl) + ' '.repeat(orig.length - nl - t.length);
}
const blank = s => s.replace(/[^\n]/g, ' ');
const unq = s => s.trim().replace(/^['"]|['"]$/g, '');

const temizAd = v => /^[\w.$-]+$/.test(v) ? v : v.replace(/[^\w.]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
function args(src) {
  const out = []; let cur = '', dep = 0, q = null;
  for (const ch of src) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) dep++; if (')]}'.includes(ch)) dep--;
    if (ch === ',' && dep === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(a => !/^\w+\s*=/.test(a)); // ad=değer biçimli seçenekler (ör. version=2) atlanır
}

// {{ … }} ifadesinin SQL karşılığı. ctx: parçanın tek başına bir alt sorgu gövdesi olup olmadığı.
function expr(inner, ctx, model) {
  let s = inner.trim().replace(/^-|-$/g, '').trim();
  let m;
  // ref('a') if kosul else ref('b'): {% if %} gibi ilk dal okunur
  if ((m = /^((?:ref|source)\s*\((?:[^()'"]|'[^']*'|"[^"]*")*\))\s+if\s/.exec(s))) s = m[1];
  if ((m = /^ref\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]); return temizAd(unq(a[a.length - 1] || 'model')); }
  if ((m = /^source\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]).map(unq); return a.slice(0, 2).map(x => /^\d/.test(x) ? '`' + x + '`' : x).join('.'); }
  if ((m = /^'([^']*)'(\s+if\s[^]*)?$|^"([^"]*)"(\s+if\s[^]*)?$/.exec(s))) return /\bnot\s+loop\.last\b/.test(s) ? '' : (m[1] ?? m[3]).trim(); // {{ ' as ad' if loop.first else '' }}
  if (/^config\s*\(/.test(s)) return '';
  if (s === 'this' || /^this\./.test(s)) return model || 'this_model';
  if ((m = /^var\s*\(([\s\S]*)\)$/.exec(s))) return 'NULL';
  if (/^(is_incremental|target|env_var|adapter|run_query|log|return|exceptions)\b/.test(s)) return 'NULL';
  // Gövdenin tamamını üreten makro (dbt.date_spine, dbt_utils.union_relations…): yer tutucu sorgu
  if (ctx === 'body') { const n = (/^([\w.]+)/.exec(s) || [, 'macro'])[1].split('.').pop(); return `select * from ${n}()`; }
  if ((m = /^([\w.]+)\s*\(([\s\S]*)\)$/.exec(s))) {
    const name = m[1].split('.').pop();
    const a = args(m[2]).map(x => {
      const v = unq(x);
      if (/^['"]/.test(x) && /^[A-Za-z_][\w.]*$/.test(v) && !DATE_PARTS.has(v.toLowerCase().replace(TR_FOLD, trFold))) return v; // 'sutun' → sutun (soy kaybolmasın)
      return /[[{~|]/.test(x) ? 'NULL' : x.replace(/"/g, "'");
    });
    return `${name}(${a.join(', ')})`;
  }
  if (/^[A-Za-z_][\w.]*$/.test(s)) return 'NULL';
  return 'NULL';
}

const YAN = /\b(select|from|where|on|join|having|partition\s+by|group\s+by|order\s+by|when|then|else)\b/gi;
const ANAHTAR = /\b(select|distinct|all|as|and|or|not|by|on|when|then|else|case|in|is|like|between|over|from|join|where|union|intersect|except|having|limit|end|desc|asc)$/i;
// Makronun ya da değişkenin ürettiği metin bilinmez; yerine konan parça bulunduğu yere uymalı, yoksa kalan sorgu okunamaz.
// Tamamlanmış bir değerin ardından gelen parça sütun değil ek yan tümcedir: seçim listesinde virgüllü makro, iki sorgu arasında UNION, ötekiler boş.
function yerlestir(r, out, sql, bas, son, degisken) {
  let once = ''; for (let k = out.length - 1; k >= 0 && once.length < 4000; k--) once = out[k] + once;
  once = once.replace(/--[^\n]*|\/\*[^]*?\*\//g, ' ');
  const bitisik = /\S$/.test(sql.slice(0, bas)) && !/[(,)]$/.test(sql.slice(0, bas)); once = once.replace(/\s+$/, '');
  let sonra = sql.slice(son, son + 2000).replace(/^(\s+|\{[%#][^]*?[%#]\}|--[^\n]*(\n|$))+/, x => /\{%-?\s*(elif|else)\b/.test(x) ? ';' : ''); if (sonra[0] === ';') sonra = ''; // ardındaki dal okunmuyor
  const makro = /^([\w]+)\(/.exec(r);
  if (/\.$/.test(once) || (/\bas$/i.test(once) && !bitisik)) { const a = /^\w+\((\w+)[),]/.exec(r); return a && a[1] !== 'NULL' ? a[1] : makro ? makro[1] : r === 'NULL' ? degisken || 'ad' : r; } // takma ad, sütun adı ya da tür
  if (r === 'NULL' && degisken && sql[son] === '.' && sql[bas - 1] !== "'") return degisken; // {{ proje }}.{{ sema }}.tablo
  if (bitisik) return r;
  if (!once || /;$/.test(once)) return !sonra || /^[;{]/.test(sonra) ? (makro ? `select * from ${makro[1]}()` : '') : r; // tek başına makro
  if (!/[\w)"`'\]*]$/.test(once) || ANAHTAR.test(once)) return r;
  if (makro && /^(select|with)\b/i.test(sonra)) return /except|minus/i.test(makro[1]) ? 'EXCEPT' : /intersect/i.test(makro[1]) ? 'INTERSECT' : 'UNION';
  if (/^['"\d]/.test(sonra)) return '=';
  const y = once.match(YAN);
  return makro && y && /^(select|partition|group)/i.test(y[y.length - 1]) ? ',' + r : '';
}

// Ana dönüşüm. Dönüş: { sql, jinja: bool, refs: [...], sources: [...] }
export function dbtJinja(sql, model) {
  if (!JINJA_RE.test(sql)) return { sql, jinja: false, refs: [], sources: [] };
  const refs = [], sources = [];
  const out = []; let i = 0;
  const stack = []; // {kind, skip} — if: ilk dal tutulur, else/elif dalları boşaltılır; macro/test gövdeleri boşaltılır
  const listeler = new Set();
  const skipping = () => stack.some(f => f.skip);
  const re = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g;
  let m;
  while ((m = re.exec(sql))) {
    const before = sql.slice(i, m.index);
    out.push(skipping() ? blank(before) : before);
    const tok = m[0]; i = m.index + tok.length;
    if (tok.startsWith('{#')) { out.push(blank(tok)); continue; }
    if (tok.startsWith('{%')) {
      const body = tok.slice(2, -2).replace(/^-|-$/g, '').trim();
      const kw = (/^(\w+)/.exec(body) || [])[1] || '';
      if (['if', 'for', 'call', 'filter', 'raw'].includes(kw)) { const l = kw === 'for' ? /\bin\s+([\w.]+)\s*$/.exec(body) : null; if (l) listeler.add(l[1]);
        const bos = kw === 'if' ? /^if\s+(?:not\s+([\w.]+)|([\w.]+)\s*\|\s*length\s*==\s*0)\s*$/.exec(body) : null; // liste boşsa: gövdesi okunan döngünün öteki seçeneği
        const son = !!bos && ((bos[1] || bos[2]) === 'loop.last' || listeler.has(bos[1] || bos[2])); stack.push({ kind: kw, skip: son, ters: son }); } // döngü gövdesi bir kez okunur: son tur, ayraçsız
      else if (['macro', 'test', 'materialization', 'docs', 'snapshot'].includes(kw)) stack.push({ kind: kw, skip: kw !== 'snapshot' });
      else if (kw === 'elif' || kw === 'else') { const f = stack[stack.length - 1]; if (f && f.kind === 'if') f.skip = !f.ters || kw === 'elif'; else if (f && f.kind === 'for') f.skip = true; } // for … else: liste boşsa çalışan dal
      else if (/^end/.test(kw)) stack.pop();
      out.push(blank(tok)); continue;
    }
    if (skipping()) { out.push(blank(tok)); continue; }
    const inner = tok.slice(2, -2);
    const prev = sql.slice(0, m.index).replace(/\s+$/, '').slice(-1), next = sql.slice(i).replace(/^\s+/, '')[0];
    const ctx = prev === '(' && next === ')' && /\bas\s*\($/i.test(sql.slice(0, m.index).replace(/\s+$/, '')) ? 'body' : 'expr';
    let r;
    const ilk = /^\s*-?\s*((?:ref|source)\s*\((?:[^()'"]|'[^']*'|"[^"]*")*\))\s+if\s/.exec(inner);
    const rm = /^\s*-?\s*ref\s*\(([\s\S]*)\)\s*-?\s*$/.exec(ilk ? ilk[1] : inner); if (rm) { const a = args(rm[1]); refs.push(unq(a[a.length - 1] || '')); }
    const sm = /^\s*-?\s*source\s*\(([\s\S]*)\)\s*-?\s*$/.exec(inner); if (sm) sources.push(args(sm[1]).map(unq).slice(0, 2).join('.'));
    r = expr(inner, ctx, model);
    if (ctx !== 'body' && !rm && !sm && !/^\s*-?\s*['"]/.test(inner)) r = yerlestir(r, out, sql, m.index, i, (/^\s*-?\s*([A-Za-z_]\w*)\s*-?\s*$/.exec(inner) || [])[1]);
    // Ardına bitişik ek varsa (as {{ yontem }}_tutar) ad ile ek arasında boşluk kalmaz
    if (/\w/.test(sql[i] || '') && /^\w+$/.test(r) && !tok.includes('\n') && r.length < tok.length) { out.push(/\w/.test(sql[m.index - 1] || '') ? r.padEnd(tok.length, '_') : r.padStart(tok.length)); continue; }
    out.push(fit(tok, r, ctx === 'body' ? 'select * from m()' : 'NULL'));
  }
  const rest = sql.slice(i); out.push(skipping() ? blank(rest) : rest);
  return { sql: out.join(''), jinja: true, refs, sources };
}

// dbt model dosyası mı? (models/ altında ya da Jinja içeren, tek SELECT/WITH gövdeli dosya)
export function dbtModelName(path) {
  const base = String(path || '').split(/[\\/]/).pop().replace(/\.sql$/i, '');
  return /^[A-Za-z_][\w]*$/.test(base) ? base : null;
}
export const isSelectBody = sql => /^\s*(with|select|\()/i.test(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' '));
