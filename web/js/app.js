// Sorgu Haritası arayüzü. Durum tek bir nesnede (S) tutulur; her değişiklikten sonra ilgili parça
// yeniden çizilir. Çözümleme Web Worker'da yapılır; sonuç hydrate() ile Map'li yapıya döner.
// Ekrana yazılan her metin esc() ile kaçışlanır: tablo ve sütun adları kullanıcının sorgusundan gelir.
import { t, findingText, DICT } from './i18n.js';
import { hydrate, traceUp, traceDown, outputsOf, mainStatement } from './core.js';
import { layoutStmt, mapSvg, MAP_MAX, edgeChip } from './map.js';
import { sqlHtml } from './sqlview.js';
import { sampleSql } from './sample.js';
import { summaryText, riskText, docMarkdown, issueList } from './docgen.js';
import { DIALECTS } from './lexer.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_CHARS = 2_000_000;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* yok */ } } };

const qsLang = new URLSearchParams(location.search).get('lang');
const S = {
  lang: qsLang === 'en' || qsLang === 'tr' ? qsLang : (store.get('sh.lang') || 'tr'),
  data: null, sqlText: '', stmt: 0, tab: 'map', node: null, view: null,
  linMode: 'up', linKey: null, srcKey: null, riskAll: false, hi: null, sample: false, req: 0, lineStarts: null
};
const L = (k, p) => t(S.lang, k, p);
const narrow = () => matchMedia('(max-width: 640px)').matches;

// --- metinler ---
function applyStatic() {
  document.documentElement.lang = S.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = L(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-attr]')) for (const pair of el.dataset.i18nAttr.split(',')) { const [a, k] = pair.split(':'); el.setAttribute(a, L(k)); }
  $('langSwitch').setAttribute('lang', S.lang === 'tr' ? 'en' : 'tr');
  document.title = S.lang === 'tr' ? 'Sorgu Haritası · SQL sorgusunun haritası, sütun kökeni ve riskleri' : 'Query Map · Map, column lineage and risks of a SQL query';
  document.querySelector('.brand h1').textContent = S.lang === 'tr' ? 'Sorgu Haritası' : 'Query Map';
  fillDialects();
  $('sampleBadge').textContent = S.lang === 'tr' ? 'Örnek sorgu' : 'Sample query';
}
function fillDialects() {
  const sel = $('dialect'); const cur = sel.value || 'auto';
  const det = S.data && S.data.detected ? S.data.detected.dialect : null;
  sel.innerHTML = `<option value="auto">${esc(L('in.auto'))}${det ? ' · ' + esc(L('d.' + det)) : ''}</option>` + DIALECTS.map(d => `<option value="${d}">${esc(L('d.' + d))}</option>`).join('');
  sel.value = cur;
}

// --- çözümleme ---
let worker = null;
try { worker = new Worker('js/worker.js', { type: 'module' }); worker.onmessage = onResult; worker.onerror = () => { worker = null; }; } catch { worker = null; }
async function analyzeNow() {
  const sql = $('sql').value;
  hideErr();
  if (!sql.trim()) { showErr(L('err.empty')); return; }
  if (sql.length > MAX_CHARS) { showErr(L('err.tooLarge')); return; }
  const id = ++S.req;
  S.sqlText = sql; S.lineStarts = null;
  $('status').textContent = L('busy'); $('runBtn').disabled = true;
  const msg = { id, sql, dialect: $('dialect').value, schema: $('schema').value };
  if (worker) worker.postMessage(msg);
  else {
    const core = await import('./core.js');
    try { onResult({ data: { id, ok: true, data: JSON.parse(JSON.stringify(core.serialize(core.run(sql, { dialect: msg.dialect, schema: msg.schema })))) } }); }
    catch (e) { onResult({ data: { id, ok: false, code: e.code || 'internal' } }); }
  }
}
function onResult(ev) {
  const m = ev.data; if (m.id !== S.req) return;
  $('runBtn').disabled = false;
  if (!m.ok) { $('status').textContent = ''; showErr(m.code === 'tooLarge' ? L('err.tooLarge') : (m.message || 'Hata')); return; }
  const data = hydrate(m.data);
  S.data = data; S.node = null; S.hi = null; S.srcKey = null;
  const main = mainStatement(data);
  S.stmt = main >= 0 ? main : 0;
  const outs = main >= 0 ? outputsOf(data, S.stmt) : [];
  S.linKey = outs[0] ? outs[0].key : null;
  $('status').textContent = L('done', { ms: data.ms });
  $('schemaCount').textContent = data.schema.tables ? `(${data.schema.tables})` : '';
  fillDialects();
  render();
  if (main < 0) showErr(L('err.nothing'));
}
function showErr(msg) { const e = $('err'); e.textContent = msg; e.hidden = false; $('result').hidden = false; }
function hideErr() { $('err').hidden = true; }

