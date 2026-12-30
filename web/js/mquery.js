// Power Query (M) izleyicisi: bir Power BI tablosunun sütunu, sorgunun adımlarından geriye doğru hangi kaynağın
// hangi sütununa çıkıyor? Yeniden adlandırma, seçme, birleştirme, genişletme, gruplama ve başka sorguya başvuru izlenir.
// Hiçbir şey çalıştırılmaz: M metni okunur, bilinen Table.* işlevlerinin sütunlara etkisi uygulanır.
// Tanınmayan işlev satır ve sütunları değiştirmiyor sayılır, sonuç "emin değil" (unsure) işaretlenir.
import { TR_FOLD, trFold } from './fold.js';
const low = s => String(s ?? '').toLowerCase().replace(TR_FOLD, trFold);

// ---------- Belirteçler ----------
const ESC = { lf: '\n', cr: '\r', tab: '\t', '#': '#' };
function str(src, i) { // src[i] === '"'
  let out = '', j = i + 1;
  while (j < src.length) {
    const c = src[j];
    if (c === '"') { if (src[j + 1] === '"') { out += '"'; j += 2; continue; } return [out, j + 1]; }
    if (c === '#' && src[j + 1] === '(') { const k = src.indexOf(')', j); if (k > 0 && k - j < 40) { for (const p of src.slice(j + 2, k).split(',')) { const x = p.trim(); out += ESC[x.toLowerCase()] ?? (/^[0-9a-f]{4,8}$/i.test(x) && parseInt(x, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(x, 16)) : ''); } j = k + 1; continue; } }
    out += c; j++;
  }
  return [out, j];
}
export function mTokens(src) {
  const T = []; let i = 0; const s = String(src || '');
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; continue; }
    if (c === '"') { const [v, e] = str(s, i); T.push({ t: 'str', v }); i = e; continue; }
    if (c === '#' && s[i + 1] === '"') { const [v, e] = str(s, i + 1); T.push({ t: 'id', v, q: true }); i = e; continue; }
    let m = /^#?[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*/u.exec(s.slice(i, i + 300));
    if (m) { T.push({ t: 'id', v: m[0] }); i += m[0].length; continue; }
    m = /^\d[\w.]*/.exec(s.slice(i, i + 60)); if (m) { T.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
    m = /^(=>|\.\.\.|\.\.|<>|<=|>=|\?\?|[^])/.exec(s.slice(i, i + 3)); T.push({ t: 'op', v: m[0] }); i += m[0].length;
  }
  return T;
}

