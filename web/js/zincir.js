// Tek zincir: rapordaki bir görselden (ya da ölçüden, sütundan) en baştaki tabloya geriye yürür ve her durakta
// o adımın bulgularını verir. Girdi runProject sonucudur; hiçbir şey çalıştırılmaz.
//   görsel → ölçü → Power BI sütunu → Power Query adımları → SQL / görünüm / yordam / SSIS → kaynak tablo
import { TR_FOLD, trFold } from './fold.js';
const low = s => String(s ?? '').toLowerCase().replace(TR_FOLD, trFold);
const K = (t, n) => low(t) + '|' + low(n);
export const CHAIN_MAX = 600;
const WARN = f => f.sev === 'high' || f.sev === 'mid';
const cache = new WeakMap();
function indexOf(P) {
  if (cache.has(P)) return cache.get(P);
  const flows = new Map(); (P.files || []).forEach((f, i) => { for (const fl of f.flows || []) { if (!flows.has(fl.to)) flows.set(fl.to, []); flows.get(fl.to).push({ i, fl }); } });
  const X = { flows, tables: new Map((P.tables || []).map(t => [t.name, t])), objects: new Map((P.objects || []).map(o => [o.name, o])) }; cache.set(P, X); return X;
}
// Değer hatası (sıfıra bölme, çift sayım) yalnız ait olduğu sütunun zincirinde görünür: iade tutarındaki çift sayım cirodan
// söz etmez. Satır kaybettiren ya da sırayı bozan bulgular bütün sütunları etkiler, hiçbir zaman ayıklanmaz.
const VALUE = /^(divZero|intDivision|avgInt|nullConcat|countStarOuter|unknownColumn|caseUnreachable|isnullTruncate|truncation)$/;
function otherColumn(f, fl, x) {
  const c = fl.to.slice(fl.to.lastIndexOf('.') + 1), line = x.line; if (x.affects && x.affects.length) return !x.affects.includes(c);
  if (!VALUE.test(x.rule)) return false; // aynı satırda birden çok sütun varsa ayrım yapılmaz
  if (!fl.at || line === fl.at) return false; const on = (f.flows || []).filter(x => x.stmt === fl.stmt && x.at === line); if (!on.length) return false;
  const next = Math.min(...(f.flows || []).filter(x => x.stmt === fl.stmt && x.at > fl.at).map(x => x.at)); return !(line > fl.at && line < next);
}
const splitKey = k => { const i = k.lastIndexOf('.'); return [k.slice(0, i), k.slice(i + 1)]; };
const FILL = /^(INSERT|MERGE|SELECT INTO|VIEW|CREATE TABLE AS|OUTPUT INTO)$/;

/**
 * start: { group, visual: sıra } | { ref: 'Tablo[Ad]', group? } | { col: 'tablo.sütun' }
 * Dönüş: null | { title, nodes: [...], warnings: [...], ends: { source, lost, other }, cut }
 *   düğüm: { id, kind: visual|measure|pbicol|sqlcol, label, depth, next: [id], state?, expr?, file?, line?, steps?, other?, unsure?, by?, warns: [uyarı sırası] }
 *   state (yalnız uçta): source = projede bu tabloyu dolduran yok, gerçek kaynak · lost = dolduran dosya var ama sütun izlenemedi
 *                        param = yordamın aldığı tablo değişkeni, veriyi çağıran uygulama gönderir
 *                        other = SQL dışı kaynak (Excel, web…) · none = sabit ya da hesap, sütun okumuyor
 */