// --- çizim ---
function render() {
  const d = S.data; if (!d) return;
  $('result').hidden = false;
  const multi = d.stats.filter(s => s.mappable).length > 1;
  $('stmtbar').hidden = !multi;
  if (multi) {
    // Yalnız haritalanan ifadeler listelenir; okunmayanlar (SET, DECLARE, prosedür başlığı) "Okunamayan parçalar"da
    $('stmt').innerHTML = d.stats.filter(s => s.mappable).map(s => `<option value="${s.index}"${s.index === S.stmt ? ' selected' : ''}>${s.index + 1}. ${esc(L('st.kind.' + s.kind))}${s.target ? ' ' + esc(s.target) : ''}${s.dynamic ? ' · ' + esc(L('st.dynamic')) : ''}${s.cursor ? ' · ' + esc(L('st.cursor')) : ''} · ${esc(L('risk.line', { n: s.line }))}${s.high + s.mid ? ' · ' + esc(L('tab.risks').toLowerCase()) + ' ' + (s.high + s.mid) : ''}</option>`).join('');
    $('scriptSum').textContent = L('sum.script', { n: d.statements.length, read: d.stats.filter(s => s.mappable).length });
  }
  const st = d.stats[S.stmt];
  $('summary').textContent = st && st.mappable ? summaryText(d, S.stmt, S.lang) : '';
  const rs = $('riskSum');
  if (st && st.mappable) {
    const cls = st.high ? 'high' : st.mid ? 'mid' : 'ok';
    rs.innerHTML = `<button class="link risklink ${cls}" type="button" data-tab="risks">${esc(riskText(d, S.stmt, S.lang))}</button>`;
  } else rs.innerHTML = '';
  const any = d.stats.some(s => s.mappable);
  $('tabs').hidden = $('panel').hidden = !any;
  renderTabs(); renderPanel(); renderIssues();
}
function renderTabs() {
  const d = S.data; const st = d.stats[S.stmt];
  const n = st ? st.high + st.mid + st.info : 0;
  const tabs = [['map', L('tab.map')], ['lineage', L('tab.lineage')], ['risks', L('tab.risks') + (n ? ` <b>${n}</b>` : '')], ['sql', L('tab.sql')], ['doc', L('tab.doc')]];
  $('tabs').innerHTML = tabs.map(([k, label]) => `<button class="tab" type="button" role="tab" id="tab-${k}" aria-controls="panel" aria-selected="${S.tab === k}" tabindex="${S.tab === k ? 0 : -1}" data-tab="${k}">${label}</button>`).join('');
  $('panel').setAttribute('role', 'tabpanel'); $('panel').setAttribute('aria-labelledby', 'tab-' + S.tab);
}
function renderPanel() {
  const p = $('panel'); const st = S.data.stats[S.stmt];
  if (!st || !st.mappable) { p.innerHTML = S.tab === 'sql' ? sqlPanel() : `<p class="muted">${esc(L('map.empty'))}</p>`; return; }
  p.innerHTML = S.tab === 'map' ? mapPanel() : S.tab === 'lineage' ? linPanel() : S.tab === 'risks' ? riskPanel() : S.tab === 'sql' ? sqlPanel() : docPanel();
  if (S.tab === 'sql') scrollHi();
}