// ---------- Ayrıştırıcı (izleme için yeterli alt küme) ----------
const BIN = new Set(['&', '+', '-', '*', '/', '=', '<>', '<', '>', '<=', '>=', '??', '..']), WBIN = new Set(['and', 'or', 'meta', 'as', 'is']);
export function parseM(src) {
  const T = mTokens(src); let i = 0, depth = 0;
  const op = v => T[i] && T[i].t === 'op' && T[i].v === v, kw = v => T[i] && T[i].t === 'id' && !T[i].q && T[i].v === v;
  const eat = v => { if (!op(v)) throw new Error('M: ' + v); i++; };
  const type = () => { // "type table [a = text]", "type {text}", "nullable text"
    if (kw('nullable') || kw('table') || kw('function')) { const f = T[i].v; i++; if (f === 'table' && !op('[')) return; if (f === 'function' && !op('(')) return; }
    if (op('[') || op('{') || op('(')) { let d = 0; do { if (op('[') || op('{') || op('(')) d++; else if (op(']') || op('}') || op(')')) d--; i++; } while (d && i < T.length); if (kw('as')) { i++; type(); } } else i++;
  };
  function expr() {
    if (++depth > 400) throw new Error('M: derin');
    try {
      if (kw('let')) {
        i++; const steps = [];
        while (i < T.length) { const n = T[i++].v; eat('='); steps.push([n, expr()]); if (op(',')) { i++; continue; } break; }
        if (!kw('in')) throw new Error('M: in'); i++;
        return { k: 'let', steps, body: expr() };
      }
      if (kw('if')) { i++; const c = expr(); if (!kw('then')) throw new Error('M: then'); i++; const a = expr(); if (!kw('else')) throw new Error('M: else'); i++; return { k: 'if', c, a, b: expr() }; }
      if (kw('try')) { i++; const a = expr(); let b = null; if (kw('otherwise') || kw('catch')) { i++; b = expr(); } return { k: 'try', a, b }; }
      if (kw('each')) { i++; return { k: 'fn', params: ['_'], body: expr() }; }
      if (op('(')) { // (a, optional b as text) as table => gövde
        let d = 0, j = i; do { if (T[j].t === 'op') { if (T[j].v === '(') d++; else if (T[j].v === ')') d--; } j++; } while (d && j < T.length);
        let k = j; if (T[k] && T[k].t === 'id' && T[k].v === 'as') { k++; while (T[k] && T[k].t === 'id') k++; }
        if (T[k] && T[k].t === 'op' && T[k].v === '=>') {
          const params = []; let q = i + 1; let start = true, dd = 0;
          for (; q < j - 1; q++) { const x = T[q]; if (x.t === 'op' && '([{'.includes(x.v)) dd++; if (x.t === 'op' && ')]}'.includes(x.v)) dd--; if (!dd && x.t === 'op' && x.v === ',') { start = true; continue; } if (start && x.t === 'id' && x.v !== 'optional') { params.push(x.v); start = false; } }
          i = k + 1; return { k: 'fn', params, body: expr() };
        }
      }
      let a = unary();
      while (T[i] && ((T[i].t === 'op' && BIN.has(T[i].v)) || (T[i].t === 'id' && !T[i].q && WBIN.has(T[i].v)))) {
        const o = T[i++].v; if (o === 'as' || o === 'is') { type(); continue; }
        a = { k: 'bin', op: o, a, b: /^(each|let|if|try)$/.test((T[i] || {}).v) ? expr() : unary() };
      }
      return a;
    } finally { depth--; }
  }
  function unary() {
    if (op('-') || op('+') || kw('not')) { i++; return { k: 'un', a: unary() }; }
    if (kw('type')) { i++; type(); return { k: 'type' }; }
    if (kw('error')) { i++; expr(); return { k: 'nil' }; }
    return post(prim());
  }
  function list(end) { const L = []; while (!op(end)) { if (i >= T.length) throw new Error('M: ' + end); L.push(expr()); if (op(',')) i++; } i++; return L; }
  function prim() {
    const t = T[i]; if (!t) throw new Error('M: son');
    if (t.t === 'str') { i++; return { k: 'str', v: t.v }; }
    if (t.t === 'num') { i++; return { k: 'num', v: t.v }; }
    if (op('@')) { i++; return prim(); }
    if (op('...')) { i++; return { k: 'nil' }; }
    if (op('(')) { i++; const e = expr(); eat(')'); return e; }
    if (op('{')) { i++; return { k: 'list', v: list('}') }; }
    if (op('[')) return bracket(null);
    if (t.t === 'id') { i++; if (!t.q && /^(null|true|false)$/.test(t.v)) return { k: 'nil' }; return { k: 'id', v: t.v }; }
    throw new Error('M: ' + t.v);
  }
  // [Ad] alan, [a = 1, b = 2] kayıt, [[a],[b]] izdüşüm. Alan adı tırnaksız ve boşluklu olabilir: [Order Date]
  function bracket(base) {
    i++;
    if (op(']')) { i++; return { k: 'rec', v: [] }; }
    if (op('[')) { const names = []; while (op('[')) { names.push(bracket(null).name); if (op(',')) i++; } eat(']'); return { k: 'proj', base, names }; }
    let n = '', first = true; const s = i;
    while (T[i] && !op(']') && !op('=')) { n += (first ? '' : ' ') + T[i].v; first = false; i++; }
    if (op(']')) { i++; return { k: 'field', base, name: n.replace(/ ([^\p{L}\p{N}_]) /gu, '$1') }; }
    i = s; const v = [];
    while (!op(']')) { let key = ''; while (T[i] && !op('=')) { key += (key ? ' ' : '') + T[i].v; i++; } eat('='); v.push([key, expr()]); if (op(',')) i++; if (i >= T.length) throw new Error('M: ]'); }
    i++; return { k: 'rec', v };
  }
  function post(a) {
    for (;;) {
      if (op('(')) { i++; a = { k: 'call', f: a, args: list(')') }; }
      else if (op('{')) { i++; const x = list('}'); if (op('?')) i++; a = { k: 'item', a, x: x[0] }; }
      else if (op('[')) { a = bracket(a); if (op('?')) i++; }
      else return a;
    }
  }
  return expr();
}

