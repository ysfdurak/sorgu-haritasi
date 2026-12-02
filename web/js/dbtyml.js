// dbt belge dosyaları: schema.yml (models / sources / seeds / snapshots → description, columns, data_tests) ve
// {% docs ad %}…{% enddocs %} blokları (.md). Tam YAML değil, dbt dosyalarında kullanılan alt küme okunur:
// girintili eşlemler, "- " listeleri, düz/tırnaklı değerler, | ve > blok metinleri, [a, b] satır içi listeler.

import { TR_FOLD, trFold } from './fold.js';
function scalar(v) {
  v = v.trim();
  if (v === '' ) return null;
  if (/^'(.*)'$/s.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^"(.*)"$/s.test(v)) return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  if (/^\[(.*)\]$/s.test(v)) return v.slice(1, -1).split(',').map(x => scalar(x)).filter(x => x != null);
  if (/^\{.*\}$/s.test(v)) return {};
  if (/^(true|false)$/i.test(v)) return /^true$/i.test(v);
  return v.replace(/\s+#.*$/, '');
}

// Satırlar: { ind, text } (yorum ve boş satırlar atlanır; blok metinleri ham kalır)
export function parseYaml(src) {
  const lines = String(src).replace(/\r/g, '').replace(/\t/g, '  ').split('\n');
  let i = 0;
  const indOf = l => l.length - l.trimStart().length;
  const skip = () => { while (i < lines.length && (/^\s*(#.*)?$/.test(lines[i]) || /^---\s*$/.test(lines[i]))) i++; };
  function block(parentInd, style) {
    const out = []; let ind = -1;
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*$/.test(l)) { out.push(''); i++; continue; }
      const d = indOf(l); if (d <= parentInd) break;
      if (ind < 0) ind = d;
      out.push(l.slice(Math.min(ind, d))); i++;
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return style === '|' ? out.join('\n') : out.join('\n').replace(/([^\n])\n(?!\n)/g, '$1 ').trim();
  }
  function value(rest, keyInd) {
    const r = rest.trim();
    if (/^[|>][-+]?\d*$/.test(r)) { i++; return block(keyInd, r[0]); }
    if (r !== '') { i++; return scalar(r); }
    i++; skip();
    if (i >= lines.length) return null;
    const d = indOf(lines[i]);
    if (d > keyInd || (d === keyInd && /^\s*-(\s|$)/.test(lines[i]))) return node(d);
    return null;
  }
  function node(ind) {
    skip(); if (i >= lines.length) return null;
    if (/^\s*-(\s|$)/.test(lines[i])) {
      const arr = [];
      while (i < lines.length) {
        skip(); if (i >= lines.length) break;
        const l = lines[i]; const d = indOf(l);
        if (d !== ind || !/^\s*-(\s|$)/.test(l)) break;
        const after = l.slice(d + 1); const sp = after.length - after.trimStart().length; const inner = after.trimStart();
        if (!inner) { i++; skip(); arr.push(i < lines.length && indOf(lines[i]) > d ? node(indOf(lines[i])) : null); continue; }
        if (/^[^'"\[{][^:]*:(\s|$)/.test(inner) || /^['"][^'"]+['"]\s*:(\s|$)/.test(inner)) {
          // "- ad: x" → aynı girintide devam eden bir eşlem; satırı eşlem satırı gibi yeniden yaz
          lines[i] = ' '.repeat(d + 1 + sp) + inner; arr.push(node(d + 1 + sp));
        } else { arr.push(scalar(inner)); i++; }
      }
      return arr;
    }
    const obj = {};
    while (i < lines.length) {
      skip(); if (i >= lines.length) break;
      const l = lines[i]; const d = indOf(l);
      if (d !== ind) break;
      const m = /^\s*(['"]?)([^'":]+?)\1\s*:(\s+|$)(.*)$/.exec(l);
      if (!m) { i++; continue; }
      obj[m[2].trim()] = value(m[4], d);
    }
    return obj;
  }
  skip();
  return i < lines.length ? node(indOf(lines[i])) : null;
}

// {% docs ad %} … {% enddocs %}
export function docBlocks(text) {
  const out = new Map();
  for (const m of String(text).matchAll(/\{%-?\s*docs\s+([\w.]+)\s*-?%\}([\s\S]*?)\{%-?\s*enddocs\s*-?%\}/g)) out.set(m[1], m[2].trim());
  return out;
}

// Açıklama metnindeki {{ doc('ad') }} başvurularını çözer
const resolveDoc = (s, docs) => s == null ? null : String(s).replace(/\{\{\s*doc\(\s*['"]([\w.]+)['"]\s*\)\s*\}\}/g, (_, k) => docs.get(k) || docs.get(k.split('.').pop()) || k).trim();

const testNames = list => (Array.isArray(list) ? list : []).map(t => typeof t === 'string' ? t : t && typeof t === 'object' ? Object.keys(t)[0] : '').filter(Boolean).map(t => t.split('.').pop());

// Dönüş: { descriptions: [{ table, column, text, how }], tests: Map(model → Map(col → Set(test))) }
export function dbtDocs(ymlTexts, mdTexts = []) {
  const docs = new Map(); for (const t of mdTexts) for (const [k, v] of docBlocks(t)) docs.set(k, v);
  const descriptions = [], tests = new Map();
  const addTests = (table, col, list) => { const n = testNames(list); if (!n.length) return; if (!tests.has(table)) tests.set(table, new Map()); const m = tests.get(table); if (!m.has(col)) m.set(col, new Set()); n.forEach(x => m.get(col).add(x)); };
  const entity = (e, tableName) => {
    if (!e || typeof e !== 'object') return;
    const d = resolveDoc(e.description, docs); if (d) descriptions.push({ table: tableName, column: null, text: d, how: 'dbt' });
    for (const c of Array.isArray(e.columns) ? e.columns : []) {
      if (!c || !c.name) continue;
      const cd = resolveDoc(c.description, docs); if (cd) descriptions.push({ table: tableName, column: String(c.name), text: cd, how: 'dbt' });
      addTests(tableName, String(c.name).toLowerCase().replace(TR_FOLD, trFold), [...(c.data_tests || []), ...(c.tests || [])]);
      if (c.constraints) for (const k of c.constraints) { if (k && k.type === 'not_null') addTests(tableName, String(c.name).toLowerCase().replace(TR_FOLD, trFold), ['not_null']); if (k && (k.type === 'unique' || k.type === 'primary_key')) addTests(tableName, String(c.name).toLowerCase().replace(TR_FOLD, trFold), ['unique', 'not_null']); }
    }
  };
  for (const t of ymlTexts) {
    let y; try { y = parseYaml(t); } catch { continue; }
    if (!y || typeof y !== 'object') continue;
    for (const k of ['models', 'seeds', 'snapshots']) for (const e of Array.isArray(y[k]) ? y[k] : []) if (e && e.name) entity(e, String(e.name));
    for (const s of Array.isArray(y.sources) ? y.sources : []) for (const tb of Array.isArray(s && s.tables) ? s.tables : []) if (tb && tb.name) entity(tb, `${s.name}.${tb.identifier || tb.name}`);
  }
  return { descriptions, tests };
}