// Harita
function nodeLabel(n) {
  const kind = n.fromStmt != null ? L('k.stage') : L('k.' + n.kind);
  let name = n.kind === 'result' ? L('n.result') : n.name || L('n.sub');
  let sub = `${kind}${n.cols.length ? ' · ' + L('n.cols', { n: n.cols.filter(k => !k.endsWith('::*')).length }) : ''}`;
  if (n.kind === 'derived' && n.subRole) sub = `${n.where} · ${n.subRole}`;
  if (n.op && n.kind === 'target') sub = n.op + (n.cols.length ? ' · ' + L('n.cols', { n: n.cols.length }) : '');
  if (n.recursive && n.kind === 'cte') sub += ' · ' + L('n.recursive');
  return { name, sub, aria: `${name}, ${sub}` };
}
function nodeBadge(n) {
  const f = S.data.findings.filter(x => x.node === n.id && x.stmt === S.stmt);
  return { high: f.filter(x => x.sev === 'high').length, mid: f.filter(x => x.sev === 'mid').length };
}
function mapPanel() {
  const Lyt = layoutStmt(S.data, S.stmt);
  if (!Lyt.nodes.length) return `<p class="muted">${esc(L('map.empty'))}</p>`;
  const big = Lyt.nodes.length > MAP_MAX;
  const view = S.view || (narrow() || big ? 'list' : 'diagram');
  const tools = `<div class="maptools"><p class="muted fs135 m0">${esc(big && !S.view ? L('map.big', { n: Lyt.nodes.length }) : L('map.hint'))}</p>
    <div class="seg" role="group"><button type="button" class="segb" data-view="diagram" aria-pressed="${view === 'diagram'}">${esc(L('map.diagram'))}</button><button type="button" class="segb" data-view="list" aria-pressed="${view === 'list'}">${esc(L('map.list'))}</button></div></div>`;
  const body = view === 'diagram'
    ? `<div class="mapbox" tabindex="-1">${mapSvg(Lyt, { label: nodeLabel, badge: nodeBadge, selected: S.node, title: L('tab.map') })}</div>`
    : listView(Lyt);
  return `${tools}<div class="mapgrid${S.node ? ' withdet' : ''}">${body}${detailPanel()}</div>`;
}
function listView(Lyt) {
  const groups = [['k.table', n => n.kind === 'table'], ['doc.h.steps', n => !['table', 'result', 'target', 'view'].includes(n.kind)], ['n.result', n => ['result', 'target', 'view'].includes(n.kind)]];
  const titles = { 'k.table': S.lang === 'tr' ? 'Kaynak tablolar' : 'Source tables' };
  let h = '<div class="nlist">';
  for (const [k, f] of groups) {
    const ns = Lyt.nodes.filter(f); if (!ns.length) continue;
    h += `<h3 class="fs135">${esc(titles[k] || L(k))}</h3><ul>`;
    for (const n of ns) {
      const lab = nodeLabel(n), b = nodeBadge(n);
      const ins = S.data.edges.filter(e => e.to === n.id).map(e => { const c = edgeChip(e); return `${esc(nodeLabel(S.data.nodes.get(e.from)).name)}${c ? ` <span class="chipi">${esc(c)}</span>` : ''}`; });
      h += `<li><button type="button" class="nrow k-${n.kind}${S.node === n.id ? ' sel' : ''}" data-node="${esc(n.id)}"><b>${esc(lab.name)}</b> <span class="muted">${esc(lab.sub)}</span>${b.high ? ` <span class="sev high">${b.high}</span>` : ''}${b.mid ? ` <span class="sev mid">${b.mid}</span>` : ''}${ins.length ? `<span class="ins">← ${ins.join(', ')}</span>` : ''}</button></li>`;
    }
    h += '</ul>';
  }
  return h + '</div>';
}
function detailPanel() {
  if (!S.node) return '';
  const d = S.data, n = d.nodes.get(S.node); if (!n) return '';
  const lab = nodeLabel(n);
  const ins = d.edges.filter(e => e.to === n.id), outs = d.edges.filter(e => e.from === n.id);
  const edgeLi = (e, other) => { const o = d.nodes.get(other); const labs = e.labels.filter(x => x !== 'FROM'); return `<li><button type="button" class="link" data-node="${esc(o.id)}">${esc(nodeLabel(o).name)}</button>${labs.length ? ` <span class="chipi">${esc(labs.join(' · '))}</span>` : ''}${e.conds.length ? `<code class="cond">${esc(e.conds.join('  ·  '))}</code>` : ''}</li>`; };
  const cols = n.cols.map(k => d.cols.get(k)).filter(Boolean);
  const isTable = n.kind === 'table';
  const fs = d.findings.filter(f => f.node === n.id);
  return `<aside class="detail" aria-label="${esc(L('det.title'))}">
    <div class="dhead"><div><h3>${esc(lab.name)}</h3><p class="muted fs13 m0">${esc(lab.sub)} · <button type="button" class="link" data-goline="${n.line}" data-goend="${n.end}">${esc(L('det.line', { n: n.line }))}</button></p></div>
    <button type="button" class="x" data-node="" aria-label="${esc(L('det.close'))}">×</button></div>
    ${fs.length ? `<ul class="dfind">${fs.map(f => `<li><span class="sev ${f.sev}">${esc(L('sev.' + f.sev))}</span> <button type="button" class="link" data-tab="risks">${esc(findingText(f, S.lang).title)}</button></li>`).join('')}</ul>` : ''}
    ${ins.length ? `<h4>${esc(L('det.fedBy'))}</h4><ul class="elist">${ins.map(e => edgeLi(e, e.from)).join('')}</ul>` : ''}
    ${outs.length ? `<h4>${esc(L('det.feeds'))}</h4><ul class="elist">${outs.map(e => edgeLi(e, e.to)).join('')}</ul>` : ''}
    ${cols.length ? `<h4>${esc(L('det.cols'))}</h4>${isTable && !n.schemaKnown ? `<p class="muted fs125 m0">${esc(L('det.colsUnknown'))}</p>` : ''}<ul class="clist">${cols.slice(0, 80).map(c => `<li><button type="button" class="link" data-col="${esc(c.key)}" data-cmode="${isTable ? 'down' : 'up'}">${esc(colLabel(c))}</button> <span class="kind">${esc(L('lin.kind.' + c.kind))}</span></li>`).join('')}</ul>` : ''}
  </aside>`;
}
const colLabel = c => c.name === '*' ? `* (${L('lin.rows')})` : c.name;