// ---------- Değerlendirme ----------
const OTHER = { t: 'other' };
const DB = /^(Sql|Oracle|PostgreSQL|MySQL|MariaDB|Snowflake|Databricks|DatabricksMultiCloud|GoogleBigQuery|AmazonRedshift|Teradata|DB2|Sybase|SapHana|Odbc|OleDb|AdoDotNet|Fabric|Lakehouse|Impala|Vertica|Synapse|PowerPlatform|Exasol|Dremio|Netezza|Informix)\./;
const PASS = /^Table\.(TransformColumnTypes|Sort|Buffer|StopFolding|ReorderColumns|ReplaceValue|FillDown|FillUp|PromoteHeaders|DemoteHeaders|ReverseRows|ReplaceErrorValues|SelectRows|Distinct|FirstN|LastN|Skip|RemoveFirstN|RemoveLastN|RemoveRows|Range|AlternateRows|RemoveRowsWithErrors|SelectRowsWithErrors|RemoveMatchingRows|Repeat|View|AddKey|ReplaceKeys|ReplaceRelationshipIdentity|ConformToPageReader|InsertRows|Profile|FindText|MaxN|MinN)$/;
const ROWS = /^Table\.(SelectRows|Distinct|FirstN|LastN|Skip|RemoveFirstN|RemoveLastN|RemoveRows|Range|AlternateRows|RemoveRowsWithErrors|RemoveMatchingRows|MaxN|MinN|FindText)$/;
/**
 * expr: tablonun M ifadesi. shared: ad → M ifadesi (öteki sorgular, parametreler, işlevler).
 * Dönüş: null (okunamadı) ya da { sources: [{kind:'sql',sql}|{kind:'table',name}|{kind:'other',fn}], steps, unsure, column(ad) → {from:[{src,col}], calc, unsure}|null }
 */