export function traceBack(P, start) {
  const X = indexOf(P), nodes = new Map(), warnings = [], seenW = new Map(), queue = []; let cut = false;
  const warn = w => { const k = JSON.stringify([w.file, w.where, w.rule, w.line, w.params]); if (!seenW.has(k)) { seenW.set(k, warnings.length); warnings.push(w); } return seenW.get(k); };
  const push = (id, make, depth) => { if (nodes.has(id)) return id; if (nodes.size >= CHAIN_MAX) { cut = true; return null; } const n = { id, depth, next: [], warns: [], ...make }; nodes.set(id, n); queue.push(n); return id; };
  const link = (n, id) => { if (id && id !== n.id && !n.next.includes(id)) n.next.push(id); };
  const groups = P.powerbi || []; let g = start.group != null ? groups.find(x => x.name === start.group) : null;
  const ref = start.ref && /^'?(.+?)'?\[(.+)\]$/.exec(String(start.ref).trim());
  if (ref && !g) g = groups.find(x => [...x.measures, ...x.columns].some(y => K(y.table, y.name) === K(ref[1], ref[2])));
  const M = new Map(), C = new Map(), byName = new Map();
  if (g) { for (const m of g.measures) { M.set(K(m.table, m.name), m); byName.set(low(m.name), m); } for (const c of g.columns) C.set(K(c.table, c.name), c); }
  const field = (r, depth) => {
    if (r.kind === 'measure') { const m = M.get(K(r.table, r.name)) || byName.get(low(r.name)); return m ? push('m|' + K(m.table, m.name), { kind: 'measure', label: `${m.table}[${m.name}]`, o: m }, depth) : push('m|' + K(r.table, r.name), { kind: 'measure', label: `${r.table}[${r.name}]`, state: 'missing' }, depth); }
    const c = C.get(K(r.table, r.name)); return push('c|' + K(r.table, r.name), { kind: 'pbicol', label: `${c ? c.table : r.table}[${c ? c.name : r.name}]`, o: c, ...(c ? {} : { state: 'missing' }) }, depth);
  };
  const sql = (k, depth) => push('s|' + k, { kind: 'sqlcol', label: k }, depth);
  let first = null, title = '';
  if (start.visual != null && g) { const v = g.visuals[start.visual]; if (!v) return null; title = v.title || v.type; first = push('v|' + start.visual, { kind: 'visual', label: title, page: v.page, type: v.type, file: v.file, o: v }, 0); }
  else if (ref && g) { const isM = M.has(K(ref[1], ref[2])); if (!isM && !C.has(K(ref[1], ref[2]))) return null; first = field({ kind: isM ? 'measure' : 'column', table: ref[1], name: ref[2] }, 0); title = nodes.get(first).label; }
  else if (start.col) { let k = low(start.col); if (!X.flows.has(k)) { const [t, c] = splitKey(k), hit = [...X.tables.keys()].find(x => x === t || x.endsWith('.' + t)); if (hit) k = `${hit}.${c}`; } const [t] = splitKey(k); if (!X.flows.has(k) && !X.tables.has(t)) return null; first = sql(k, 0); title = k; }
  if (!first) return null;
  const pbiWarn = (n, pick) => { for (const f of g.findings) if (WARN(f) && pick(f.where || {})) n.warns.push(warn({ src: 'pbi', rule: f.rule, sev: f.sev, params: f.params, file: (f.where || {}).file, line: f.line, where: n.label })); };
  const health = (n, pick) => { for (const h of g.health || []) if (!/^(divide|iferror|filterTable)$/.test(h.code)) for (const it of h.items) if (pick(it)) { n.warns.push(warn({ src: 'health', rule: h.code, sev: h.group === 'number' || h.code === 'dropErrors' || h.code === 'firstN' ? 'mid' : 'info', params: {}, where: n.label, detail: it.text !== n.label ? it.text : '' })); break; } };

  while (queue.length) {
    const n = queue.shift(), d = n.depth + 1, o = n.o; delete n.o;
    if (n.kind === 'visual') { for (const f of o.fields) link(n, field(f, d)); pbiWarn(n, w => w.visual && w.page === o.page && w.visual === (o.title || o.type) && w.file === o.file); health(n, it => it.kind === 'page' && (!it.page || it.page === o.page)); }
    else if (n.kind === 'measure' && o) {
      Object.assign(n, { expr: o.expr, file: o.file, line: o.line });
      for (const r of o.refs) link(n, field(r, d));
      pbiWarn(n, w => w.measure === o.name && w.table === o.table); health(n, it => it.kind === 'measure' && K(it.table, it.name) === K(o.table, o.name));
      if (!n.next.length) n.state = 'none';
    } else if (n.kind === 'pbicol' && o) {
      Object.assign(n, { file: o.file, line: o.line, ...(o.expr ? { expr: o.expr } : {}) });
      for (const r of o.refs) link(n, field(r, d));
      for (const s of o.sql) link(n, sql(s, d));
      if (o.m) { n.steps = o.m.steps; if (o.m.unsure) n.unsure = true; if (o.m.other.length) n.other = o.m.other; }
      pbiWarn(n, w => w.column === o.name && w.table === o.table); const qs = new Set([low(o.table), ...((o.m && o.m.steps) || []).map(s => low(s.query)).filter(Boolean)]);
      health(n, it => (it.kind === 'column' && K(it.table, it.name) === K(o.table, o.name)) || (it.kind === 'query' && qs.has(low(it.text))));
      if (!n.next.length) n.state = o.calculated || o.fromCalc ? 'none' : n.other ? 'other' : o.m && o.m.calc && !o.m.unsure ? 'none' : 'lost';
    } else if (n.kind === 'sqlcol') {
      const [t, c] = splitKey(n.label), T = X.tables.get(t), obj = X.objects.get(t); n.table = t; n.column = c;
      if (obj && /^(PROCEDURE|FUNCTION|VIEW)$/.test(obj.kind)) n.object = obj.kind.toLowerCase(); else if (T && T.writers.some(w => (w.how || []).includes('VIEW'))) n.object = 'view';
      const P2 = X.flows.get(n.label) || []; n.by = []; const lost = P2.some(x => x.fl.lost);
      for (const { i, fl } of P2) {
        const f = P.files[i], fromHere = fl.from.filter(x => x !== n.label); if (!fromHere.length && fl.from.length) continue; // kendini güncelleyen adım yeni kaynak göstermez
        if (n.by.some(b => b.file === i && b.line === fl.line)) { fromHere.forEach(x => link(n, sql(x, d))); continue; }
        n.by.push({ file: i, name: f.name, line: fl.line, direct: !!fl.direct });
        fromHere.forEach(x => link(n, sql(x, d)));
        for (const x of f.findings || []) if (WARN(x) && x.stmt === fl.stmt && !otherColumn(f, fl, x)) n.warns.push(warn({ src: 'sql', rule: x.rule, sev: x.sev, params: x.params, file: f.name, fileIndex: i, line: x.line }));
      }
      n.warns = [...new Set(n.warns)];
      n.label = n.label.replace(/~\d+(?=\.)/, ''); if (/\{(@[^}]*|…)\}[^.]*~\d+$/.test(t)) { n.object = 'unknown'; n.table = t.replace(/~\d+$/, ''); } else if (/^[#@]/.test(t)) { n.object = 'temp'; n.table = t.replace(/~\d+$/, ''); }
      if (!n.next.length) { const fill = T ? T.writers.filter(w => (w.how || []).some(h => FILL.test(h))) : []; if (/^@/.test(t) && !n.by.length) n.object = 'param';
      n.state = n.object === 'param' ? 'param' : n.object === 'unknown' && !n.by.length ? 'unknown' : n.by.length ? (lost ? 'lost' : 'none') : fill.length || /^(temp|procedure|function|view)$/.test(n.object || '') ? 'lost' : 'source'; if (n.state === 'lost') n.writers = [...new Set(fill.map(w => P.files[w.file].name))].slice(0, 5); }
    }
  }
  const L = [...nodes.values()], ends = { source: 0, lost: 0, other: 0, none: 0, param: 0, unknown: 0, missing: 0 }; for (const n of L) if (n.state) ends[n.state]++;
  return { title, start: first, nodes: L, warnings, ends, cut };
}
/** Bir Power BI grubundaki görseller ve zincirlerinin özeti: hangi görselin yolunda kaç yüksek/orta uyarı var. */
const sums = new WeakMap();
export function chainSummary(P, group) {
  const g = (P.powerbi || []).find(x => x.name === group); if (!g) return []; if (sums.has(g)) return sums.get(g);
  const out = g.visuals.map((v, i) => { if (!v.fields.length) return null; const t = traceBack(P, { group, visual: i }), S = new Set(t.nodes.filter(n => n.kind === 'sqlcol' && n.state === 'source').map(n => n.table)); return { visual: i, page: v.page, title: v.title || v.type, type: v.type, high: t.warnings.filter(w => w.sev === 'high').length, mid: t.warnings.filter(w => w.sev === 'mid').length, ends: t.ends, sources: S.size, nodes: t.nodes.length }; }).filter(Boolean);
  sums.set(g, out); return out;
}
/**
 * Ekran ve MCP için duraklar: aynı tablonun sütunları tek durakta toplanır, duraklar görselden kaynağa doğru katman katman dizilir.
 * Dönüş: [{ id, layer, kind: visual|measure|pbitable|sql, name, object?, nodes: [...], cols: [ad], next: [durak], warns: [sıra], states: Set→[...], by: [{file,name,line}], steps, other }]
 */
export function stationsOf(t) {
  const sid = n => n.kind === 'visual' ? 'v' : n.kind === 'measure' ? n.id : n.kind === 'pbicol' ? 'p|' + low(n.label.slice(0, n.label.lastIndexOf('['))) : 's|' + n.table + (n.object === 'temp' ? (/~\d+/.exec(n.id) || [''])[0] : '');
  const S = new Map(), of = new Map();
  for (const n of t.nodes) {
    const id = sid(n), sql = n.kind === 'sqlcol'; of.set(n.id, id);
    if (!S.has(id)) S.set(id, { id, layer: n.kind === 'visual' ? 0 : n.kind === 'measure' ? 1 : 2, kind: sql ? 'sql' : n.kind === 'pbicol' ? 'pbitable' : n.kind, name: sql ? n.table : n.kind === 'pbicol' ? n.label.slice(0, n.label.lastIndexOf('[')) : n.label, nodes: [], cols: [], next: [], warns: [], states: [], by: [], steps: [], other: [], writers: [] });
    const s = S.get(id); s.nodes.push(n); if (n.object) s.object = n.object; if (n.unsure) s.unsure = true;
    const c = sql ? n.column : n.kind === 'pbicol' ? n.label.slice(n.label.lastIndexOf('[') + 1, -1) : null; if (c && !s.cols.includes(c)) s.cols.push(c);
    for (const w of n.warns) if (!s.warns.includes(w)) s.warns.push(w);
    if (n.state && !s.states.includes(n.state)) s.states.push(n.state);
    for (const b of n.by || []) if (!s.by.some(x => x.file === b.file && x.line === b.line)) s.by.push(b);
    for (const x of n.steps || []) if (!s.steps.some(y => y.fn === x.fn && y.step === x.step && y.query === x.query)) s.steps.push(x);
    for (const x of n.other || []) if (!s.other.includes(x)) s.other.push(x);
    for (const x of n.writers || []) if (!s.writers.includes(x)) s.writers.push(x);
  }
  for (const n of t.nodes) for (const x of n.next) { const a = of.get(n.id), b = of.get(x); if (a !== b && !S.get(a).next.includes(b)) S.get(a).next.push(b); }
  // SQL durakları: Power BI'dan (ya da başlangıçtan) kaç adım uzakta
  let front = [...S.values()].filter(s => s.kind !== 'sql'), base = 2; if (!front.length) { front = [S.get(of.get(t.start))]; front[0].layer = 3; base = 3; }
  const seen = new Set(front.map(s => s.id)); for (let d = base + 1; front.length; d++) { const next = []; for (const s of front) for (const b of s.next) if (!seen.has(b)) { seen.add(b); S.get(b).layer = d; next.push(S.get(b)); } front = next; }
  return [...S.values()].sort((a, b) => a.layer - b.layer || b.warns.length - a.warns.length || a.name.localeCompare(b.name));
}