// Sütun kökeni
function linPanel() {
  const d = S.data;
  const seg = `<div class="seg" role="group"><button type="button" class="segb" data-lmode="up" aria-pressed="${S.linMode === 'up'}">${esc(L('lin.up'))}</button><button type="button" class="segb" data-lmode="down" aria-pressed="${S.linMode === 'down'}">${esc(L('lin.down'))}</button></div>`;
  if (S.linMode === 'down') return seg + downView();
  const outs = outputsOf(d, S.stmt);
  if (!S.linKey || !d.cols.has(S.linKey)) S.linKey = outs[0] ? outs[0].key : null;
  const list = `<ul class="olist" aria-label="${esc(L('lin.all'))}">${outs.map(o => `<li><button type="button" class="orow${o.key === S.linKey ? ' sel' : ''}" data-col="${esc(o.key)}" data-cmode="up"><b>${esc(colLabel(o))}</b><span class="kind">${esc(L('lin.kind.' + o.kind))}</span><span class="muted src">${esc(o.sources.slice(0, 3).map(srcLabel).join(', '))}${o.sources.length > 3 ? ' +' + (o.sources.length - 3) : ''}</span></button></li>`).join('')}</ul>`;
  return `${seg}<div class="lingrid">${list}<div class="lindet">${S.linKey ? upView(S.linKey) : ''}</div></div>`;
}
const srcLabel = s => s.rows ? `${s.table} (${L('lin.rows')})` : `${s.table}.${s.column}${s.ambiguous ? '?' : ''}`;
function nodeName(n) { return n.kind === 'result' ? L('n.result') : n.name || L('n.sub'); }
function upView(key) {
  const d = S.data, c = d.cols.get(key); if (!c) return '';
  const tr = traceUp(d, key);
  const leaves = tr.leaves.map(l => ({ table: l.node.name, column: l.col.name, inferred: l.inferred || l.col.inferred, ambiguous: l.ambiguous, rows: l.rows }));
  let h = `<h3>${esc(colLabel(c))} <span class="kind">${esc(L('lin.kind.' + c.kind))}</span></h3>`;
  if (c.expr) h += `<code class="expr">${esc(c.expr)}</code>`;
  h += `<h4>${esc(L('lin.leaves'))}</h4>`;
  h += leaves.length ? `<div class="leaves">${leaves.map(l => `<span class="leaf${l.inferred || l.ambiguous ? ' soft' : ''}">${esc(srcLabel(l))}${l.ambiguous ? ` <i>${esc(L('lin.ambiguous'))}</i>` : l.inferred ? ` <i>${esc(L('lin.inferred'))}</i>` : ''}</span>`).join('')}</div>` : `<p class="muted">${esc(L('lin.none'))}</p>`;
  h += `<h4>${esc(L('lin.chain'))}</h4><ol class="chain">`;
  for (const s of tr.steps.slice(0, 200)) {
    const n = s.node;
    h += `<li class="d${Math.min(s.depth, 8)}"><span class="cn">${esc(nodeName(n))}.<b>${esc(colLabel(s.col))}</b></span> <span class="kind">${esc(L('lin.kind.' + s.col.kind))}</span>${s.via && s.via.ambiguous ? ` <i class="muted">${esc(L('lin.ambiguous'))}</i>` : s.via && s.via.inferred ? ` <i class="muted">${esc(L('lin.inferred'))}</i>` : ''}${s.col.expr && s.col.kind !== 'direct' ? `<code>${esc(s.col.expr)}</code>` : ''}</li>`;
  }
  h += '</ol>';
  return h;
}
function downView() {
  const d = S.data; const st = d.statements[S.stmt];
  const tables = st.nodes.map(id => d.nodes.get(id)).filter(n => n.kind === 'table');
  if (!S.srcKey || !d.cols.has(S.srcKey)) { const f = tables[0] && tables[0].cols.find(k => !k.endsWith('::*')); S.srcKey = f || null; }
  const opts = tables.map(n => `<optgroup label="${esc(n.name)}">${n.cols.map(k => d.cols.get(k)).map(c => `<option value="${esc(c.key)}"${c.key === S.srcKey ? ' selected' : ''}>${esc(n.name)}.${esc(colLabel(c))}</option>`).join('')}</optgroup>`).join('');
  let h = `<label class="srcpick">${esc(L('lin.source'))} <select id="srcSel">${opts}</select></label>`;
  if (!S.srcKey) return h;
  const r = traceDown(d, S.srcKey);
  const finals = r.finals.map(k => d.cols.get(k)).filter(c => c.node === st.result);
  h += `<h4>${esc(L('lin.values'))}</h4>`;
  h += finals.length ? `<div class="leaves">${finals.map(c => `<button type="button" class="leaf btnleaf" data-col="${esc(c.key)}" data-cmode="up">${esc(colLabel(c))}</button>`).join('')}</div>` : `<p class="muted">${esc(L('lin.noDown'))}</p>`;
  const conds = r.conds.filter(u => u.stmt === S.stmt);
  if (conds.length) {
    const seen = new Set();
    h += `<h4>${esc(L('lin.conds'))}</h4><ul class="elist">`;
    for (const u of conds) { const n = d.nodes.get(u.node); const k = u.role + '|' + u.node; if (seen.has(k)) continue; seen.add(k); h += `<li><span class="chipi">${esc(u.role)}</span> ${esc(nodeName(n))}${u.line ? ` · <button type="button" class="link" data-goline="${u.line}">${esc(L('risk.line', { n: u.line }))}</button>` : ''}</li>`; }
    h += '</ul>';
  }
  return h;
}