export function traceM(expr, shared = new Map(), self = '') {
  const sources = []; let budget = 20000; const byName = new Map([...shared].map(([k, v]) => [low(k), [k, v]])), done = new Map(), open = new Set();
  const src = s => { const key = JSON.stringify(s); let i = sources.findIndex(x => JSON.stringify(x) === key); if (i < 0) i = sources.push(s) - 1; return i; };
  const merge = L => { const from = [], seen = new Set(); let calc = false, unsure = false; for (const c of L) if (c) { calc = calc || c.calc; unsure = unsure || c.unsure; for (const f of c.from) { const k = f.src + '|' + low(f.col); if (!seen.has(k)) { seen.add(k); from.push(f); } } } return { from, calc, unsure }; };
  const table = (get, o = {}) => ({ t: 'table', get, nested: o.nested || (() => null), steps: o.steps || [], names: o.names || null, unsure: !!o.unsure });
  const base = s => { const i = src(s); return table(n => ({ from: [{ src: i, col: n }], calc: false, unsure: false }), { nested: n => s.kind === 'table' ? base({ kind: 'table', name: (s.name.includes('.') ? s.name.slice(0, s.name.lastIndexOf('.') + 1) : '') + q(String(n).replace(/\(.*\)$/, '')) }) : null }); };
  const q = x => /^[A-Za-z_]\w*$/.test(x) ? x : `[${String(x).replace(/]/g, ']]')}]`;
  const on = (T, get, o = {}) => table(get, { nested: T.nested, steps: T.steps, names: null, unsure: T.unsure, ...o });
  const S = v => v && v.t === 'str' ? v.v : null;
  const names = v => v && v.t === 'str' ? [v.v] : v && v.t === 'list' ? v.v.map(S).filter(x => x != null) : [];
  const pairs = v => { if (!v || v.t !== 'list') return []; if (v.v.length === 2 && v.v.every(x => S(x) != null)) return [[S(v.v[0]), S(v.v[1])]]; return v.v.filter(x => x.t === 'list').map(x => [S(x.v[0]), S(x.v[1])]).filter(p => p[0] != null && p[1] != null); };
  // "each" gövdesinde geçen alanlar: [a] + [b]; r[a] da sayılır
  const fields = n => { const out = new Set(); (function w(x) { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(w); return; } if (x.k === 'field' && (!x.base || x.base.k === 'id')) out.add(x.name); if (x.k === 'call' && x.f.k === 'id' && x.f.v === 'Record.Field' && x.args[1] && x.args[1].k === 'str') out.add(x.args[1].v); Object.values(x).forEach(w); })(n); return [...out]; };
  const calcOf = (T, n) => ({ ...merge(fields(n).map(f => T.get(f))), calc: true });
  const text = v => S(v);

  function lookup(name, env) {
    for (let e = env; e; e = e.up) if (e.vars.has(name)) { const c = e.vars.get(name); if (c.val) return c.val; if (c.busy) return OTHER; c.busy = true; try { c.val = ev(c.ast, c.env || e, name); } finally { c.busy = false; } return c.val; }
    const hit = byName.get(low(name)); if (!hit || low(name) === low(self)) return null;
    const k = low(name); if (done.has(k)) return done.get(k); if (open.has(k)) return OTHER;
    open.add(k); let v = OTHER; try { v = ev(parseM(hit[1]), null, name); } catch { v = { ...OTHER, bad: true }; } open.delete(k);
    if (v.t === 'table') v = { ...v, steps: v.steps.map(s => s.query ? s : { ...s, query: hit[0] }) };
    done.set(k, v); return v;
  }
  function ev(n, env, step) {
    if (--budget < 0) throw new Error('M: bütçe');
    switch (n.k) {
      case 'str': return { t: 'str', v: n.v };
      case 'num': return { t: 'str', v: n.v };
      case 'list': return { t: 'list', v: n.v.map(x => ev(x, env, step)) };
      case 'rec': return { t: 'rec', v: new Map(n.v.map(([k, x]) => [k, x])), env };
      case 'fn': return { t: 'fn', params: n.params, body: n.body, env };
      case 'let': { const e = { vars: new Map(n.steps.map(([k, a]) => [k, { ast: a }])), up: env }; return ev(n.body, e, step); }
      case 'if': { const a = ev(n.a, env, step), b = ev(n.b, env, step); return either(a, b); }
      case 'try': return n.b ? either(ev(n.a, env, step), ev(n.b.k === 'fn' ? n.b.body : n.b, env, step), true) : ev(n.a, env, step);
      case 'bin': {
        const a = ev(n.a, env, step); if (n.op === 'meta') return a; const b = ev(n.b, env, step);
        if (n.op === '&') { if (a.t === 'table' && b.t === 'table') return union([a, b]); if (a.t === 'list' && b.t === 'list') return { t: 'list', v: [...a.v, ...b.v] }; if (S(a) != null || S(b) != null) return { t: 'str', v: glue(S(a), S(b)), part: true }; }
        return n.op === '??' ? either(a, b) : OTHER;
      }
      case 'id': return lookup(n.v, env) || OTHER;
      case 'field': { if (!n.base) return OTHER; const a = ev(n.base, env, step); if (a.t === 'rec' && a.v.has(n.name)) return ev(a.v.get(n.name), a.env, step); return a.t === 'table' || a.t === 'db' ? (n.name === 'Data' || n.name === 'Content' ? a : OTHER) : OTHER; }
      case 'item': return item(ev(n.a, env, step), n.x, env);
      case 'proj': { const a = n.base ? ev(n.base, env, step) : OTHER; return a.t === 'table' ? select(a, n.names) : OTHER; }
      case 'call': return call(n, env, step);
      default: return OTHER;
    }
  }
  // Bilinmeyen parametre sorgu metninde: tırnak içindeyse ya da değer yerindeyse 0, ad yerindeyse param
  const glue = (a, b) => { const L = a ?? '', R = b ?? ''; if (b == null) return L + (/[.\[]\s*$|\b(from|join|into)\s*$/i.test(L) ? 'param' : '0'); if (a == null) return (/^\s*[.\]]/.test(R) ? 'param' : '0') + R; return L + R; };
  const either = (a, b, tr) => a.t === 'table' && b.t === 'table' ? (tr ? { ...a, unsure: a.unsure } : { ...union([a, b]), unsure: true }) : a.t === 'table' || a.t === 'db' || S(a) != null ? a : b.t !== 'other' ? b : a;
  const union = L => table(n => { const c = merge(L.map(T => T.get(n))); return c.from.length || c.calc ? c : null; }, { steps: uniq(L.flatMap(T => T.steps)), unsure: L.some(T => T.unsure), nested: n => { const x = L.map(T => T.nested(n)).filter(Boolean); return x.length ? x.length === 1 ? x[0] : union(x) : null; } });
  const uniq = L => { const seen = new Set(); return L.filter(s => { const k = JSON.stringify(s); return !seen.has(k) && seen.add(k); }); };
  const select = (T, list) => { const set = new Set(list.map(low)); return on(T, n => set.has(low(n)) ? T.get(n) : null, { names: list }); };
  function item(a, xn, env) {
    if (a.t === 'list') return xn && xn.k === 'num' ? a.v[+xn.v] || OTHER : OTHER;
    if (a.t !== 'db') return a.t === 'table' && a.svc ? a : OTHER; // OData, Business Central: Source{[Name="Orders"]}[Data]
    const r = xn ? ev(xn, env) : OTHER; if (r.t !== 'rec') return OTHER;
    const g = k => r.v.has(k) ? S(ev(r.v.get(k), r.env)) : null, kind = low(g('Kind') || g('ItemKind') || '');
    if (r.v.has('Item')) return base({ kind: 'table', name: [g('Schema') || a.schema, g('Item') || 'param'].filter(Boolean).map(q).join('.') });
    const nm = g('Name') || g('Id'); if (nm == null) return a; // çalışma alanı / lakehouse kimliği
    if (kind === 'database' || (!kind && a.server)) return { ...a, server: false };
    if (kind === 'schema' || kind === 'folder') return { ...a, server: false, schema: nm };
    const dot = !a.schema && /^[^.]+\.[^.]+$/.test(nm) && kind === 'table';
    return base({ kind: 'table', name: dot ? nm.split('.').map(q).join('.') : [a.schema, nm].filter(Boolean).map(q).join('.') });
  }
  function call(n, env, step) {
    const f = n.f.k === 'id' ? n.f.v : null;
    if (f) { const u = lookup(f, env); if (u && u.t === 'fn') return apply(u, n.args.map(a => ({ ast: a, env })), step); if (u) return u.bad ? other(f) : u; }
    else { const u = ev(n.f, env, step); return u.t === 'fn' ? apply(u, n.args.map(a => ({ ast: a, env })), step) : OTHER; }
    const A = i => n.args[i] ? ev(n.args[i], env, step) : OTHER;
    if (DB.test(f)) {
      if (/\.(DataSource|Databases?|Contents|Catalogs|Warehouse|DataWarehouse|Query)$/.test(f)) {
        for (let i = 0; i < n.args.length; i++) { const r = n.args[i].k === 'rec' ? n.args[i].v.find(([k]) => k === 'Query') : null; if (r) { const s = S(ev(r[1], env)); return s ? base({ kind: 'sql', sql: s }) : other(f); } }
        if (/\.Query$/.test(f)) { const s = S(A(1)); return s ? base({ kind: 'sql', sql: s }) : other(f); }
      }
      return { t: 'db', server: /\.(Databases|Contents|DataSource)$/.test(f) && !/^(Odbc|Lakehouse|Fabric)/.test(f) };
    }
    if (f === 'Value.NativeQuery') { const s = S(A(1)); return s ? base({ kind: 'sql', sql: s }) : other(f); }
    if (f === 'Table.FromRecords' || f === 'Table.FromRows' || f === 'Table.FromList' || f === 'Table.FromColumns' || f === '#table' || f === 'Table.FromValue') return other(f);
    if (f === 'Table.Combine') { const L = A(0); const X = L.t === 'list' ? L.v.filter(x => x.t === 'table') : []; return X.length ? union(X) : other(f); }
    if (/^Text\.(Format|Combine|Trim|Upper|Lower|Replace)$/.test(f)) { const s = A(0); if (f === 'Text.Format' && S(s) != null) return { t: 'str', v: S(s).replace(/#\{\d+\}|#\[[^\]]+\]/g, '0') }; if (f === 'Text.Combine' && s.t === 'list') return { t: 'str', v: s.v.map(S).map(x => x ?? '0').join(S(A(1)) || '') }; if (f === 'Text.Replace' && S(s) != null && S(A(1)) != null) return { t: 'str', v: S(s).split(S(A(1))).join(S(A(2)) ?? '0') }; return s; }
    if (/^(Text\.From|Number\.ToText|Date\.ToText|DateTime\.ToText|Text\.PadStart)$/.test(f)) { const s = A(0); return S(s) != null ? s : OTHER; }
    if (/^(Table\.|Value\.|Binary\.Buffer|Function\.InvokeAfter)/.test(f)) {
      if (f === 'Function.InvokeAfter') { const g = A(0); return g.t === 'fn' ? apply(g, [], step) : g; }
      const T = A(0); if (T.t !== 'table') return T.t === 'db' ? T : other(f, true);
      const st = (o = {}) => [...T.steps, { fn: f, step: step || '', ...o }];
      const arg = n.args[1];
      switch (f) {
        case 'Table.RenameColumns': { const P = pairs(A(1)).filter(p => p[0] !== p[1]); if (!P.length) return T; const to = new Map(P.map(p => [low(p[1]), p[0]])), gone = new Set(P.map(p => low(p[0]))); return on(T, x => to.has(low(x)) ? T.get(to.get(low(x))) : gone.has(low(x)) ? null : T.get(x), { steps: st(), nested: x => T.nested(to.has(low(x)) ? to.get(low(x)) : x) }); }
        // Adları işlevle değiştirir ("contractLineNo" → "Contract Line No."): harf ve rakamları aynı olan sütun aranır
        case 'Table.TransformColumnNames': { const sade = x => low(x).replace(/[^\p{L}\p{N}]+/gu, ''), N = T.names && new Map(T.names.map(y => [sade(y), y])); return on(T, x => N ? (N.has(sade(x)) ? T.get(N.get(sade(x))) : null) : { ...(T.get(x) || { from: [] }), unsure: true }, { steps: st() }); }
        case 'Table.PrefixColumns': { const p = (S(A(1)) || '') + '.'; return on(T, x => low(x).startsWith(low(p)) ? T.get(String(x).slice(p.length)) : null); }
        case 'Table.SelectColumns': { const L = names(A(1)); return L.length ? { ...select(T, L), steps: st() } : T; }
        case 'Table.RemoveColumns': { const g = new Set(names(A(1)).map(low)); return on(T, x => g.has(low(x)) ? null : T.get(x), { steps: st() }); }
        case 'Table.AddColumn': case 'Table.AddFuzzyClusterColumn': { const nm = low(S(A(1)) || ''), g = n.args[2], c = g ? calcOf(T, g) : { from: [], calc: true }; let nest = null; if (g && g.k === 'fn' && g.body.k === 'call') { const u = safe(() => ev(g.body, { vars: new Map(), up: env }, step)); if (u && u.t === 'table') nest = u; } return on(T, x => low(x) === nm ? c : T.get(x), { steps: st(), nested: x => low(x) === nm ? nest : T.nested(x) }); }
        case 'Table.AddIndexColumn': case 'Table.AddRankColumn': { const nm = low(S(A(1)) || ''); return on(T, x => low(x) === nm ? { from: [], calc: true } : T.get(x), { steps: st() }); }
        case 'Table.DuplicateColumn': { const a = S(A(1)), b = low(S(A(2)) || ''); return on(T, x => low(x) === b ? T.get(a) : T.get(x), { steps: st() }); }
        case 'Table.SplitColumn': { const a = S(A(1)), L = names(A(3)); const set = new Set(L.map(low)); return on(T, x => set.has(low(x)) || (!L.length && low(x).startsWith(low(a) + '.')) ? { ...(T.get(a) || { from: [] }), calc: true } : low(x) === low(a) ? null : T.get(x), { steps: st() }); }
        case 'Table.CombineColumns': case 'Table.CombineColumnsToRecord': { const cmb = f === 'Table.CombineColumns', L = names(A(cmb ? 1 : 2)), nm = low(S(A(cmb ? 3 : 1)) || ''), g = new Set(L.map(low)); return on(T, x => low(x) === nm ? { ...merge(L.map(T.get)), calc: true } : g.has(low(x)) ? null : T.get(x), { steps: st() }); }
        case 'Table.TransformColumns': { const L = new Set(((n.args[1] && n.args[1].k === 'list' && n.args[1].v) || []).flatMap(x => x.k === 'str' ? [low(x.v)] : x.k === 'list' && x.v[0] && x.v[0].k === 'str' ? [low(x.v[0].v)] : [])); return on(T, x => { const c = T.get(x); return c && L.has(low(x)) ? { ...c, calc: true } : c; }, { steps: st() }); }
        case 'Table.NestedJoin': case 'Table.FuzzyNestedJoin': { const B = A(2), nm = low(S(A(4)) || ''); return on(T, x => low(x) === nm ? { from: [], calc: true } : T.get(x), { steps: st({ kind: joinKind(n.args[5]) }), nested: x => low(x) === nm ? (B.t === 'table' ? B : null) : T.nested(x) }); }
        case 'Table.Join': case 'Table.FuzzyJoin': { const B = A(2); return on(T, x => T.names && !T.names.some(y => low(y) === low(x)) && B.t === 'table' ? B.get(x) : T.get(x) || (B.t === 'table' ? B.get(x) : null), { steps: uniq([...st({ kind: joinKind(n.args[4]) }), ...(B.steps || [])]), unsure: T.unsure || !T.names }); }
        case 'Table.ExpandTableColumn': case 'Table.ExpandRecordColumn': {
          const c0 = S(A(1)), L = names(A(2)), N = names(A(3)), B = T.nested(c0), to = new Map(L.map((x, i) => [low(N[i] ?? x), x]));
          const own = T.get(c0); return on(T, x => to.has(low(x)) ? (B ? B.get(to.get(low(x))) : { ...(own || { from: [] }), calc: true, unsure: true }) : low(x) === low(c0) ? null : T.get(x), { steps: uniq([...st(), ...(B ? B.steps : [])]), nested: x => to.has(low(x)) ? (B ? B.nested(to.get(low(x))) : null) : T.nested(x), unsure: T.unsure });
        }
        case 'Table.ExpandListColumn': return { ...T, steps: st() };
        case 'Table.Group': case 'Table.FuzzyGroup': {
          const K = names(A(1)), aggs = new Map(), nest = new Map();
          for (const x of (n.args[2] && n.args[2].k === 'list' ? (n.args[2].v[0] && n.args[2].v[0].k === 'str' ? [n.args[2]] : n.args[2].v) : [])) if (x.k === 'list' && x.v[0] && x.v[0].k === 'str') { aggs.set(low(x.v[0].v), calcOf(T, x.v[1])); if (x.v[1] && x.v[1].k === 'fn' && x.v[1].body.k === 'id' && x.v[1].body.v === '_') nest.set(low(x.v[0].v), T); }
          const ks = new Set(K.map(low)); return on(T, x => aggs.get(low(x)) || (ks.has(low(x)) ? T.get(x) : null), { steps: st(), names: [...K, ...aggs.keys()], nested: x => nest.get(low(x)) || null });
        }
        case 'Table.Unpivot': case 'Table.UnpivotOtherColumns': {
          const L = names(A(1)), oth = f !== 'Table.Unpivot', at = low(S(A(2)) || ''), va = low(S(A(3)) || ''), set = new Set(L.map(low));
          return on(T, x => low(x) === at ? { from: [], calc: true } : low(x) === va ? (oth ? { from: [], calc: true, unsure: true } : { ...merge(L.map(T.get)), calc: true }) : set.has(low(x)) !== oth ? null : T.get(x), { steps: st() });
        }
        case 'Table.Pivot': { const at = S(A(2)), va = S(A(3)); return on(T, x => T.names && T.names.some(y => low(y) === low(x)) && low(x) !== low(at) ? T.get(x) : { ...merge([T.get(va)]), calc: true, unsure: !T.names }, { steps: st(), unsure: T.unsure || !T.names }); }
        case 'Table.Transpose': return on(T, () => ({ from: [], calc: true, unsure: true }), { steps: st(), unsure: true });
        default:
          if (PASS.test(f)) return ROWS.test(f) ? { ...T, steps: st(f === 'Table.SelectRows' && arg ? { cols: fields(arg) } : arg && arg.k === 'num' ? { n: arg.v } : {}) } : T;
          return /^Value\./.test(f) ? T : { ...T, steps: st(), unsure: true };
      }
    }
    // Dosya, web, başka hizmet: kaynak budur, sütunu SQL'e çıkmaz
    if (/^(Excel|Csv|Json|Xml|Web|File|Folder|SharePoint|OData|AzureStorage|AzureDataExplorer|Kusto|AnalysisServices|Pdf|Parquet|GoogleAnalytics|Salesforce|Dataflows|PowerBI|Access|ActiveDirectory|Exchange|HdInsight|Hdfs|Python|R|Cube|Essbase|List|Date|DateTime|Number|Dynamics365BusinessCentral|DeltaLake|Html|Lines|Binary|Uri|Xpress|SparkSql|Kylin)\./.test(f)) {
      const outer = /^(Excel|Csv|Json|Xml|Parquet|Pdf|Lines|Binary|Html|DeltaLake)\./.test(f) && n.args[0] ? A(0) : null; if (outer && outer.t === 'table') return outer; if (/^(List|Date|DateTime|Number|Uri)\./.test(f)) return OTHER; return other(f);
    }
    return other(f, true);
  }
  const safe = g => { try { return g(); } catch { return null; } };
  const joinKind = a => a && a.k === 'id' ? a.v.replace('JoinKind.', '') : 'LeftOuter';
  const other = (fn, unsure) => ({ ...base({ kind: 'other', fn }), svc: true, unsure: !!unsure });
  function apply(u, args, step) {
    const e = { vars: new Map(), up: u.env };
    u.params.forEach((p, i) => e.vars.set(p, args[i] ? { ast: args[i].ast, env: args[i].env } : { val: OTHER }));
    return ev(u.body, e, step);
  }
  let r; try { r = ev(parseM(expr), null, self); } catch (e) { return { error: String(e.message || e), sources: [], steps: [], unsure: true, column: () => null }; }
  // Parametre, sabit liste, üretilen tarih dizisi: tablo değil değerdir, geriye gidecek kaynağı yoktur
  if (r.t !== 'table') { const known = r.t === 'str' || r.t === 'list' || r.t === 'rec'; return { sources, steps: [], unsure: !known, column: () => known ? { from: [], calc: true, unsure: false } : null }; }
  return { sources, steps: r.steps, unsure: r.unsure, column: n => { const c = r.get(n); return c ? { from: c.from, calc: !!c.calc, unsure: !!(c.unsure || r.unsure) } : null; } };
}
