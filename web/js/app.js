// Sorgu Haritası arayüzü. Durum tek bir nesnede (S) tutulur; her değişiklikten sonra ilgili parça
// yeniden çizilir. Çözümleme Web Worker'da yapılır; sonuç hydrate() ile Map'li yapıya döner.
// Ekrana yazılan her metin esc() ile kaçışlanır: tablo ve sütun adları kullanıcının sorgusundan gelir.
import { t, findingText, DICT, ruleLabel } from './i18n.js';
import { hydrate, traceUp, traceDown, outputsOf, mainStatement, applyFixes } from './core.js';
import { impactOf, projectMarkdown } from './project.js';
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
  linMode: 'up', linKey: null, srcKey: null, riskAll: false, hi: null, sample: false, req: 0, lineStarts: null,
  // 0.4.0: proje taraması ve düzeltme önerileri
  project: null, prFiles: null, prTab: 'files', prFilter: '', prTable: null, prTblFilter: '', fromProject: null, extraSchema: '', undo: null, fixMsg: ''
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
  const msg = { id, sql, dialect: $('dialect').value, schema: [$('schema').value, S.extraSchema].filter(Boolean).join('\n') };
  if (worker) worker.postMessage(msg);
  else {
    const core = await import('./core.js');
    try { onResult({ data: { id, ok: true, data: JSON.parse(JSON.stringify(core.serialize(core.run(sql, { dialect: msg.dialect, schema: msg.schema })))) } }); }
    catch (e) { onResult({ data: { id, ok: false, code: e.code || 'internal' } }); }
  }
}
function onResult(ev) {
  const m = ev.data; if (m.id !== S.req) return;
  if (m.progress) { $('status').textContent = L('pr.busy', { i: m.progress.i + 1, n: m.progress.n }); return; }
  $('runBtn').disabled = false;
  if (m.ok && m.project) { S.project = m.data; S.prTable = null; $('status').textContent = L('done', { ms: m.data.ms }); renderProject(); return; }
  if (!m.ok) { $('status').textContent = ''; showErr(m.code === 'tooLarge' ? L('err.tooLarge') : m.code === 'tooManyFiles' ? L('err.tooManyFiles') : (m.message || 'Hata')); return; }
  const data = hydrate(m.data);
  S.data = data; S.node = null; S.hi = null; S.srcKey = null;
  const main = mainStatement(data);
  S.stmt = main >= 0 ? main : 0;
  const outs = main >= 0 ? outputsOf(data, S.stmt) : [];
  S.linKey = outs[0] ? outs[0].key : null;
  $('status').textContent = L('done', { ms: data.ms });
  if (S.keepTab) { S.tab = S.keepTab; S.keepTab = null; } else if (!S.pendingLine) S.fixMsg = '';
  if (S.pendingLine) { const ln = S.pendingLine; S.pendingLine = null; const st = data.statements.find(x => x.line <= ln && (x.index === data.statements.length - 1 || data.statements[x.index + 1].line > ln)); if (st && data.stats[st.index] && data.stats[st.index].mappable) S.stmt = st.index; S.hi = { from: ln, to: ln }; S.tab = 'risks'; }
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
  $('result').hidden = false; $('project').hidden = true;
  $('backBar').hidden = !S.fromProject || !S.project;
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
    const sc = st.score != null ? st.score : null;
    rs.innerHTML = (sc != null ? `<span class="score ${scoreCls(sc)}" title="${esc(L('score.help'))}">${esc(L('score.label', { n: sc }))}</span> ` : '') + `<button class="link risklink ${cls}" type="button" data-tab="risks">${esc(riskText(d, S.stmt, S.lang))}</button>`;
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
  if (S.fixMsg) h += `<p class="fixmsg" role="status">${esc(S.fixMsg)} ${S.undo != null ? `<button type="button" class="btn ghost" data-undo="1">${esc(L('fix.undo'))}</button>` : ''}</p>`;
  if (!list.length) return h + `<p class="muted">${esc(L('risk.none'))}</p>`;
  const nfix = list.filter(f => f.params && f.params.fix).length;
  if (nfix) h += `<div class="btns"><button type="button" class="btn" data-applyfix="1">${esc(L('fix.applyAll', { n: nfix }))}</button><span class="muted fs13">${esc(L('fix.note'))}</span></div>`;
  h += '<div class="risks">';
  for (const f of list) {
    const ft = findingText(f, S.lang);
    const fx = f.params && f.params.fix;
    h += `<article class="risk ${f.sev}"><header><span class="sev ${f.sev}">${esc(L('sev.' + f.sev))}</span><h3>${esc(ft.title)}</h3></header>
      <p class="meta muted fs13">${S.riskAll ? esc(L('risk.stmt', { n: f.stmt + 1 })) + ' · ' : ''}<button type="button" class="link" data-goline="${f.line}" data-gostmt="${f.stmt}">${esc(L('risk.line', { n: f.line }))}</button>${f.node && d.nodes.get(f.node) ? ` · <button type="button" class="link" data-shownode="${esc(f.node)}" data-gostmt="${f.stmt}">${esc(L('tab.map'))}: ${esc(nodeName(d.nodes.get(f.node)))}</button>` : ''}</p>
      <p>${esc(ft.why)}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p>${fx ? `<div class="fixsql"><div class="fixhead"><b>${esc(L('fix.title'))}</b><button type="button" class="btn ghost sm" data-copyfix="${esc(fx.to)}">${esc(L('fix.copy'))}</button></div><pre class="was" aria-label="önce">${esc(fx.from)}</pre><pre class="now" aria-label="sonra">${esc(fx.to)}</pre></div>` : ''}</article>`;
  }
  return h + '</div>';
}