// Riskler
function riskPanel() {
  const d = S.data;
  const list = S.riskAll ? d.findings : d.findings.filter(f => f.stmt === S.stmt);
  let h = '';
  if (d.statements.length > 1) h += `<div class="seg" role="group"><button type="button" class="segb" data-rscope="this" aria-pressed="${!S.riskAll}">${esc(L('risk.this'))}</button><button type="button" class="segb" data-rscope="all" aria-pressed="${S.riskAll}">${esc(L('risk.all'))} (${d.findings.length})</button></div>`;
  if (!list.length) return h + `<p class="muted">${esc(L('risk.none'))}</p>`;
  h += '<div class="risks">';
  for (const f of list) {
    const ft = findingText(f, S.lang);
    h += `<article class="risk ${f.sev}"><header><span class="sev ${f.sev}">${esc(L('sev.' + f.sev))}</span><h3>${esc(ft.title)}</h3></header>
      <p class="meta muted fs13">${S.riskAll ? esc(L('risk.stmt', { n: f.stmt + 1 })) + ' · ' : ''}<button type="button" class="link" data-goline="${f.line}" data-gostmt="${f.stmt}">${esc(L('risk.line', { n: f.line }))}</button>${f.node && d.nodes.get(f.node) ? ` · <button type="button" class="link" data-shownode="${esc(f.node)}" data-gostmt="${f.stmt}">${esc(L('tab.map'))}: ${esc(nodeName(d.nodes.get(f.node)))}</button>` : ''}</p>
      <p>${esc(ft.why)}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p></article>`;
  }
  return h + '</div>';
}

