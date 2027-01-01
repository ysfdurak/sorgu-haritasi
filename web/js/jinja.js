// dbt / Jinja ön işleme.
// Amaç: {{ ref('x') }}, {{ source('a','b') }}, {% if %} gibi şablon parçalarını, satır ve konumlar
// değişmeden okunabilir SQL'e çevirmek. Her parça aynı uzunlukta metinle değiştirilir; satır sonları korunur,
// böylece bulguların satır numaraları dosyadaki satırla aynı kalır.

import { TR_FOLD, trFold } from './fold.js';
// {{ config(post_hook='{{ gizle() }}') }}: tırnak içindeki }} parçayı bitirmez. Tırnaklar dengesizse (it's) ilk }} alınır.
function sonu(sql, bas) {
  const ilk = sql.indexOf('}}', bas + 2); if (ilk < 0) return -1;
  let q = '';
  for (let j = bas + 2; j < sql.length; j++) {
    const c = sql[j];
    if (q) { if (c === '\\') j++; else if (c === q) q = ''; } else if (c === "'" || c === '"') q = c; else if (c === '}' && sql[j + 1] === '}') return sql[j + 2] === '}' ? j + 3 : j + 2;
  }
  return ilk + 2;
}
const yorumsuz = t => t.replace(/--[^\n]*(?:\n|$)|\/\*[^]*?\*\/|\{#[^]*?#\}/g, ' ');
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

// Makroya verilen değer: 'sutun' → sutun (soy kaybolmasın), iç çağrı → iç çağrı, içinde tırnak ya da süzgeç olan → bilinmez
function deger(x) {
  const t = /^(['"])([^]*)\1$/.exec(x), v = unq(x);
  if (t && !t[2].includes(t[1])) return /^[A-Za-z_][\w.]*$/.test(v) && !DATE_PARTS.has(v.toLowerCase().replace(TR_FOLD, trFold)) ? v : /['"\\]/.test(t[2]) ? 'NULL' : `'${t[2]}'`;
  const m = /^([\w.]+)\s*\(([^]*)\)$/.exec(x);
  if (m) { const ad = m[1].split('.').pop(); return `${/^(?:safe_|try_)?cast$|^(?:try_)?convert$|^extract$/i.test(ad) ? ad + '_' : ad}(${args(m[2]).map(deger).join(', ')})`; }
  return /[[{~|'"]/.test(x) ? 'NULL' : x;
}
// {{ … }} ifadesinin SQL karşılığı. ctx: parçanın tek başına bir alt sorgu gövdesi olup olmadığı.
function expr(inner, ctx, model) {
  let s = inner.trim().replace(/^-|-$/g, '').trim();
  let m;
  // ref('a') if kosul else ref('b'): {% if %} gibi ilk dal okunur
  if ((m = /^((?:ref|source)\s*\((?:[^()'"]|'[^']*'|"[^"]*")*\))\s+if\s/.exec(s))) s = m[1];
  if ((m = /^ref\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]); return temizAd(unq(a[a.length - 1] || 'model')); }
  if ((m = /^source\s*\(([\s\S]*)\)$/.exec(s))) { const a = args(m[1]).map(unq); return a.slice(0, 2).map(x => /['"~+]/.test(x) ? temizAd(x) : /^\d|[^\w.$]/.test(x) ? '`' + x + '`' : x).join('.'); } // source('oneinch_' + ag, …): bilinen parçası
  if ((m = /^'([^']*)'(\s+if\s[^]*)?$|^"([^"]*)"(\s+if\s[^]*)?$/.exec(s))) return /\bnot\s+loop\.last\b/.test(s) ? '' : (m[1] ?? m[3]).trim(); // {{ ' as ad' if loop.first else '' }}
  if (/^config\s*\(/.test(s)) return '';
  if (s === 'this' || /^this\./.test(s)) return model || 'this_model';
  if ((m = /^var\s*\(([\s\S]*)\)$/.exec(s))) return 'NULL';
  if (/^(is_incremental|target|env_var|adapter|run_query|log|return|exceptions)\b/.test(s)) return 'NULL';
  // Gövdenin tamamını üreten makro (dbt.date_spine, dbt_utils.union_relations…): yer tutucu sorgu
  if (ctx === 'body') { const n = (/^([\w.]+)/.exec(s) || [, 'macro'])[1].split('.').pop(); return `select * from ${n}()`; }
  if ((m = /^([\w.]+)\s*\(([\s\S]*)\)$/.exec(s))) {
    const name = m[1].split('.').pop();
    const a = args(m[2]).map(deger);
    // Makro gövdesi bilinmez: safe_cast('tutar', type_numeric()) SQL'in CAST'i değildir, sıradan işlev gibi okunur
    if (/^(?:safe_|try_)?cast$|^(?:try_)?convert$|^extract$/i.test(name)) return `${name}_(${a.join(', ')})`;
    return `${name}(${a.join(', ')})`;
  }
  if (/^[A-Za-z_][\w.]*$/.test(s)) return 'NULL';
  return 'NULL';
}

const YAN = /\b(select|from|where|on|join|having|partition\s+by|group\s+by|order\s+by|when|then|else)\b/gi;
const ANAHTAR = /\b(select|distinct|all|as|and|or|not|by|on|when|then|else|case|in|is|like|between|over|from|join|where|union|intersect|except|having|limit|offset|interval|ilike|rlike|regexp|exists|any|some|using|set|values|into|minus|div|qualify|top|fetch\s+(?:first|next)|end|desc|asc)$/i;
// Bir değerin ardında yeni bir işlenen başlatmayan sözcükler: ardından bunlar geliyorsa aradaki parça işleç değil, ek yan tümcedir
const SURDUREN = /^(?:as|and|or|not|in|is|like|ilike|rlike|regexp|similar|between|over|from|join|inner|left|right|full|cross|natural|outer|lateral|on|using|where|group|order|having|union|intersect|except|minus|limit|offset|fetch|qualify|window|when|then|else|end|asc|desc|nulls|with|select|partition|rows|range|filter|within|collate|escape|at|for|option|returning|set|values|tablesample|pivot|unpivot|connect|start|sort|cluster|distribute)\b/i;
// Sondaki * seçim listesinin yıldızı mı (select *, t.*, a, *), yoksa çarpma mı?
const YILDIZ = /(?:^|[,.(]|\b(?:select|distinct|all|top\s+\d+|top\s*\(\s*\d+\s*\)))\s*\*$/i;
// Adın yanına ya da içine yazılan parça: makronun ürettiği ad bilinmez; ilk değişmez değeri, o yoksa makro adı yazılır
const adParca = (r, degisken) => { const m = /^(\w+)\((?:(\w+)[),])?/.exec(r); return m ? (m[2] && m[2] !== 'NULL' ? m[2] : m[1]) : r === 'NULL' ? degisken || 'ad' : r; };
// Metin "with a as ( … )" ile mi bitiyor: son parantez bir CTE gövdesi mi?
const cteSonu = once => { if (!/\)$/.test(once)) return false; let d = 0, k = once.length - 1; for (; k >= 0; k--) { if (once[k] === ')') d++; else if (once[k] === '(' && --d === 0) break; } return k > 0 && /(?:\bwith(?:\s+recursive)?|,)\s+["`\w]+\s*(?:\([^()]*\)\s*)?as\s*(?:(?:not\s+)?materialized\s*)?$/i.test(once.slice(Math.max(0, k - 300), k)); };
// Makronun ya da değişkenin ürettiği metin bilinmez; yerine konan parça bulunduğu yere uymalı, yoksa kalan sorgu okunamaz.
// Tamamlanmış bir değerin ardından gelen parça sütun değil ek yan tümcedir: seçim listesinde virgüllü makro, iki sorgu arasında UNION, ötekiler boş.
function yerlestir(r, out, sql, bas, son, degisken) {
  r = r.replace(/([(,]\s*)var(\s*\()/gi, '$1va_$2'); // m(var('x')): dbt değişkeni, VAR (varyans) toplaması değil
  let once = ''; for (let k = out.length - 1; k >= 0 && once.length < 4000; k--) once = out[k] + once;
  once = once.replace(/--[^\n]*|\/\*[^]*?\*\//g, ' ');
  const bitisik = /\S$/.test(sql.slice(0, bas)) && !/[(,)]$/.test(sql.slice(0, bas)); once = once.trimEnd();
  let sonra = sql.slice(son, son + 2000).replace(/^(\s+|\{[%#][^]*?[%#]\}|--[^\n]*(\n|$))+/, x => /\{%-?\s*(elif|else)\b/.test(x) ? ';' : ''); if (sonra[0] === ';') sonra = ''; // ardındaki dal okunmuyor
  const makro = /^([\w]+)\(/.exec(r);
  if (r === 'NULL' && /\bover\s*\($/i.test(once)) return ''; // over ({{ pencere }})
  if (/\.$/.test(once) || (/\bas$/i.test(once) && !bitisik)) return adParca(r, degisken); // takma ad, sütun adı ya da tür
  if (r === 'NULL' && degisken && sql[son] === '.' && sql[bas - 1] !== "'") return degisken; // {{ proje }}.{{ sema }}.tablo
  if (makro && (/\w/.test(sql[bas - 1] || '') || /[\w.(]/.test(sql[son] || ''))) return adParca(r); // s_{{ m() }}_t, {{ m('x') }}.tablo, {{ m() }}(sutun)
  if (r === 'NULL' && sql[son] === '(') return degisken || 'ad'; // {{ islev }}(sutun)
  if (r === 'NULL' && sql[son] === '.' && !/['"`\[]/.test(sql[bas - 1] || '')) { const y = once.match(YAN); if (y && !/^(from|join)$/i.test(y[y.length - 1])) return 'ad'; } // {{ var('takma') }}.sutun
  if (bitisik) return r;
  if (!once || /;$/.test(once)) return !sonra || /^[;{]/.test(sonra) ? (makro ? `select * from ${makro[1]}()` : '') : r; // tek başına makro
  if (!/[\w)"`'\]*]$/.test(once) || ANAHTAR.test(once) || (/\*$/.test(once) && !YILDIZ.test(once))) return r; // * çarpmaysa parça işlenendir
  if (makro && cteSonu(once)) return !sonra || /^;/.test(sonra) ? `select * from ${makro[1]}()` : ''; // with a as (…) {{ m() }}: makro ya kalan CTE'leri ya da son sorguyu üretir
  if (makro && /^(select|with)\b/i.test(sonra)) return /except|minus/i.test(makro[1]) ? 'EXCEPT' : /intersect/i.test(makro[1]) ? 'INTERSECT' : 'UNION';
  if (/^['"\d]/.test(sonra)) return '=';
  const y = once.match(YAN), yan = y ? y[y.length - 1].toLowerCase() : '';
  // İki işlenenin arasındaki parça işleçtir: where a {{ islec }} b · koşul tamamsa VE yerine geçer: a > 1 {{ baglac }} b > 2
  if (/^[\w"`(]/.test(sonra) && !SURDUREN.test(sonra) && !/\*$/.test(once)) {
    if (/^(where|on|having|when)$/.test(yan)) return /[<>=]|\b(?:is|in|like|between)\b/i.test(once.slice(Math.max(once.toLowerCase().lastIndexOf(yan), once.search(/\b(?:and|or)\b(?![^]*\b(?:and|or)\b)/i)))) ? 'AND' : '=';
    if (/^(select|then|else)$/.test(yan) && (sonra[0] === '(' || /^[\w"`]+\s*(?:\.|\(|as\b|[-+*\/%<>=|])/i.test(sonra))) return '+';
  }
  return makro && y && /^(select|partition|group)/i.test(y[y.length - 1]) ? ',' + r : '';
}

// Ana dönüşüm. Dönüş: { sql, jinja: bool, refs: [...], sources: [...] }
export function dbtJinja(sql, model) {
  if (!JINJA_RE.test(sql)) return { sql, jinja: false, refs: [], sources: [] };
  const refs = [], sources = [];
  const out = []; let i = 0, bekleyen = 0;
  const bosluk = []; // etiket, yorum ve okunmayan dalların yerleri: [baş, son]
  const bos = (metin, bas) => { const b = bosluk[bosluk.length - 1]; if (metin) { if (b && b[1] === bas) b[1] += metin.length; else bosluk.push([bas, bas + metin.length]); } return blank(metin); };
  const stack = []; // {kind, skip} — if: ilk dal tutulur, else/elif dalları boşaltılır; macro/test gövdeleri boşaltılır
  const listeler = new Set(), secim = new Map(); // koşul → doğru mu sayıldı: {% if is_incremental() %} where … {% endif %}{% if not is_incremental() %} where … {% endif %} çiftinin yalnız ilki okunur
  const skipping = () => stack.some(f => f.skip);
  const re = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g;
  let m;
  while ((m = re.exec(sql))) {
    let before = sql.slice(i, m.index);
    if (bekleyen) before = before.replace(/[ \t]/g, x => (bekleyen > 0 ? (bekleyen--, '\n') : x));
    out.push(skipping() ? bos(before, i) : before);
    let tok = m[0]; if (tok.startsWith('{{')) { const e = sonu(sql, m.index); if (e > m.index + tok.length) { tok = sql.slice(m.index, e); re.lastIndex = e; } } i = m.index + tok.length;
    if (tok.startsWith('{#')) { out.push(bos(tok, m.index)); continue; }
    if (tok.startsWith('{%')) {
      const body = tok.slice(2, -2).replace(/^-|-$/g, '').trim();
      const kw = (/^(\w+)/.exec(body) || [])[1] || '';
      if (['if', 'for', 'call', 'filter', 'raw'].includes(kw)) { const l = kw === 'for' ? /\bin\s+([\w.]+)\s*$/.exec(body) : null; if (l) listeler.add(l[1]);
        const dolu = kw === 'if' ? /^if\s+(?:not\s+([\w.]+)|([\w.]+)\s*\|\s*length\s*==\s*0)\s*$/.exec(body) : null; // liste boşsa: gövdesi okunan döngünün öteki seçeneği
        const kosul = kw === 'if' ? /^if\s+(not\s+)?([\w.]+\s*(?:\(\s*\))?)\s*$/.exec(body) : null; let ters2 = false;
        if (kosul && !/^loop\./.test(kosul[2]) && !listeler.has(kosul[2])) { const ad = kosul[2].replace(/\s/g, ''), dogru = !kosul[1]; if (!secim.has(ad)) { if (!skipping()) secim.set(ad, dogru); } else ters2 = secim.get(ad) !== dogru; }
        const ilkTur = kw === 'if' && /^if\s+(?:not\s+loop\.first|loop\.index0?\s*(?:>\s*[01]|!=\s*[01]|>=\s*[12]))\s*$/.test(body); // döngü gövdesi bir kez okunur: ilk turdur
        const son = ters2 || ilkTur || !!dolu && ((dolu[1] || dolu[2]) === 'loop.last' || listeler.has(dolu[1] || dolu[2])); stack.push({ kind: kw, skip: son, ters: son }); } // döngü gövdesi bir kez okunur: son tur, ayraçsız
      else if (kw === 'set' && !/=/.test(body)) stack.push({ kind: 'set', skip: true }); // {% set x %} … {% endset %}: gövde bir değişkene yazılır, bu sorgunun parçası değildir
      else if (['macro', 'test', 'materialization', 'docs', 'snapshot'].includes(kw)) stack.push({ kind: kw, skip: kw !== 'snapshot' });
      else if (kw === 'elif' || kw === 'else') { const f = stack[stack.length - 1]; if (f && f.kind === 'if') f.skip = !f.ters || kw === 'elif'; else if (f && f.kind === 'for') f.skip = true; } // for … else: liste boşsa çalışan dal
      else if (/^end/.test(kw)) stack.pop();
      out.push(bos(tok, m.index)); continue;
    }
    if (skipping()) { out.push(bos(tok, m.index)); continue; }
    const inner = tok.slice(2, -2);
    const oncesi = yorumsuz(sql.slice(Math.max(0, m.index - 2000), m.index)).trimEnd(), sonrasi = yorumsuz(sql.slice(i, i + 2000)).trimStart().startsWith(')');
    const ctx = sonrasi && /\bas\s*\($/i.test(oncesi) ? 'body' : 'expr';
    let r;
    const ilk = /^\s*-?\s*((?:ref|source)\s*\((?:[^()'"]|'[^']*'|"[^"]*")*\))\s+if\s/.exec(inner);
    const rm = /^\s*-?\s*ref\s*\(([\s\S]*)\)\s*-?\s*$/.exec(ilk ? ilk[1] : inner); if (rm) { const a = args(rm[1]); refs.push(unq(a[a.length - 1] || '')); }
    const sm = /^\s*-?\s*source\s*\(([\s\S]*)\)\s*-?\s*$/.exec(inner); if (sm) sources.push(args(sm[1]).map(unq).slice(0, 2).join('.'));
    r = expr(inner, ctx, model);
    if (ctx !== 'body' && !rm && !sm && !/^\s*-?\s*(?:'[^']*'|"[^"]*")\s*(?:-?\s*$|if\s)/.test(inner)) r = yerlestir(r, out, sql, m.index, i, (/^\s*-?\s*([A-Za-z_]\w*)\s*-?\s*$/.exec(inner) || [])[1]);
    // Ardına bitişik ek varsa (as {{ yontem }}_tutar) ad ile ek arasında boşluk kalmaz
    if (/\w/.test(sql[i] || '') && /^\w+$/.test(r) && r.length < tok.length) {
      const nl = (tok.match(/\n/g) || []).length;
      if (!/\w/.test(sql[m.index - 1] || '')) { out.push('\n'.repeat(nl) + r.padStart(tok.length - nl)); continue; }
      bekleyen += nl; out.push(r.padEnd(tok.length, '_')); continue; // adın ortasında satır sonu olamaz; ardındaki ilk boşluğa taşınır
    }
    out.push(fit(tok, r, ctx === 'body' ? 'select * from m()' : 'NULL'));
  }
  let rest = sql.slice(i); if (bekleyen) rest = rest.replace(/[ \t]/g, x => (bekleyen > 0 ? (bekleyen--, '\n') : x)); out.push(skipping() ? bos(rest, i) : rest);
  let metin = out.join('');
  // Adın ortasındaki etiket boşluk bırakırsa ad ikiye bölünür (stg_{% if x %}yeni{% endif %}_satis): iki yanı da ad harfiyse alt çizgiyle doldurulur
  const par = []; let son = 0;
  for (const [a, b] of bosluk) if (/\w/.test(metin[a - 1] || '') && /\w/.test(metin[b] || '') && !metin.slice(a, b).includes('\n')) { par.push(metin.slice(son, a), '_'.repeat(b - a)); son = b; }
  if (son) metin = par.join('') + metin.slice(son);
  return { sql: metin, jinja: true, refs, sources };
}

// dbt model dosyası mı? (models/ altında ya da Jinja içeren, tek SELECT/WITH gövdeli dosya)
export function dbtModelName(path) {
  const base = String(path || '').split(/[\\/]/).pop().replace(/\.sql$/i, '');
  return /^[A-Za-z_][\w]*$/.test(base) ? base : null;
}
export const isSelectBody = sql => /^\s*(with|select|\()/i.test(sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' '));
