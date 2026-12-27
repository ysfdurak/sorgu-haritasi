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
  if ((m = /^ref\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]); return unq(a[a.length - 1] || 'model'); }
  if ((m = /^source\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]).map(unq); return a.slice(0, 2).join('.'); }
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
      return x.replace(/"/g, "'");
    });
    return `${name}(${a.join(', ')})`;
  }
  if (/^[A-Za-z_][\w.]*$/.test(s)) return 'NULL';
  return 'NULL';
}

const YAN = /\b(select|from|where|on|join|having|partition\s+by|group\s+by|order\s+by|when|then|else)\b/gi;
const ANAHTAR = /\b(select|distinct|all|as|and|or|not|by|on|when|then|else|case|in|is|like|between|over|from|join|where|union|intersect|except|having|limit|end|desc|asc)$/i;
function virgulEksik(once) {
  const t = once.replace(/--[^\n]*|\{[%#][\s\S]*?[%#]\}/g, ' ').replace(/\s+$/, '');
  if (!/[\w")`]$/.test(t) || ANAHTAR.test(t)) return false;
  const y = t.match(YAN); return !!y && /^(select|partition|group)/i.test(y[y.length - 1]);
}

// Ana dönüşüm. Dönüş: { sql, jinja: bool, refs: [...], sources: [...] }
export function dbtJinja(sql, model) {
  if (!JINJA_RE.test(sql)) return { sql, jinja: false, refs: [], sources: [] };
  const refs = [], sources = [];
  const out = []; let i = 0;
  const stack = []; // {kind, skip} — if: ilk dal tutulur, else/elif dalları boşaltılır; macro/test gövdeleri boşaltılır
  let liste = -1; // seçim listesindeki son makronun bittiği yer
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
      if (['if', 'for', 'call', 'filter', 'raw'].includes(kw)) stack.push({ kind: kw, skip: false });
      else if (['macro', 'test', 'materialization', 'docs', 'snapshot'].includes(kw)) stack.push({ kind: kw, skip: kw !== 'snapshot' });
      else if (kw === 'elif' || kw === 'else') { const f = stack[stack.length - 1]; if (f && f.kind === 'if') f.skip = true; }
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
    // Seçim listesinde art arda iki makro (fill_staging_columns(…) ⏎ apply_source_relation(…)) ya da sütundan sonra virgülsüz makro
    // (source_relation ⏎ fill_pass_through_columns(…), PARTITION BY id partition_by_source_relation(…)): makro kendi virgülünü üretir
    const makro = /^[\w.]+\(/.test(r) && !rm;
    if (makro && liste === i - tok.length - (sql.slice(0, m.index).length - sql.slice(0, m.index).replace(/\s+$/, '').length)) r = ',' + r;
    else if (makro && virgulEksik(sql.slice(Math.max(0, m.index - 4000), m.index))) r = ',' + r;
    if (makro && (/(\bselect|\bdistinct|,)$/i.test(sql.slice(0, m.index).replace(/\s+$/, '')) || r[0] === ',')) liste = i;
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