// SQL
function sqlPanel() { return `<div class="code" id="code" role="region" aria-label="SQL">${sqlHtml(S.sqlText, S.data.dialect, S.hi)}</div>`; }
function scrollHi() { const el = document.querySelector('#code .ln.hi'); if (el) el.scrollIntoView({ block: 'center' }); }
function lineOf(off) {
  if (!S.lineStarts) { S.lineStarts = [0]; for (let i = 0; i < S.sqlText.length; i++) if (S.sqlText.charCodeAt(i) === 10) S.lineStarts.push(i + 1); }
  let lo = 0, hi = S.lineStarts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.lineStarts[m] <= off) lo = m; else hi = m - 1; } return lo + 1;
}
function goLine(line, end) { const to = end != null && end !== '' ? Math.max(line, lineOf(+end)) : line; S.hi = { from: +line, to }; S.tab = 'sql'; renderTabs(); renderPanel(); }

// Belge
function docPanel() {
  const md = docMarkdown(S.data, S.lang);
  return `<p class="muted m0">${esc(L('doc.lead'))}</p><div class="btns mt12"><button class="btn primary" type="button" data-dl="md">${esc(L('doc.md'))}</button><button class="btn" type="button" data-dl="svg">${esc(L('doc.svg'))}</button><button class="btn" type="button" data-dl="copy">${esc(L('doc.copy'))}</button><span class="status muted" id="docMsg" role="status"></span></div>
    <h3 class="fs135 mt12">${esc(L('doc.preview'))}</h3><pre class="mdprev">${esc(md)}</pre>`;
}
function download(name, mime, text) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function fileBase() { const st = S.data.stats[S.stmt]; const base = (st && st.target) || (S.lang === 'tr' ? 'sorgu' : 'query'); return base.replace(/[^\p{L}\p{N}_.-]+/gu, '_').slice(0, 60) || 'sorgu'; }

// Okunamayan parçalar
function renderIssues() {
  const list = issueList(S.data, S.lang);
  $('issues').hidden = !list.length;
  $('issueCount').textContent = list.length ? `(${list.length})` : '';
  $('issueList').innerHTML = list.map(i => `<li><button type="button" class="link" data-goline="${i.line}">${esc(L('risk.line', { n: i.line }))}</button>: ${esc(i.label)}${i.text ? ` <code>${esc(i.text)}</code>` : ''}</li>`).join('');
}