function scoreCls(n) { return n >= 85 ? 'ok' : n >= 60 ? 'mid' : 'high'; }

// --- Proje taraması ---
function renderProject() {
  const P = S.project; if (!P) return;
  $('result').hidden = true; $('project').hidden = false; hideErr();
  const T = P.totals;
  $('prTitle').textContent = L('pr.title', { f: T.files.toLocaleString(S.lang === 'tr' ? 'tr-TR' : 'en-GB'), s: T.statements.toLocaleString(S.lang === 'tr' ? 'tr-TR' : 'en-GB'), t: T.tables });
  $('prRisk').innerHTML = (P.score != null ? `<span class="score ${scoreCls(P.score)}" title="${esc(L('score.help'))}">${esc(L('score.label', { n: P.score }))}</span> ` : '') + `<span class="${T.high ? 'high' : T.mid ? 'mid' : 'ok'}">${esc(L('pr.risk', { h: T.high, m: T.mid, i: T.info, u: T.issues, ms: P.ms }))}</span>`;
  $('prSchema').textContent = T.schemaTables ? L('pr.schema', { n: T.schemaTables }) : '';
  const tabs = [['files', L('pr.tab.files')], ['tables', L('pr.tab.tables')], ['findings', L('pr.tab.findings') + (T.high + T.mid ? ` <b>${T.high + T.mid}</b>` : '')], ['report', L('pr.tab.report')]];
  $('prTabs').innerHTML = tabs.map(([k, label]) => `<button class="tab" type="button" role="tab" id="prtab-${k}" aria-controls="prPanel" aria-selected="${S.prTab === k}" tabindex="${S.prTab === k ? 0 : -1}" data-prtab="${k}">${label}</button>`).join('');
  renderPrPanel();
}
function renderPrPanel() {
  const P = S.project; const p = $('prPanel');
  p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'prtab-' + S.prTab);
  p.innerHTML = S.prTab === 'files' ? prFilesPanel() : S.prTab === 'tables' ? prTablesPanel() : S.prTab === 'findings' ? prFindingsPanel() : prReportPanel();
}
function prFilesPanel() {
  const P = S.project; const q = S.prFilter.toLowerCase();
  const rows = P.files.map((f, i) => ({ f, i })).filter(({ f }) => !q || f.name.toLowerCase().includes(q))
    .sort((a, b) => (a.f.score ?? 101) - (b.f.score ?? 101) || (b.f.high || 0) - (a.f.high || 0) || a.f.name.localeCompare(b.f.name));
  let h = `<label class="filter"><span class="vh">${esc(L('pr.filter'))}</span><input type="search" id="prFilter" placeholder="${esc(L('pr.filter'))}" value="${esc(S.prFilter)}"></label>`;
  h += `<div class="tblwrap"><table class="prt"><thead><tr><th>${esc(L('pr.col.file'))}</th><th class="num">${esc(L('pr.col.score'))}</th><th class="num">${esc(L('pr.col.high'))}</th><th class="num">${esc(L('pr.col.mid'))}</th><th class="num">${esc(L('pr.col.info'))}</th><th class="num">${esc(L('pr.col.issues'))}</th><th>${esc(L('pr.col.writes'))}</th></tr></thead><tbody>`;
  for (const { f, i } of rows.slice(0, 1000)) {
    const sc = f.error ? `<span class="muted">${esc(f.error === 'tooLarge' ? L('pr.skipped') : L('pr.err'))}</span>` : f.score == null ? `<span class="muted">${esc(L('pr.noScore'))}</span>` : `<span class="score ${scoreCls(f.score)}">${f.score}</span>`;
    h += `<tr><td><button type="button" class="link" data-propen="${i}" ${f.error ? 'disabled' : ''}>${esc(f.name)}</button></td><td class="num">${sc}</td><td class="num${f.high ? ' high' : ''}">${f.high || 0}</td><td class="num${f.mid ? ' mid' : ''}">${f.mid || 0}</td><td class="num">${f.info || 0}</td><td class="num">${f.issues || 0}</td><td class="fs13">${(f.writes || []).slice(0, 4).map(w => `<button type="button" class="link" data-prtable="${esc(w.name)}">${esc(w.name)}</button>`).join(', ')}${(f.writes || []).length > 4 ? ` +${f.writes.length - 4}` : ''}</td></tr>`;
  }
  return h + '</tbody></table></div>';
}
function prTablesPanel() {
  const P = S.project; const q = S.prTblFilter.toLowerCase();
  let h = `<div class="prgrid"><div><label class="filter"><span class="vh">${esc(L('pr.tbl.search'))}</span><input type="search" id="prTblFilter" placeholder="${esc(L('pr.tbl.search'))}" value="${esc(S.prTblFilter)}"></label>`;
  h += `<ul class="tlist">` + P.tables.filter(t => !q || t.name.includes(q)).slice(0, 400).map(t => `<li><button type="button" class="link${S.prTable === t.name ? ' on' : ''}" data-prtable="${esc(t.name)}">${esc(t.name)}</button> <span class="muted fs13">${esc(L('pr.tbl.writers'))} ${new Set(t.writers.map(x => x.file)).size} · ${esc(L('pr.tbl.readers'))} ${new Set(t.readers.map(x => x.file)).size}</span></li>`).join('') + '</ul></div><div class="imp">';
  if (!S.prTable) h += `<p class="muted">${esc(L('pr.tbl.pick'))}</p><p class="muted fs13">${esc(L('pr.feeds', { n: P.feeds.length }))}</p>`;
  else {
    const im = impactOf(P, S.prTable);
    if (im) {
      const fileBtn = (i, line) => `<button type="button" class="link" data-propen="${i}"${line ? ` data-prline="${line}"` : ''}>${esc(P.files[i].name)}</button>${line ? ` <span class="muted fs13">${esc(L('risk.line', { n: line }))}</span>` : ''}`;
      const uniq = list => { const m = new Map(); for (const x of list) if (!m.has(x.file)) m.set(x.file, x); return [...m.values()]; };
      const writers = uniq(im.writers), readers = uniq(im.readers);
      const indirect = im.chain.filter(c => c.depth > 1);
      h += `<h3>${esc(L('pr.imp.title', { t: im.table }))}</h3>`;
      h += `<h4>${esc(L('pr.imp.writers', { n: writers.length }))}</h4><ul>${writers.map(w => `<li>${fileBtn(w.file, w.lines && w.lines[0])}${w.how && w.how.length ? ` <span class="chip">${esc(w.how.join(', '))}</span>` : ''}</li>`).join('') || '<li class="muted">—</li>'}</ul>`;
      h += `<h4>${esc(L('pr.imp.direct', { n: readers.length }))}</h4><ul>${readers.map(r => `<li>${fileBtn(r.file, r.lines && r.lines[0])}</li>`).join('') || `<li class="muted">${esc(L('pr.imp.none'))}</li>`}</ul>`;
      if (indirect.length) h += `<h4>${esc(L('pr.imp.indirect', { n: indirect.length }))}</h4><ul>${indirect.slice(0, 200).map(c => `<li>${fileBtn(c.file)} <span class="muted fs13">${esc(L('pr.imp.depth', { n: c.depth }))} · ${esc(L('pr.imp.via', { t: c.via }))}</span></li>`).join('')}</ul>`;
    }
  }
  return h + '</div></div>';
}
function prFindingsPanel() {
  const P = S.project;
  const rc = Object.entries(P.ruleCounts).sort((a, b) => b[1] - a[1]);
  let h = `<h3 class="fs135">${esc(L('pr.rules'))}</h3><ul class="rc">${rc.map(([r, n]) => `<li><span>${esc(ruleLabel(r, S.lang))}</span><b>${n}</b></li>`).join('') || `<li class="muted">${esc(L('risk.none'))}</li>`}</ul>`;
  const top = [];
  P.files.forEach((f, i) => (f.findings || []).filter(x => x.sev === 'high' || x.sev === 'mid').forEach(x => top.push({ ...x, file: i })));
  top.sort((a, b) => (a.sev === 'high' ? 0 : 1) - (b.sev === 'high' ? 0 : 1));
  if (top.length) {
    h += `<h3 class="fs135">${esc(L('pr.top'))}</h3><div class="risks">`;
    for (const x of top.slice(0, 200)) {
      const ft = findingText(x, S.lang);
      h += `<article class="risk ${x.sev}"><header><span class="sev ${x.sev}">${esc(L('sev.' + x.sev))}</span><h3>${esc(ft.title)}</h3></header><p class="meta muted fs13"><button type="button" class="link" data-propen="${x.file}" data-prline="${x.line}">${esc(P.files[x.file].name)} · ${esc(L('risk.line', { n: x.line }))}</button></p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p></article>`;
    }
    h += '</div>';
  }
  return h;
}
function prReportPanel() {
  const md = projectMarkdown(S.project, S.lang, r => ruleLabel(r, S.lang));
  return `<p class="muted m0">${esc(L('pr.report.lead'))}</p><div class="btns mt12"><button class="btn primary" type="button" data-prdl="md">${esc(L('doc.md'))}</button><button class="btn" type="button" data-prdl="copy">${esc(L('doc.copy'))}</button><span class="status muted" id="prMsg" role="status"></span></div><h3 class="fs135 mt12">${esc(L('doc.preview'))}</h3><pre class="mdprev">${esc(md)}</pre>`;
}
async function readFiles(list) {
  hideErr();
  const files = [...list].filter(f => /\.sql$/i.test(f.name));
  if (!files.length) { showErr(L('err.noSqlFiles')); return; }
  if (files.length === 1) { readFile(files[0]); return; }
  if (files.length > 2000) { showErr(L('err.tooManyFiles')); return; }
  const out = [];
  for (const f of files) {
    const buf = await f.arrayBuffer();
    let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1254').decode(buf); }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    out.push({ name: f.webkitRelativePath || f.name, sql: text });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  S.prFiles = out; S.prTab = 'files'; S.prFilter = ''; S.prTable = null; S.fromProject = null; S.extraSchema = '';
  $('sql').value = ''; S.sample = false; $('sampleBadge').hidden = true; S.data = null;
  const id = ++S.req;
  $('status').textContent = L('pr.busy', { i: 0, n: out.length }); $('runBtn').disabled = true;
  const msg = { id, type: 'project', files: out, dialect: $('dialect').value, schema: $('schema').value };
  if (worker) worker.postMessage(msg);
  else {
    const pm = await import('./project.js');
    try { onResult({ data: { id, ok: true, project: true, data: pm.runProject(out, { dialect: msg.dialect, schema: msg.schema }) } }); }
    catch (e) { onResult({ data: { id, ok: false, code: e.code || 'internal' } }); }
  }
}
function openProjectFile(i, line) {
  const f = S.prFiles && S.prFiles[i]; if (!f) return;
  S.fromProject = { file: i, line: line || null }; S.extraSchema = S.project.schema || '';
  $('sql').value = f.sql; S.sample = false; $('sampleBadge').hidden = true; S.undo = null; S.fixMsg = '';
  S.pendingLine = line || null;
  analyzeNow();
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
  const pe = ev.target.closest('[data-prtab],[data-propen],[data-prtable],[data-prdl],[data-copyfix],[data-applyfix],[data-undo]');
  if (pe) {
    if (pe.dataset.prtab) { S.prTab = pe.dataset.prtab; renderProject(); $('prtab-' + S.prTab).focus(); return; }
    if (pe.dataset.propen) { openProjectFile(+pe.dataset.propen, pe.dataset.prline ? +pe.dataset.prline : null); return; }
    if (pe.dataset.prtable) { S.prTable = pe.dataset.prtable; S.prTab = 'tables'; renderProject(); return; }
    if (pe.dataset.prdl) {
      const md = projectMarkdown(S.project, S.lang, r => ruleLabel(r, S.lang));
      if (pe.dataset.prdl === 'md') download((S.lang === 'tr' ? 'proje-taramasi' : 'project-scan') + '.md', 'text/markdown;charset=utf-8', md);
      else navigator.clipboard && navigator.clipboard.writeText(md).then(() => { const m = $('prMsg'); if (m) m.textContent = L('doc.copied'); }, () => {});
      return;
    }
    if (pe.dataset.copyfix != null) { navigator.clipboard && navigator.clipboard.writeText(pe.dataset.copyfix).then(() => { pe.textContent = L('fix.copied'); }, () => {}); return; }
    if (pe.dataset.applyfix && S.data) {
      const list = S.riskAll ? S.data.findings : S.data.findings.filter(f => f.stmt === S.stmt);
      const r = applyFixes(S.sqlText, list);
      if (!r.applied) return;
      S.undo = S.sqlText; $('sql').value = r.sql;
      S.fixMsg = L('fix.applied', { n: r.applied, s: r.skipped ? L('fix.skipped', { n: r.skipped }) : '' }); S.keepTab = 'risks';
      analyzeNow(); return;
    }
    if (pe.dataset.undo && S.undo != null) { $('sql').value = S.undo; S.undo = null; S.fixMsg = ''; S.keepTab = 'risks'; analyzeNow(); return; }
  }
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
$('clearBtn').addEventListener('click', () => { $('sql').value = ''; S.sample = false; $('sampleBadge').hidden = true; S.data = null; S.project = null; S.prFiles = null; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = ''; $('result').hidden = true; $('project').hidden = true; $('status').textContent = ''; $('sql').focus(); });
$('dialect').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('schema').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('fileBtn').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', ev => { const fs = ev.target.files; if (fs.length > 1) readFiles(fs); else if (fs[0]) readFile(fs[0]); ev.target.value = ''; });
$('folderBtn').addEventListener('click', () => $('folderInput').click());
$('folderInput').addEventListener('change', ev => { if (ev.target.files.length) readFiles(ev.target.files); ev.target.value = ''; });
$('backBtn').addEventListener('click', () => { S.fromProject = null; S.extraSchema = ''; renderProject(); $('prtab-' + S.prTab).focus(); });
document.addEventListener('input', ev => {
  if (ev.target.id === 'prFilter') { S.prFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('prFilter'); el.focus(); el.setSelectionRange(pos, pos); }
  if (ev.target.id === 'prTblFilter') { S.prTblFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('prTblFilter'); el.focus(); el.setSelectionRange(pos, pos); }
});
const drop = $('drop');
drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); const fs = ev.dataTransfer.files; if (fs.length > 1) readFiles(fs); else if (fs[0]) readFile(fs[0]); });
async function readFile(f) {
  hideErr();
  if (!/\.(sql|txt)$/i.test(f.name)) { showErr(L('err.fileType')); return; }
  if (f.size > MAX_CHARS * 2) { showErr(L('err.tooLarge')); return; }
  try {
    const buf = await f.arrayBuffer();
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1254').decode(buf); }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    $('sql').value = text; S.sample = false; $('sampleBadge').hidden = true; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = ''; analyzeNow();
  } catch { showErr(L('err.file')); }
}
$('langSwitch').addEventListener('click', () => {
  S.lang = S.lang === 'tr' ? 'en' : 'tr'; store.set('sh.lang', S.lang);
  const u = new URL(location.href); u.searchParams.set('lang', S.lang); history.replaceState(null, '', u);
  applyStatic();
  if (S.sample) loadSample(); else if (S.project && !$('project').hidden) renderProject(); else if (S.data) render();
});
matchMedia('(max-width: 640px)').addEventListener('change', () => { if (S.data && S.tab === 'map' && !S.view) renderPanel(); });

function loadSample() {
  $('sql').value = sampleSql(S.lang); $('schema').value = ''; $('dialect').value = 'auto'; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = '';
  S.sample = true; $('sampleBadge').hidden = false; analyzeNow();
}

applyStatic();
loadSample();
export { S, DICT };