// --- olaylar ---
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-tab],[data-node],[data-goline],[data-col],[data-lmode],[data-view],[data-rscope],[data-dl],[data-shownode]');
  if (!el || !S.data) return;
  if (el.dataset.gostmt != null && +el.dataset.gostmt !== S.stmt) { S.stmt = +el.dataset.gostmt; S.node = null; }
  if (el.dataset.tab) { S.tab = el.dataset.tab; renderTabs(); renderPanel(); if (el.closest('#riskSum') || el.closest('.detail')) $('tab-risks').focus(); return; }
  if (el.dataset.shownode) { S.node = el.dataset.shownode; S.tab = 'map'; render(); return; }
  if (el.dataset.node !== undefined && !el.dataset.goline) { S.node = el.dataset.node || null; renderPanel(); const f = S.node && document.querySelector(`.detail h3`); if (f && narrow()) f.scrollIntoView({ block: 'nearest' }); return; }
  if (el.dataset.goline) { goLine(+el.dataset.goline, el.dataset.goend); return; }
  if (el.dataset.col) { if (el.dataset.cmode === 'down') { S.linMode = 'down'; S.srcKey = el.dataset.col; } else { S.linMode = 'up'; S.linKey = el.dataset.col; } S.tab = 'lineage'; renderTabs(); renderPanel(); return; }
  if (el.dataset.lmode) { S.linMode = el.dataset.lmode; renderPanel(); return; }
  if (el.dataset.view) { S.view = el.dataset.view; renderPanel(); return; }
  if (el.dataset.rscope) { S.riskAll = el.dataset.rscope === 'all'; renderPanel(); return; }
  if (el.dataset.dl) {
    const msg = $('docMsg');
    if (el.dataset.dl === 'md') download(fileBase() + '.md', 'text/markdown;charset=utf-8', docMarkdown(S.data, S.lang));
    if (el.dataset.dl === 'svg') { const Lyt = layoutStmt(S.data, S.stmt); download(fileBase() + '-harita.svg', 'image/svg+xml', mapSvg(Lyt, { label: nodeLabel, badge: nodeBadge, standalone: true, title: summaryText(S.data, S.stmt, S.lang) })); }
    if (el.dataset.dl === 'copy') { navigator.clipboard && navigator.clipboard.writeText(docMarkdown(S.data, S.lang)).then(() => { if (msg) msg.textContent = L('doc.copied'); }, () => {}); }
  }
});
document.addEventListener('keydown', (ev) => {
  const g = ev.target.closest && ev.target.closest('g[role=button]');
  if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); S.node = g.dataset.node; renderPanel(); const again = document.querySelector(`g[data-node="${CSS.escape(S.node)}"]`); if (again) again.focus(); }
  if (ev.target.getAttribute && ev.target.getAttribute('role') === 'tab' && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) {
    const tabs = [...document.querySelectorAll('#tabs [role=tab]')]; const i = tabs.indexOf(ev.target);
    const nx = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; S.tab = nx.dataset.tab; renderTabs(); renderPanel(); $('tab-' + S.tab).focus();
  }
  if (ev.key === 'Escape' && S.node) { S.node = null; renderPanel(); }
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'srcSel') { S.srcKey = ev.target.value; renderPanel(); $('srcSel').focus(); }
  if (ev.target.id === 'stmt') { S.stmt = +ev.target.value; S.node = null; S.hi = null; const o = outputsOf(S.data, S.stmt); S.linKey = o[0] ? o[0].key : null; S.srcKey = null; render(); }
});
$('runBtn').addEventListener('click', analyzeNow);
$('sql').addEventListener('keydown', ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); analyzeNow(); } });
$('sql').addEventListener('input', () => { if (S.sample) { S.sample = false; $('sampleBadge').hidden = true; } });
$('sampleBtn').addEventListener('click', () => loadSample());
$('clearBtn').addEventListener('click', () => { $('sql').value = ''; S.sample = false; $('sampleBadge').hidden = true; S.data = null; $('result').hidden = true; $('status').textContent = ''; $('sql').focus(); });
$('dialect').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('schema').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('fileBtn').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', ev => { const f = ev.target.files[0]; if (f) readFile(f); ev.target.value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); const f = ev.dataTransfer.files[0]; if (f) readFile(f); });
async function readFile(f) {
  hideErr();
  if (!/\.(sql|txt)$/i.test(f.name)) { showErr(L('err.fileType')); return; }
  if (f.size > MAX_CHARS * 2) { showErr(L('err.tooLarge')); return; }
  try {
    const buf = await f.arrayBuffer();
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1254').decode(buf); }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    $('sql').value = text; S.sample = false; $('sampleBadge').hidden = true; analyzeNow();
  } catch { showErr(L('err.file')); }
}
$('langSwitch').addEventListener('click', () => {
  S.lang = S.lang === 'tr' ? 'en' : 'tr'; store.set('sh.lang', S.lang);
  const u = new URL(location.href); u.searchParams.set('lang', S.lang); history.replaceState(null, '', u);
  applyStatic();
  if (S.sample) loadSample(); else if (S.data) render();
});
matchMedia('(max-width: 640px)').addEventListener('change', () => { if (S.data && S.tab === 'map' && !S.view) renderPanel(); });

function loadSample() {
  $('sql').value = sampleSql(S.lang); $('schema').value = ''; $('dialect').value = 'auto';
  S.sample = true; $('sampleBadge').hidden = false; analyzeNow();
}

applyStatic();
loadSample();
export { S, DICT };
