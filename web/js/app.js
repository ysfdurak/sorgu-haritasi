// Sorgu Haritası arayüzü. Durum tek bir nesnede (S) tutulur; her değişiklikten sonra ilgili parça
// yeniden çizilir. Çözümleme Web Worker'da yapılır; sonuç hydrate() ile Map'li yapıya döner.
// Ekrana yazılan her metin esc() ile kaçışlanır: tablo ve sütun adları kullanıcının sorgusundan gelir.
import { t, findingText, DICT, ruleLabel, RULE_LABELS, checkSql, diffText, diffSummary, diffHasText, DIFF_GROUPS, ruleUrl, SITE } from './i18n.js';
import { EK, EK_GRUP, EK_GRUP_AD, EK_ADLAR } from './ek-kural.js';
import { hydrate, traceUp, traceDown, outputsOf, mainStatement, applyFixes, applyRisky, fixText, safeFix } from './core.js';
import { LIMITS } from './parser.js';
import { impactOf, projectMarkdown, powerbiItemImpact } from './project.js';
import { chainPanel } from './zincir-ekran.js';
import { flowSvg } from './flowmap.js';
import { matris } from './matris.js';
import { tekrarsiz, yerEki } from './tekrar.js';
import { schemaQuery } from './schemaquery.js';
import { diffQueries } from './diff.js';
import { xlsx, projectXlsx } from './xlsx.js';
import { layoutStmt, mapSvg, MAP_MAX, edgeChip } from './map.js';
import { sqlHtml } from './sqlview.js';
import { sampleSql } from './sample.js';
import { findDescription } from './describe.js';
import { summaryText, riskText, docMarkdown, issueList, assumedText } from './docgen.js';
import { DIALECTS } from './lexer.js';
import { readProjectFile, PROJECT_EXT, cozMetin } from './readers.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_CHARS = LIMITS.chars;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* yok */ } } };

// Tek dosyalık sürüm (SSMS menüsü): sorgu sayfanın içinde gelir, çözümleyici işçi de sayfaya gömülüdür (file:// adresinde ayrı dosya yüklenemez)
const ILK = (() => { try { return JSON.parse(document.getElementById('ilkSorgu').textContent); } catch { return null; } })();
const qsLang = new URLSearchParams(location.search).get('lang') || (ILK && ILK.dil);
const S = {
  lang: qsLang === 'en' || qsLang === 'tr' ? qsLang : (store.get('sh.lang') || 'tr'),
  data: null, sqlText: '', stmt: 0, tab: 'map', node: null, view: null,
  linMode: 'up', linKey: null, srcKey: null, riskAll: false, hi: null, sample: false, req: 0, lineStarts: null,
  // 0.4.0: proje taraması ve düzeltme önerileri
  project: null, prFiles: null, prTab: 'files', prFilter: '', prFolder: '', prShow: 50, userRun: false, prTable: null, prTblFilter: '', prMx: false, prMxDir: '', prMxCell: null, fromProject: null, extraSchema: '', undo: null, fixMsg: ''
};
const L = (k, p) => t(S.lang, k, p);
const narrow = () => matchMedia('(max-width: 640px)').matches;

// --- metinler ---
function applyStatic() {
  document.documentElement.lang = S.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = L(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-attr]')) for (const pair of el.dataset.i18nAttr.split(',')) { const [a, k] = pair.split(':'); el.setAttribute(a, L(k)); }
  $('langSwitch').setAttribute('lang', S.lang === 'tr' ? 'en' : 'tr'); $('kurallarLink').href = (location.protocol === 'file:' ? SITE : '') + (S.lang === 'tr' ? 'kurallar.html' : 'rules.html');
  document.title = S.lang === 'tr' ? 'Sorgu Haritası · SQL sorgusunun haritası, sütun kökeni ve riskleri' : 'Query Map · Map, column lineage and risks of a SQL query';
  document.querySelector('.brand h1').textContent = $('altAd').textContent = S.lang === 'tr' ? 'Sorgu Haritası' : 'Query Map';
  if (ILK && ILK.dosya) document.title = ILK.dosya + ' · ' + $('altAd').textContent;
  fillDialects();
  $('sampleBadge').textContent = S.lang === 'tr' ? 'Örnek sorgu' : 'Sample query';
}
function fillDialects() {
  const sel = $('dialect'); const cur = sel.value || 'auto';
  const det = S.data && S.data.detected ? S.data.detected.dialect : null;
  sel.innerHTML = `<option value="auto">${esc(L('in.auto'))}${det ? ' · ' + esc(L('d.' + det)) : ''}</option>` + DIALECTS.map(d => `<option value="${d}">${esc(L('d.' + d))}</option>`).join('');
  sel.value = cur;
}

// Önerilerin birlikte sınanacağı ayar: ekrandaki çözümlemeyle aynı diyalekt ve şema
const fixOpts = () => ({ dialect: S.data.dialect, schema: [$('schema').value, S.extraSchema].filter(Boolean).join('\n') });

// --- çözümleme ---
let worker = null;
let okuma = 0; // süren dosya okumasının sırası: okuma bitmeden başka dosya, örnek ya da sorgu açılırsa geç gelen eski dosya ekrana yazılmaz
try { const gomulu = document.getElementById('gomuluIsci'); worker = gomulu ? new Worker(URL.createObjectURL(new Blob([gomulu.textContent], { type: 'text/javascript' }))) : new Worker('js/worker.js', { type: 'module' }); worker.onmessage = onResult; worker.onerror = () => { worker = null; }; } catch { worker = null; }
async function analyzeNow() {
  ++okuma;
  const sql = $('sql').value;
  hideErr();
  if (!sql.trim()) { markStale(); showErr(L('err.empty')); return; }
  if (sql.length > MAX_CHARS) { showErr(L('err.tooLarge')); return; }
  const id = ++S.req;
  S.sqlText = sql; S.oldText = $('oldSql').value; S.lineStarts = null;
  $('status').textContent = L('busy'); $('runBtn').disabled = true;
  const msg = { id, sql, dialect: $('dialect').value, schema: [$('schema').value, S.extraSchema].filter(Boolean).join('\n'), config: uiConfig() };
  if (worker) worker.postMessage(msg);
  else {
    const core = await import('./core.js');
    try { onResult({ data: { id, ok: true, data: JSON.parse(JSON.stringify(core.serialize(core.run(sql, { dialect: msg.dialect, schema: msg.schema, config: msg.config })))) } }); }
    catch (e) { onResult({ data: { id, ok: false, code: e.code || 'internal' } }); }
  }
}
function onResult(ev) {
  const m = ev.data; if (m.id !== S.req) return;
  if (m.progress) { $('status').textContent = L('pr.busy', { i: m.progress.i + 1, n: m.progress.n }); return; }
  $('runBtn').disabled = false; $('main').classList.remove('acilis');
  if (m.ok && m.project) { S.project = m.data; S.prTable = null; S.trend = trendOf(m.data); $('status').textContent = L('done', { ms: m.data.ms }); renderProject(); if (S.zc) $('prTabs').scrollIntoView({ block: 'start' }); return; } // örnek proje: zincir ekranın altında kalmasın
  if (!m.ok) { $('status').textContent = ''; showErr(m.code === 'tooLarge' ? L('err.tooLarge') : m.code === 'tooManyFiles' ? L('err.tooManyFiles') : (m.message || 'Hata')); return; }
  const data = hydrate(m.data);
  S.data = data; S.node = null; S.hi = null; S.srcKey = null;
  const main = mainStatement(data);
  S.stmt = main >= 0 ? main : 0;
  const outs = main >= 0 ? outputsOf(data, S.stmt) : [];
  S.linKey = outs[0] ? outs[0].key : null;
  $('status').textContent = L('done', { ms: data.ms });
  S.diff = null;
  const oldSql = $('oldSql').value;
  if (oldSql.trim()) { try { S.diff = diffQueries(oldSql, S.sqlText, { dialect: $('dialect').value, schema: [$('schema').value, S.extraSchema].filter(Boolean).join('\n') }); if (S.userRun) S.tab = 'diff'; } catch { S.diff = null; } }
  else if (S.tab === 'diff') S.tab = 'map';
  // Kendi sorgusunu çalıştıran önce hatayı görsün; sekmeyi kendisi seçtiyse yerinde kalır
  else if (S.userRun && !S.sekmeSecildi && data.stats[S.stmt]) S.tab = data.stats[S.stmt].high + data.stats[S.stmt].mid ? 'risks' : 'map';
  if (S.keepTab) { S.tab = S.keepTab; S.keepTab = null; } else if (!S.pendingLine) S.fixMsg = '';
  if (S.pendingLine) { const ln = S.pendingLine; S.pendingLine = null; const st = data.statements.find(x => x.line <= ln && (x.index === data.statements.length - 1 || data.statements[x.index + 1].line > ln)); if (st && data.stats[st.index] && data.stats[st.index].mappable) S.stmt = st.index; S.hi = { from: ln, to: ln }; S.tab = 'risks'; }
  $('schemaCount').textContent = data.schema.tables ? `(${data.schema.tables})` : '';
  fillDialects();
  render();
  if (main < 0) showErr(L('err.nothing'));
  // Telefonda sonuç cümlesi giriş kutusunun altında kalır: kullanıcı çalıştırdıysa sonuca kaydır
  if ((S.userRun || S.fromProject) && narrow()) $('summary').scrollIntoView({ block: 'start', behavior: 'smooth' });
  S.userRun = false;
}
function showErr(msg) { const e = $('err'); e.textContent = msg; e.hidden = false; $('result').hidden = false; $('sql').setAttribute('aria-invalid', 'true'); $('sql').setAttribute('aria-describedby', 'err'); }
function hideErr() { $('err').hidden = true; $('sql').removeAttribute('aria-invalid'); $('sql').removeAttribute('aria-describedby'); }

// --- çizim ---
function render() {
  const d = S.data; if (!d) return;
  $('result').hidden = false; $('project').hidden = true; setProjMode(false); document.body.classList.toggle('yan', !S.sample && !S.fromProject && !(ILK && S.sqlText === ILK.sql)); // geniş ekranda sorgu solda, sonuç sağda
  $('backBar').hidden = !S.fromProject || !S.project;
  const multi = d.stats.filter(s => s.mappable).length > 1;
  $('stmtbar').hidden = !multi;
  if (multi) {
    // Yalnız haritalanan ifadeler listelenir; okunmayanlar (SET, DECLARE, prosedür başlığı) "Okunamayan parçalar"da
    $('stmt').innerHTML = d.stats.filter(s => s.mappable).map(s => `<option value="${s.index}"${s.index === S.stmt ? ' selected' : ''}>${s.index + 1}. ${esc(L('st.kind.' + (s.islem || s.kind)))}${s.target ? ' ' + esc(s.target) : ''}${s.dynamic ? ' · ' + esc(L('st.dynamic')) : ''}${s.cursor ? ' · ' + esc(L('st.cursor')) : ''} · ${esc(L('risk.line', { n: s.line }))}${s.high + s.mid ? ' · ' + esc(L('tab.risks').toLowerCase()) + ' ' + (s.high + s.mid) : ''}</option>`).join('');
    $('scriptSum').textContent = L('sum.script', { n: d.statements.length, read: d.stats.filter(s => s.mappable).length });
  }
  const st = d.stats[S.stmt];
  $('summary').textContent = st && st.mappable ? summaryText(d, S.stmt, S.lang) : '';
  const rs = $('riskSum');
  if (st && st.mappable) {
    const cls = st.high ? 'high' : st.mid || (!st.info && issueList(d, S.lang).length) ? 'mid' : 'ok';   // okunamayan parça varken yeşil değil
    // Tek sorguda puan değil en yüksek risk yazılır (SQH-04): "80/100" tabloyu boşaltan sorguyu iyi gösteriyordu. Puan proje taramasında sıralama içindir
    const top = st.high ? 'high' : st.mid ? 'mid' : null;
    rs.innerHTML = (top ? `<span class="score ${top}">${esc(L('risk.top.' + top))}</span> ` : '') + `<button class="link risklink ${cls}" type="button" data-tab="risks">${esc(riskText(d, S.stmt, S.lang))}</button>` + (S.sample ? ` <span class="muted fs13">${esc(L('risk.sampleNote'))}</span>` : '');
  } else rs.innerHTML = '';
  const av = st && st.mappable ? assumedText(d, S.stmt, S.lang) : '';
  $('assumed').textContent = av; $('assumed').hidden = !av;
  const any = d.stats.some(s => s.mappable);
  $('tabs').hidden = $('panel').hidden = !any;
  renderTabs(); renderPanel(); renderIssues();
}
function renderTabs() {
  const d = S.data; const st = d.stats[S.stmt];
  const n = st ? st.high + st.mid + st.info : 0;
  const tabs = [['map', L('tab.map')], ['lineage', L('tab.lineage')], ['risks', L('tab.risks') + (n ? ` <b>${n}</b>` : '')], ['sql', L('tab.sql')], ['doc', L('tab.doc')]];
  if (S.diff) { const T = S.diff.totals; tabs.splice(0, 0, ['diff', L('tab.diff') + (T.rows + T.values + T.unsure + T.order ? ` <b>${T.rows + T.values + T.unsure + T.order}</b>` : '')]); }
  $('tabs').innerHTML = tabs.map(([k, label]) => `<button class="tab" type="button" role="tab" id="tab-${k}" aria-controls="panel" aria-selected="${S.tab === k}" tabindex="${S.tab === k ? 0 : -1}" data-tab="${k}">${label}</button>`).join('');
  $('panel').setAttribute('role', 'tabpanel'); $('panel').setAttribute('aria-labelledby', 'tab-' + S.tab);
}
function renderPanel() {
  const p = $('panel'); const st = S.data.stats[S.stmt];
  if (!st || !st.mappable) { p.innerHTML = S.tab === 'sql' ? sqlPanel() : `<p class="muted">${esc(L('map.empty'))}</p>`; markStale(); return; }
  if (S.tab === 'diff' && S.diff) { p.innerHTML = diffPanel(); markStale(); return; }
  p.innerHTML = S.tab === 'map' ? mapPanel() : S.tab === 'lineage' ? linPanel() : S.tab === 'risks' ? riskPanel() : S.tab === 'sql' ? sqlPanel() : docPanel();
  if (S.tab === 'sql') scrollHi();
  // Az taşan harita sığdırılır, çok geniş olan okunur kalsın diye kaydırılır
  if (S.tab === 'map') for (const v of document.querySelectorAll('#panel svg.qmap')) { const k = v.parentElement, w = +v.getAttribute('width') || 0; if (w > k.clientWidth && w < k.clientWidth * 1.35 && v.getAttribute('viewBox')) { v.style.width = '100%'; v.style.height = 'auto'; } }
  markStale();
}
// SQL (ya da önceki sürüm kutusu) değişti ama yeniden çözümlenmedi: ekrandaki harita, puan ve belge eski sorguya aittir
function markStale() {
  // Çizilmiş harita yoksa (hiçbir ifade okunamadı) "aşağıdaki harita" da yoktur (SQH-07)
  const st = !!S.data && !$('result').hidden && S.data.stats.some(s => s.mappable) && ($('sql').value !== S.sqlText || $('oldSql').value !== (S.oldText || ''));
  $('staleBar').hidden = !st; $('result').classList.toggle('stale', st);
  for (const b of document.querySelectorAll('#panel [data-dl]')) b.disabled = st;
}
// Kutudaki kullanıcı metni başka bir metinle değişmeden önce saklanır; "Geri getir" ile döner
function keepText() {
  const v = $('sql').value; if (!v.trim() || S.sample) return;
  S.lost = { sql: v, schema: $('schema').value, dialect: $('dialect').value }; $('lostBar').hidden = false;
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
// Bulgular ve bağlar düğüme göre bir kez dizinlenir; kutu başına hepsini taramak dev ifadede sayfayı 5 saniye donduruyordu
let dizin = {};
function dugumDizini() {
  if (dizin.data === S.data && dizin.stmt === S.stmt) return dizin;
  const bulgu = new Map(), giren = new Map();
  for (const f of S.data.findings) if (f.stmt === S.stmt && f.node) { let b = bulgu.get(f.node); if (!b) bulgu.set(f.node, b = { high: 0, mid: 0 }); if (f.sev in b) b[f.sev]++; }
  for (const e of S.data.edges) { const l = giren.get(e.to); if (l) l.push(e); else giren.set(e.to, [e]); }
  return (dizin = { data: S.data, stmt: S.stmt, bulgu, giren });
}
const nodeBadge = n => dugumDizini().bulgu.get(n.id) || { high: 0, mid: 0 };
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
const LISTE_EN = 400, LISTE_BAG = 40; // ekrana basılan satır ve bağ sayısı; kalanı sayıyla söylenir
function listView(Lyt) {
  const groups = [['k.table', n => n.kind === 'table'], ['doc.h.steps', n => !['table', 'result', 'target', 'view'].includes(n.kind)], ['n.result', n => ['result', 'target', 'view'].includes(n.kind)]];
  const titles = { 'k.table': S.lang === 'tr' ? 'Kaynak tablolar' : 'Source tables' };
  let h = '<div class="nlist">';
  for (const [k, f] of groups) {
    const ns = Lyt.nodes.filter(f); if (!ns.length) continue;
    h += `<h3 class="fs135">${esc(titles[k] || L(k))}</h3><ul>`;
    for (const n of ns.slice(0, LISTE_EN)) {
      const lab = nodeLabel(n), b = nodeBadge(n);
      const gir = dugumDizini().giren.get(n.id) || [], ins = gir.slice(0, LISTE_BAG).map(e => { const c = edgeChip(e); return `${esc(nodeLabel(S.data.nodes.get(e.from)).name)}${c ? ` <span class="chipi">${esc(c)}</span>` : ''}`; });
      h += `<li><button type="button" class="nrow k-${n.kind}${S.node === n.id ? ' sel' : ''}" data-node="${esc(n.id)}"><b>${esc(lab.name)}</b> <span class="muted">${esc(lab.sub)}</span>${b.high ? ` <span class="sev high">${b.high}</span>` : ''}${b.mid ? ` <span class="sev mid">${b.mid}</span>` : ''}${ins.length ? `<span class="ins">← ${ins.join(', ')}${gir.length > ins.length ? ` … +${gir.length - ins.length}` : ''}</span>` : ''}</button></li>`;
    }
    if (ns.length > LISTE_EN) h += `<li class="muted">… +${ns.length - LISTE_EN}</li>`;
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
// '*' sonuç sütunuysa SELECT * (bütün sütunlar), kaynak tablodaysa satır sayımıdır (COUNT(*))
const colLabel = c => c.name === '*' ? `* (${L(c.kind === 'star' || (S.data && S.data.cols.get(c.key) || {}).kind === 'star' ? 'lin.allCols' : 'lin.rows')})` : c.name;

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
  // 0.5.0: veritabanındaki açıklama (MS_Description / COMMENT)
  const dsc = [...new Set(leaves.filter(l => l.column).map(l => findDescription(d.descriptions, l.table, l.column)).filter(Boolean).map(e => `${e.column}: ${e.text}`))];
  if (dsc.length) h += `<h4>${esc(L('lin.desc'))}</h4><p class="desc">${dsc.map(esc).join('<br>')}</p>`;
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
  const asil = d.findings.filter(f => !f.ek), ekler = d.findings.filter(f => f.ek);
  const list = S.riskAll ? asil : asil.filter(f => f.stmt === S.stmt);
  let h = '';
  if (d.statements.length > 1) h += `<div class="seg" role="group"><button type="button" class="segb" data-rscope="this" aria-pressed="${!S.riskAll}">${esc(L('risk.this'))}</button><button type="button" class="segb" data-rscope="all" aria-pressed="${S.riskAll}">${esc(L('risk.all'))} (${asil.length})</button></div>`;
  if (S.fixMsg) h += `<p class="fixmsg" role="status">${esc(S.fixMsg)} ${S.undo != null ? `<button type="button" class="btn ghost" data-undo="1">${esc(L('fix.undo'))}</button>` : ''}</p>`;
  const sup = (d.suppressed || []).filter(x => S.riskAll || d.statements.some(st => st.index === S.stmt && x.line >= st.line && x.line <= lineOf(st.end || 0)));
  if (sup.length) h += `<p class="muted fs13 m0">${esc(L('risk.suppressed', { n: sup.length }))}</p>`;
  if (!list.length) { const k = issueList(S.data, S.lang).length; return h + `<p class="muted">${esc(k ? L('sum.risk0Part', { n: k }) : L('risk.none'))}</p>` + ekPanel(ekler); }
  const gorunen = tekrarsiz(list);
  const nfix = list.filter(safeFix).length, nman = list.filter(f => f.params && f.params.fix).length - nfix;
  if (nfix) h += `<div class="btns"><button type="button" class="btn" data-applyfix="1">${esc(L('fix.applyAll', { n: nfix }))}</button><span class="muted fs13">${esc(L('fix.note'))}</span></div>`;
  if (nman) h += `<p class="muted fs13 m0" id="fixManual">${esc(L('fix.manual', { n: nman }))}</p>`;
  // Yüksek ya da orta bulgu varken bilgi düzeyi kapalı durur: önemli olan önce görünür
  const nInfo = gorunen.filter(f => f.sev === 'info').length, kapat = nInfo > 0 && nInfo < gorunen.length; let acildi = false;
  h += '<div class="risks">';
  for (const f0 of gorunen) { const f = f0.asil || f0;
    if (kapat && f.sev === 'info' && !acildi) { acildi = true; h += `</div><details class="bilgiler"${S.bilgiAcik ? ' open' : ''}><summary>${esc(L('risk.infos', { n: nInfo }))}</summary><div class="risks">`; }
    const ft = findingText(f, S.lang);
    const fx = f.params && f.params.fix;
    const fi = d.findings.indexOf(f);
    h += `<article class="risk ${f.sev}"><header><span class="sev ${f.sev}">${esc(L('sev.' + f.sev))}</span>${sevNote(f)}<h3>${esc(ft.title)}</h3></header>
      <p class="meta muted fs13">${S.riskAll ? esc(L('risk.stmt', { n: f.stmt + 1 })) + ' · ' : ''}<button type="button" class="link" data-goline="${f.line}" data-gostmt="${f.stmt}">${esc(L('risk.line', { n: f.line }))}</button>${f.node && d.nodes.get(f.node) ? ` · <button type="button" class="link" data-shownode="${esc(f.node)}" data-gostmt="${f.stmt}">${esc(L('tab.map'))}: ${esc(nodeName(d.nodes.get(f.node)))}</button>` : ''}</p>
      ${f0.yer ? `<details class="yerler"><summary>${esc(L('risk.more', { n: f0.yer.length }))}</summary><p class="fs13">${f0.yer.slice(0, 200).map(y => `<button type="button" class="link" data-goline="${y.line}" data-gostmt="${y.stmt}">${esc(L('risk.line', { n: y.line }))}</button>`).join(' · ')}</p></details>` : ''}<p>${esc(ft.why)}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p>${fx ? `<div class="fixsql"><div class="fixhead"><b>${esc(L('fix.title'))}</b>${fx.del ? '' : `<button type="button" class="btn ghost sm" data-copyfix="${esc(fx.to)}">${esc(L('fix.copy'))}</button>`}</div><pre class="was" aria-label="${esc(L('fix.was'))}">${esc(fx.from)}</pre><pre class="now" aria-label="${esc(L('fix.now'))}">${esc(fixText(fx, S.lang))}</pre>${fx.safe ? '' : `<p class="muted fs13 m0">${esc(L('fix.changes'))}</p>`}</div>` : ''}
      ${f.params && f.params.check ? `<details class="chk"><summary>${esc(L('chk.title'))}</summary><p class="muted fs13">${esc(L('chk.hint'))}</p><pre>${esc(checkSql(f.params.check, S.lang))}</pre><button type="button" class="btn ghost sm" data-copyfix="${esc(checkSql(f.params.check, S.lang))}">${esc(L('fix.copy'))}</button></details>` : ''}
      <div class="ract">${fx && fx.safe ? `<button type="button" class="btn sm" data-applyone="${fi}">${esc(L('fix.one'))}</button>` : fx && !fx.dinamik ? `<button type="button" class="btn ghost sm" data-applyone="${fi}">${esc(L('fix.risky'))}</button>` : ''}<button type="button" class="btn ghost sm" data-ignore="${fi}" title="${esc(L('risk.ignoreTitle', { r: f.rule }))}">${esc(L('risk.ignore'))}</button>${ruleUrl(f.rule, S.lang) ? `<a class="fs13" href="${ruleUrl(f.rule, S.lang)}" target="_blank" rel="noopener">${esc(L('risk.rule'))}</a>` : ''}</div></article>`;
  }
  return h + (acildi ? '</div></details>' : '</div>') + ekPanel(ekler);
}
// Ekip kuralları: hata değil yazım kararıdır; risklerin altında, gruplu ve kısa durur
function ekPanel(ekler) {
  if (!ekler.length) return '';
  const nf = ekler.filter(safeFix).length, d = S.data;
  let h = `<section class="ekler"><h3>${esc(L('ek.title'))} (${ekler.length})</h3><p class="muted fs13 m0">${esc(L('ek.note'))}</p>${nf ? `<p class="btns"><button type="button" class="btn sm" data-applyek="1">${esc(L('ek.apply', { n: nf }))}</button></p>` : ''}`;
  for (const g of EK_GRUP) { const l = ekler.filter(f => f.ek === g); if (!l.length) continue;
    h += `<h4>${esc(EK_GRUP_AD[S.lang][g])}</h4>` + l.map(f => { const ft = findingText(f, S.lang), fi = d.findings.indexOf(f); return `<details class="ek"><summary>${esc(ft.title)}</summary><p>${esc(ft.why)}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p><div class="ract"><button type="button" class="btn ghost sm" data-goline="${f.line}" data-gostmt="${f.stmt}">${esc(L('risk.line', { n: f.line }))}</button>${safeFix(f) ? `<button type="button" class="btn sm" data-applyone="${fi}">${esc(L('ek.fixAll', { n: f.params.fix.cok.length }))}</button>` : ''}<button type="button" class="btn ghost sm" data-ekkapat="${f.rule}">${esc(L('ek.off'))}</button></div></details>`; }).join(''); }
  return h + '</section>';
}

function diffPanel() {
  const D = S.diff;
  let h = `<p class="lead2">${esc(diffSummary(D, S.lang))}</p>`;
  for (const st of D.statements) {
    if (!st.changes.length) continue;
    if (D.statements.length > 1) h += `<h3 class="fs135">${esc(st.script ? L('df.script') : st.label)}</h3>`;
    for (const imp of DIFF_GROUPS) {
      const cs = st.changes.filter(c => c.impact === imp); if (!cs.length) continue;
      h += `<h4 class="dfh ${imp}">${esc(L('df.' + imp))} (${cs.length})</h4><ul class="dfl">`;
      for (const c of cs) {
        h += `<li class="${c.kind}">${c.line ? `<button type="button" class="link" data-goline="${c.line}">${esc(L('risk.line', { n: c.line }))}</button> · ` : ''}${esc(diffText(c, S.lang))}`;
        if (diffHasText(c)) h += `<div class="fixsql"><pre class="was">${esc(c.from || '—')}</pre><pre class="now">${esc(c.to || '—')}</pre></div>`;
        else if (c.kind === 'joinAdded' && c.cond) h += ` <code>ON ${esc(c.cond)}</code>`;
        if (L('df.why.' + c.kind) !== 'df.why.' + c.kind) h += `<p class="muted fs13 m0">${esc(L('df.why.' + c.kind))}</p>`;
        h += '</li>';
      }
      h += '</ul>';
    }
  }
  return h;
}
// Eğilim: aynı klasörün önceki taramasının yalnız sayıları bu tarayıcıda tutulur (SQL metni saklanmaz)
function trendOf(P) {
  // Klasör seçildiyse kök klasör adı; tek tek dosya seçildiyse dosya adlarının özeti (farklı seçimler karışmasın)
  const names = [...new Set(P.files.map(f => f.name))].sort().join('|');
  let hsh = 0; for (let i = 0; i < names.length; i++) hsh = (hsh * 31 + names.charCodeAt(i)) | 0;
  const top = (P.files[0] && P.files[0].name.includes('/') ? P.files[0].name.split('/')[0] : '') || 'secim-' + (hsh >>> 0).toString(36);
  const k = 'sh.trend.' + top + '.' + P.dialect;
  let prev = null; try { prev = JSON.parse(store.get(k) || 'null'); } catch { prev = null; }
  const T = P.totals; store.set(k, JSON.stringify({ at: Date.now(), high: T.high, mid: T.mid, filesHigh: T.filesHigh, files: T.files, score: P.score, metrics: T.metricsInconsistent || 0 }));
  return prev;
}
const lineable = f => !f.origin || f.origin.kind === 'dbt'; // dbt modelinde satırlar dosyadakiyle aynı
function originChip(f) { return f && f.origin ? ` <span class="chip org ${f.origin.kind}">${esc(L('org.' + f.origin.kind))}</span>` : ''; }
function setProjMode(on) {
  document.body.classList.toggle('projmode', !!on);
  $('projBar').hidden = !on;
  if (on && S.project) $('projBarText').textContent = L('pr.bar', { n: S.prFiles ? S.prFiles.length : S.project.totals.files });
}
function scoreCls(n) { return n >= 85 ? 'ok' : n >= 60 ? 'mid' : 'high'; }

// --- Proje taraması ---
function renderProject() { document.body.classList.remove('yan');
  const P = S.project; if (!P) return;
  $('result').hidden = true; $('project').hidden = false; hideErr();
  const T = P.totals;
  // Yalnız Power BI dosyası verildiyse SQL sayaçları (0 dosya) yerine model özeti gösterilir ve Power BI sekmesi açılır
  const pbiOnly = (P.powerbi || []).length && !P.files.some(f => !f.error && !(f.origin && f.origin.kind === 'powerbi'));
  if (pbiOnly && S.prTab === 'files' && !S.prTabChosen) S.prTab = 'powerbi';
  // SQL ve rapor birlikte okunduysa ilk iş zincirdir
  if (!pbiOnly && S.prTab === 'files' && !S.prTabChosen && (P.powerbi || []).some(g => g.visuals.some(v => v.fields.length))) S.prTab = 'chain';
  if (pbiOnly) { const G = P.powerbi; $('prTitle').textContent = L('pr.titlePbi', { g: G.length, t: G.reduce((a, g) => a + g.tables.length, 0), m: T.pbiMeasures, v: T.pbiVisuals }); }
  else $('prTitle').textContent = L('pr.title', { f: T.files.toLocaleString(S.lang === 'tr' ? 'tr-TR' : 'en-GB'), s: T.statements.toLocaleString(S.lang === 'tr' ? 'tr-TR' : 'en-GB'), t: T.tables });
  // Ortalama puan yüzlerce dosyada sorunları eritir (331 dosyada 9 yüksek risk varken 99/100); başlık riskli dosya sayısını söyler
  $('prRisk').innerHTML = [pbiOnly ? '' : null, T.filesHigh ? `<span class="pill high">${esc(L('pr.head.high', { n: T.filesHigh }))}</span>` : '', T.filesMid ? `<span class="pill mid">${esc(L('pr.head.mid', { n: T.filesMid }))}</span>` : '', T.filesUnread ? `<span class="pill mid">${esc(L('pr.head.unread', { n: T.filesUnread }))}</span>` : '', pbiOnly ? '' : `<span class="pill ok">${esc(L('pr.head.clean', { n: T.filesClean }))}</span>`, T.metricsInconsistent ? `<button type="button" class="pill mid linkpill" data-prtab="metrics">${esc(L('pr.head.metrics', { n: T.metricsInconsistent }))}</button>` : '', T.pbiHigh ? `<button type="button" class="pill high linkpill" data-prtab="powerbi">${esc(L('pr.head.pbi', { n: T.pbiHigh }))}</button>` : '', T.pbiUnusedMeasures ? `<button type="button" class="pill linkpill" data-prtab="powerbi">${esc(L('pr.head.pbiUnused', { n: T.pbiUnusedMeasures }))}</button>` : '', P.score != null ? `<span class="muted fs13" title="${esc(L('score.help'))}">${esc(L('pr.avg', { n: P.score }))}</span>` : ''].filter(Boolean).join(' ');
  const tr0 = S.trend; const dt = tr0 ? new Date(tr0.at).toLocaleString(S.lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const C0 = T.consumers || {}, prAssumed = P.files.filter(f => (f.assumed || []).length).length;
  $('prSchema').textContent = [C0.powerbi || C0.ssis || C0.ssrs ? L('pr.consumers', { p: C0.powerbi || 0, s: C0.ssis || 0, r: C0.ssrs || 0 }) : '', T.dbtModels ? L('pr.dbt', { n: T.dbtModels }) : '', T.dbtTests ? L('pr.dbtTests', { n: T.dbtTests }) : '', T.pbixCompressed ? L('pr.pbixN', { n: T.pbixCompressed }) : '', T.described ? L('pr.gloss', { n: T.described }) : '', tr0 ? L('pr.trend', { d: dt, a: tr0.high, b: T.high, c: tr0.mid, e: T.mid }) : '', pbiOnly ? '' : L('pr.head.issues', { u: T.issues, ms: P.ms }), T.suppressed ? L('pr.head.sup', { n: T.suppressed }) : '', T.schemaTables ? L('pr.schema', { n: T.schemaTables }) : '', prAssumed ? L('assumed.screen', { n: prAssumed }) : ''].filter(Boolean).join(' · ');
  setProjMode(true);
  const tabs = [['files', L('pr.tab.files')], ['tables', L('pr.tab.tables')], ['metrics', L('pr.tab.metrics') + (T.metricsInconsistent ? ` <b>${T.metricsInconsistent}</b>` : '')], ['findings', L('pr.tab.findings') + (T.high + T.mid ? ` <b>${T.high + T.mid}</b>` : '')], ...((P.powerbi || []).length || S.zc ? [['chain', L('pr.tab.chain')]] : []), ...((P.powerbi || []).length ? [['powerbi', 'Power BI' + (T.pbiHigh ? ` <b>${T.pbiHigh}</b>` : '')]] : []), ['report', L('pr.tab.report')]];
  $('prTabs').innerHTML = tabs.map(([k, label]) => `<button class="tab" type="button" role="tab" id="prtab-${k}" aria-controls="prPanel" aria-selected="${S.prTab === k}" tabindex="${S.prTab === k ? 0 : -1}" data-prtab="${k}">${label}</button>`).join('');
  const box = $('prTabs'), on = $('prtab-' + S.prTab); if (on && box.scrollWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - box.offsetLeft - 40; // dar ekranda seçili sekme görünür kalsın
  renderPrPanel();
}
function renderPrPanel() {
  const P = S.project; const p = $('prPanel');
  p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'prtab-' + S.prTab);
  p.innerHTML = S.prTab === 'files' ? prFilesPanel() : S.prTab === 'tables' ? prTablesPanel() : S.prTab === 'metrics' ? prMetricsPanel() : S.prTab === 'findings' ? prFindingsPanel() : S.prTab === 'chain' ? prChainPanel() : S.prTab === 'powerbi' ? prPowerBIPanel() : prReportPanel();
}
const dirOf = n => { const i = n.lastIndexOf('/'); return i < 0 ? '' : n.slice(0, i); };
const baseOf = n => n.slice(n.lastIndexOf('/') + 1);
function prFilesPanel() {
  const P = S.project; const q = S.prFilter.toLowerCase();
  const dirs = new Map(); for (const f of P.files) { const d = dirOf(f.name); dirs.set(d, (dirs.get(d) || 0) + 1); }
  const rowsAll = P.files.map((f, i) => ({ f, i })).filter(({ f }) => (!q || f.name.toLowerCase().includes(q)) && (!S.prFolder || dirOf(f.name) === S.prFolder))
    .sort((a, b) => (a.f.score ?? 101) - (b.f.score ?? 101) || (b.f.high || 0) - (a.f.high || 0) || a.f.name.localeCompare(b.f.name));
  const rows = rowsAll.slice(0, S.prShow);
  let h = `<div class="filters"><label class="filter"><span class="vh">${esc(L('pr.filter'))}</span><input type="search" id="prFilter" placeholder="${esc(L('pr.filter'))}" value="${esc(S.prFilter)}"></label>`;
  if (dirs.size > 1) h += `<label class="filter"><span class="vh">${esc(L('pr.folder'))}</span><select id="prFolder"><option value="">${esc(L('pr.folder.all', { n: P.files.length }))}</option>${[...dirs].sort((a, b) => a[0].localeCompare(b[0])).map(([d, n]) => `<option value="${esc(d)}"${S.prFolder === d ? ' selected' : ''}>${esc(d || '/')} (${n})</option>`).join('')}</select></label>`;
  h += '</div>';
  h += `<div class="tblwrap"><table class="prt"><thead><tr><th>${esc(L('pr.col.file'))}</th><th class="num">${esc(L('pr.col.score'))}</th><th class="num">${esc(L('pr.col.high'))}</th><th class="num">${esc(L('pr.col.mid'))}</th><th class="num">${esc(L('pr.col.info'))}</th><th class="num">${esc(L('pr.col.issues'))}</th><th>${esc(L('pr.col.writes'))}</th></tr></thead><tbody>`;
  for (const { f, i } of rows) {
    const sc = f.error ? `<span class="muted"${f.error === 'pbixCompressed' ? ` title="${esc(L('pr.pbixHelp'))}"` : ''}>${esc(f.error === 'tooLarge' ? L('pr.skipped') : f.error === 'pbixCompressed' ? L('pr.pbix') : f.error === 'noSqlSource' ? L('pr.noSql') : L('pr.err'))}</span>` : f.score == null ? `<span class="muted">${esc(L('pr.noScore'))}</span>` : `<span class="score ${scoreCls(f.score)}">${f.score}</span>`;
    h += `<tr><td>${dirOf(f.name) && !S.prFolder ? `<span class="dir">${esc(dirOf(f.name))}/</span>` : ''}<button type="button" class="link fname" data-propen="${i}" ${f.error ? 'disabled' : ''}>${esc(baseOf(f.name))}</button>${originChip(f)}</td><td class="num">${sc}</td><td class="num${f.high ? ' high' : ''}">${f.high || 0}</td><td class="num${f.mid ? ' mid' : ''}">${f.mid || 0}</td><td class="num">${f.info || 0}</td><td class="num">${f.issues || 0}</td><td class="fs13">${(f.writes || []).slice(0, 4).map(w => `<button type="button" class="link" data-prtable="${esc(w.name)}">${esc(w.name)}</button>`).join(', ')}${(f.writes || []).length > 4 ? ` +${f.writes.length - 4}` : ''}</td></tr>`;
  }
  h += '</tbody></table></div>';
  if (rowsAll.length > rows.length) h += `<p><button type="button" class="btn" data-prmore="1">${esc(L('pr.more', { n: Math.min(100, rowsAll.length - rows.length) }))}</button> <span class="muted fs13">${rows.length} / ${rowsAll.length}</span></p>`;
  return h;
}
const mxSwitch = () => `<div class="seg" role="group" aria-label="${esc(L('mx.view'))}">${[[0, 'mx.list'], [1, 'mx.matrix']].map(([k, l]) => `<button type="button" class="segb" data-prmx="${k}" aria-pressed="${!!k === S.prMx}">${esc(L(l))}</button>`).join('')}</div>`;
// Matris: satır besleyen, sütun beslenen tablo. Kutuya basınca bağı kuran dosyalar altta açılır
function prMatrixPanel() {
  const P = S.project, M = matris(P, { ara: S.prTblFilter, klasor: S.prMxDir }), dirs = [...new Set(P.files.filter(f => (f.links || []).length).map(f => dirOf(f.name)))].sort();
  let h = mxSwitch() + `<p class="muted fs13">${esc(L('mx.lead'))}</p><div class="filters"><label class="filter"><span class="vh">${esc(L('pr.tbl.search'))}</span><input type="search" id="prTblFilter" placeholder="${esc(L('mx.search'))}" value="${esc(S.prTblFilter)}"></label>`;
  if (dirs.length > 1) h += `<label class="filter"><span class="vh">${esc(L('pr.folder'))}</span><select id="prMxDir"><option value="">${esc(L('mx.allDirs'))}</option>${dirs.map(d => `<option value="${esc(d)}"${S.prMxDir === d ? ' selected' : ''}>${esc(d || '/')}</option>`).join('')}</select></label>`;
  h += '</div>';
  if (!M.links) return h + `<p class="muted">${esc(L(S.prTblFilter || S.prMxDir ? 'mx.noMatch' : 'mx.none'))}</p>`;
  h += `<p class="muted fs13" role="status">${esc(L('mx.count', { n: M.links, s: M.rowTotal, t: M.colTotal }))}${M.hidden ? ' ' + esc(L('mx.hidden', { n: M.hidden })) : ''}</p>`;
  const c = S.prMxCell && M.cells.get(S.prMxCell);
  h += `<div class="tblwrap mxwrap" tabindex="0" role="region" aria-label="${esc(L('mx.matrix'))}"><table class="mx"><thead><tr><th scope="col" class="mxc">${esc(L('mx.corner'))}</th>${M.cols.map(t => `<th scope="col"><button type="button" class="link" data-prtable="${esc(t)}" title="${esc(t)}"><span>${esc(t)}</span></button></th>`).join('')}</tr></thead><tbody>`;
  for (const r of M.rows) h += `<tr><th scope="row"><button type="button" class="link" data-prtable="${esc(r)}">${esc(r)}</button></th>${M.cols.map(t => { const k = r + '\n' + t, b = M.cells.get(k); return b ? `<td><button type="button" class="mxb${S.prMxCell === k ? ' on' : ''}" data-prmxc="${esc(r)}" data-prmxt="${esc(t)}" aria-label="${esc(L('mx.cell', { a: r, b: t, n: b.files.length }))}">${b.files.length}</button></td>` : '<td></td>'; }).join('')}</tr>`;
  h += '</tbody></table></div>';
  if (c) h += `<div class="imp mt12" id="mxDetay"><h3>${esc(c.from)} → ${esc(c.to)}</h3><ul>${c.files.slice(0, 100).map(x => `<li><button type="button" class="link" data-propen="${x.file}"${x.line && lineable(P.files[x.file]) ? ` data-prline="${x.line}"` : ''}>${esc(P.files[x.file].name)}</button>${originChip(P.files[x.file])}${x.line && lineable(P.files[x.file]) ? ` <span class="muted fs13">${esc(L('risk.line', { n: x.line }))}</span>` : ''}</li>`).join('')}</ul></div>`;
  return h;
}
function prTablesPanel() {
  if (S.prMx) return prMatrixPanel();
  const P = S.project; const q = S.prTblFilter.toLowerCase();
  let h = mxSwitch() + `<div class="prgrid"><div><label class="filter"><span class="vh">${esc(L('pr.tbl.search'))}</span><input type="search" id="prTblFilter" placeholder="${esc(L('pr.tbl.search'))}" value="${esc(S.prTblFilter)}"></label>`;
  h += `<ul class="tlist">` + P.tables.filter(t => !q || t.name.includes(q)).slice(0, 400).map(t => `<li><button type="button" class="link${S.prTable === t.name ? ' on' : ''}" data-prtable="${esc(t.name)}"${t.description ? ` title="${esc(t.description)}"` : ''}>${esc(t.name)}</button> <span class="muted fs13">${esc(L('pr.tbl.writers'))} ${new Set(t.writers.map(x => x.file)).size} · ${esc(L('pr.tbl.readers'))} ${new Set(t.readers.map(x => x.file)).size}</span></li>`).join('') + '</ul></div><div class="imp">';
  if (!S.prTable) h += `<p class="muted">${esc(L('pr.tbl.pick'))}</p><p class="muted fs13">${esc(L('pr.feeds', { n: P.feeds.length }))}</p>`;
  else {
    const im = impactOf(P, S.prTable);
    if (im) {
      const fileBtn = (i, line) => `<button type="button" class="link" data-propen="${i}"${line && lineable(P.files[i]) ? ` data-prline="${line}"` : ''}>${esc(P.files[i].name)}</button>${originChip(P.files[i])}${line && lineable(P.files[i]) ? ` <span class="muted fs13">${esc(L('risk.line', { n: line }))}</span>` : ''}`;
      const uniq = list => { const m = new Map(); for (const x of list) if (!m.has(x.file)) m.set(x.file, x); return [...m.values()]; };
      const writers = uniq(im.writers), readers = uniq(im.readers);
      const indirect = im.chain.filter(c => c.depth > 1);
      h += `<h3>${esc(L(im.column ? 'pr.imp.colTitle' : 'pr.imp.title', { t: im.table }))}</h3>`;
      if (im.column) h += backBtn(`data-zccol="${esc(im.table)}"`);
      const desc = im.column ? im.description : (P.tables.find(t => t.name === im.table) || {}).description;
      if (desc) h += `<p class="desc"><span class="muted fs13">${esc(L('lin.desc'))}:</span> ${esc(desc)}</p>`;
      if (!im.column) {
        const cols = new Set(); for (const f of P.files) for (const c of (f.colReads && f.colReads[im.table]) || []) cols.add(c);
        if (cols.size) h += `<p class="muted fs13 m0">${esc(L('pr.imp.cols'))}</p><p class="colchips">${[...cols].sort().slice(0, 80).map(c => `<button type="button" class="chip" data-prtable="${esc(im.table + '.' + c)}">${esc(c)}</button>`).join(' ')}</p>`;
      } else if (im.derived && im.derived.length) h += `<h4>${esc(L('pr.imp.derived', { n: im.derived.length }))}</h4><ul>${im.derived.slice(0, 100).map(dv => `<li><button type="button" class="link" data-prtable="${esc(dv.col)}">${esc(dv.col)}</button> <span class="muted fs13">← ${esc(dv.from)} · ${esc(baseOf(P.files[dv.file].name))}:${dv.line}</span></li>`).join('')}</ul>`;
      // 0.6.0: akış haritası (tablo düzeyinde): kaynak → yazan → tablo → okuyan → sonraki tablolar / Power BI sayfaları
      if (!im.column && (writers.length || readers.length)) h += `<h4>${esc(L('flow.title'))}</h4>` + flowSvg(P, im.table, { pages: [...new Set((im.powerbi || []).flatMap(x => x.pages))], aria: L('flow.aria', { t: im.table }), labels: { more: n => L('flow.more', { n }), up: L('flow.up'), writers: L('flow.writers'), readers: L('flow.readers'), down: L('flow.down') } });
      h += `<h4>${esc(L('pr.imp.writers', { n: writers.length }))}</h4><ul>${writers.map(w => `<li>${fileBtn(w.file, w.lines && w.lines[0])}${w.how && w.how.length ? ` <span class="chip">${esc(w.how.join(', '))}</span>` : ''}</li>`).join('') || '<li class="muted">—</li>'}</ul>`;
      h += `<h4>${esc(L('pr.imp.direct', { n: readers.length }))}</h4><ul>${readers.map(r => `<li>${fileBtn(r.file, r.lines && r.lines[0])}</li>`).join('') || `<li class="muted">${esc(L('pr.imp.none'))}</li>`}</ul>`;
      if (indirect.length) h += `<h4>${esc(L('pr.imp.indirect', { n: indirect.length }))}</h4><ul>${indirect.slice(0, 200).map(c => `<li>${fileBtn(c.file)} <span class="muted fs13">${esc(L('pr.imp.depth', { n: c.depth }))} · ${esc(L('pr.imp.via', { t: c.via }))}</span></li>`).join('')}</ul>`;
      h += pbiImpactHtml(im.powerbi);
    }
  }
  return h + '</div></div>';
}
// 0.6.0: Power BI anlam katmanı — ölçüler, görseller, kullanılmayanlar, model bulguları ve öğe etkisi
function pbiImpactHtml(list) {
  if (!list || !list.length) return '';
  return list.map(x => `<div class="pbiimp"><h4>${esc(L('pbi.imp.title', { g: baseOf(x.group) }))}</h4>`
    + (x.measures.length ? `<p class="fs13 m0"><b>${esc(L('pbi.measures', { n: x.measures.length }))}:</b> ${x.measures.slice(0, 40).map(m => `<button type="button" class="chip" data-pbi="${esc(m)}">${esc(m)}</button>`).join(' ')}</p>` : '')
    + (x.visuals.length ? `<p class="fs13"><b>${esc(L('pbi.visuals', { n: x.visuals.length }))}:</b> ${x.pages.map(p => `<span class="chip">${esc(p)}: ${x.visuals.filter(v => v.page === p).map(v => esc(vtName(v))).slice(0, 8).join(', ')}</span>`).join(' ')}</p>` : `<p class="muted fs13">${esc(L('pbi.noVisual'))}</p>`) + '</div>').join('');
}
// Başlıksız görselde tür adı okunur biçimde (barChart → çubuk grafik)
const vtName = v => { if (v.title && v.title !== v.type) return v.title; const k = 'vt.' + v.type; const r = L(k); return r && r !== k ? r : v.type; };
function prPowerBIPanel() {
  const P = S.project; const gs = P.powerbi || [];
  let h = `<p class="muted m0">${esc(L('pbi.lead'))}</p>`;
  const q = (S.pbiFilter || '').toLowerCase();
  for (const g of gs) {
    h += `<h3 class="fs135 mt12">${esc(g.name)}</h3><p class="fs13 m0">${esc(L('pbi.sum', { t: g.tables.length, m: g.measures.length, v: g.visuals.length, r: g.relationships.length }))}${g.noUsage ? ' · ' + esc(L('pbi.usageUnknownShort')) : g.hasReport ? ' · ' + esc(L('pbi.unused', { m: g.unusedMeasures.length, c: g.unusedColumns.length })) : ` · <span class="muted">${esc(L(g.hasModel ? 'pbi.noReport' : 'pbi.noModel'))}</span>`}</p>`;
    if (g.findings.length) {
      h += `<div class="risks">` + g.findings.slice(0, 100).map(x => { const ft = findingText(x, S.lang); return `<article class="risk ${x.sev}"><header><span class="sev ${x.sev}">${esc(L('sev.' + x.sev))}</span>${sevNote(x)}<h3>${esc(ft.title)}</h3></header><p>${esc(ft.why)}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p>${x.where.file ? `<p class="meta muted fs13">${esc(baseOf(x.where.file))}${x.where.line ? ' · ' + esc(L('risk.line', { n: x.where.line })) : ''}</p>` : ''}</article>`; }).join('') + '</div>';
    }
    h += `<div class="prgrid"><div><label class="filter"><span class="vh">${esc(L('pbi.search'))}</span><input type="search" id="pbiFilter" placeholder="${esc(L('pbi.search'))}" value="${esc(S.pbiFilter || '')}"></label><ul class="tlist">`
      + g.measures.filter(m => !q || (m.table + ' ' + m.name).toLowerCase().includes(q)).slice(0, 300).map(m => { const ref = `${m.table}[${m.name}]`; const un = g.unusedMeasures.some(u => u.table === m.table && u.name === m.name); return `<li><button type="button" class="link${S.pbiItem === ref ? ' on' : ''}" data-pbi="${esc(ref)}">${esc(ref)}</button>${un ? ` <span class="chip">${esc(L('pbi.unusedChip'))}</span>` : ''}</li>`; }).join('')
      + g.columns.filter(c => c.sql.length && (!q || (c.table + ' ' + c.name).toLowerCase().includes(q))).slice(0, 200).map(c => { const ref = `${c.table}[${c.name}]`; return `<li><button type="button" class="link${S.pbiItem === ref ? ' on' : ''}" data-pbi="${esc(ref)}">${esc(ref)}</button> <span class="muted fs13">← ${esc(c.sql.join(', '))}</span></li>`; }).join('')
      + `</ul></div><div class="imp">`;
    const it = S.pbiItem ? powerbiItemImpact(P, S.pbiItem) : null;
    if (it && it.group === g.name) {
      h += `<h3>${esc(it.ref)}</h3>${backBtn(`data-zcref="${esc(it.ref)}" data-zcg="${esc(g.name)}"`)}` + (it.expr ? `<code class="expr">${esc(it.expr)}</code>` : '');
      if (it.refs && it.refs.length) h += `<p class="fs13"><b>${esc(L('pbi.uses'))}:</b> ${it.refs.map(r => `<button type="button" class="chip" data-pbi="${esc(r.table + '[' + r.name + ']')}">${esc(r.table + '[' + r.name + ']')}</button>`).join(' ')}</p>`;
      if (it.sql && it.sql.length) h += `<p class="fs13"><b>${esc(L('pbi.sql'))}:</b> ${it.sql.map(s => `<button type="button" class="chip" data-prtable="${esc(s)}">${esc(s)}</button>`).join(' ')}</p>`;
      h += pbiImpactHtml([{ group: g.name, columns: it.columns, measures: it.measures.filter(m => m !== it.ref), visuals: it.visuals, pages: it.pages }]);
    } else h += `<p class="muted">${esc(L('pbi.pick'))}</p>`;
    h += '</div></div>';
    if (g.usageUnknown) h += `<p class="notebar warn mt12" role="alert">${esc(L('pbi.usageUnknown'))}</p>`;
    if ((g.unreadParts || []).length) h += `<p class="notebar warn mt12" role="alert">${esc(L('pbi.unread', { f: g.unreadParts.join(', ') }))}</p>`;
    if (g.hasReport && (g.unusedMeasures.length || g.unusedColumns.length)) {
      h += `<details class="mt12"><summary>${esc(L('pbi.unusedList', { m: g.unusedMeasures.length, c: g.unusedColumns.length }))}</summary><p class="muted fs13">${esc(L('pbi.unusedHelp'))}</p>`
        + `<p class="fs13"><a href="https://measure-sieve.ysfdurak.com/" target="_blank" rel="noopener">${esc(L('pbi.sieve'))} ↗</a><br><span class="muted">${esc(L('pbi.sieveHelp'))}</span></p><ul>`
        + g.unusedMeasures.map(u => `<li>${esc(u.table)}[${esc(u.name)}] <span class="chip">${esc(L('pbi.measure'))}</span>${u.status === 'chain' ? ` <span class="chip">${esc(L('pbi.chain'))}</span>` : ''}</li>`).join('')
        + g.unusedColumns.slice(0, 500).map(u => `<li>${esc(u.table)}[${esc(u.name)}]${u.hidden ? ` <span class="chip">${esc(L('pbi.hidden'))}</span>` : ''}${u.calculated ? ` <span class="chip">${esc(L('pbi.calc'))}</span>` : ''}</li>`).join('') + '</ul></details>';
    }
  }
  return h;
}
// 0.13.0: tek zincir. Sağlık kurallarının metni yalnız gerektiğinde yüklenir
let HT = null;
function prChainPanel() {
  if (!HT && (S.project.powerbi || []).some(g => (g.health || []).length)) import('./ortak/health-metin.js').then(m => { HT = m.HEALTH_TEXT; if (S.prTab === 'chain') renderPrPanel(); }, () => {});
  return chainPanel({ P: S.project, L, esc, lang: S.lang, vtName, sel: S.zc, filter: S.zcFilter, onlyWarn: S.zcWarn, HT });
}
const backBtn = d => `<p class="m0"><button type="button" class="btn" ${d}>${esc(L('zc.back'))}</button></p>`;
function prMetricsPanel() {
  const P = S.project; const ms = P.metrics || [];
  let h = `<p class="muted m0">${esc(L('pr.m.lead'))}</p>`;
  if (!ms.length) return h + `<p>${esc(L('pr.m.none'))}</p>`;
  h += '<div class="risks">';
  for (const m of ms.slice(0, 200)) {
    h += `<article class="risk ${m.type === 'formula' ? 'mid' : 'info'}"><header><span class="sev ${m.type === 'formula' ? 'mid' : 'info'}">${esc(L(m.type === 'formula' ? 'pr.m.formula' : 'pr.m.source'))}</span><h3>${esc(m.name)}</h3><span class="muted fs13">${esc(L('pr.m.files', { n: m.files }))}</span></header><ul class="mvar">`;
    for (const v of m.variants) h += `<li><code>${esc(v.expr)}</code> <span class="muted fs13">${esc(L('pr.m.uses', { n: v.uses.length }))}: ${v.uses.slice(0, 6).map(u => `<button type="button" class="link" data-propen="${u.file}" data-prline="${u.line}">${esc(baseOf(P.files[u.file].name))}:${u.line}</button>`).join(', ')}${v.uses.length > 6 ? ' …' : ''}</span></li>`;
    h += '</ul></article>';
  }
  return h + '</div>';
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
      h += `<article class="risk ${x.sev}"><header><span class="sev ${x.sev}">${esc(L('sev.' + x.sev))}</span>${sevNote(x)}<h3>${esc(ft.title)}</h3></header><p class="meta muted fs13"><button type="button" class="link" data-propen="${x.file}" data-prline="${x.line}">${esc(P.files[x.file].name)} · ${esc(L('risk.line', { n: x.line }))}</button>${esc(yerEki(x, S.lang))}</p><p class="fix"><b>${esc(L('risk.fix'))}:</b> ${esc(ft.fix)}</p></article>`;
    }
    h += '</div>';
  }
  return h;
}
function prReportPanel() {
  const md = projectMarkdown(S.project, S.lang, r => ruleLabel(r, S.lang));
  return `<p class="muted m0">${esc(L('pr.report.lead'))}</p><div class="btns mt12"><button class="btn primary" type="button" data-prdl="xlsx">${esc(L('doc.xlsx'))}</button><button class="btn" type="button" data-prdl="md">${esc(L('doc.md'))}</button><button class="btn" type="button" data-prdl="copy">${esc(L('doc.copy'))}</button><span class="status muted" id="prMsg" role="status"></span></div><h3 class="fs135 mt12">${esc(L('doc.preview'))}</h3><pre class="mdprev">${esc(md)}</pre>`;
}
async function readFiles(list) {
  hideErr();
  const files = [...list].filter(f => PROJECT_EXT.test(f.name));
  if (!files.length) { showErr(L('err.noSqlFiles')); return; }
  if (files.length === 1 && /\.sql$/i.test(files[0].name)) { readFile(files[0]); return; }
  if (files.length > 2000) { showErr(L('err.tooManyFiles')); return; }
  const benim = ++okuma;
  const out = [];
  for (const f of files) {
    // .pbix/.pbit içinden model, .yml/.md'den dbt açıklaması (readers.js); işe yaramayan dosya null döner
    const r = await readProjectFile(f.webkitRelativePath || f.name, await f.arrayBuffer());
    if (benim !== okuma) return;
    if (r) out.push(r);
  }
  if (!out.length) { showErr(L('err.noSqlFiles')); return; }
  out.sort((a, b) => a.name.localeCompare(b.name));
  await openProject(out);
}
// zc: açılışta seçili gelecek zincir (örnek proje)
async function openProject(out, zc = null) {
  ++okuma;
  hideErr();
  S.prFiles = out; S.prTab = 'files'; S.prTabChosen = false; S.pbiItem = null; S.pbiFilter = ''; S.zc = zc; S.zcFilter = ''; S.zcWarn = false; S.prFilter = ''; S.prFolder = ''; S.prShow = 50; S.prTable = null; S.prMxDir = ''; S.prMxCell = null; S.fromProject = null; S.extraSchema = '';
  $('sql').value = ''; S.sample = false; $('sampleBadge').hidden = true; S.data = null;
  const id = ++S.req;
  $('status').textContent = L('pr.busy', { i: 0, n: out.length }); $('runBtn').disabled = true;
  const msg = { id, type: 'project', files: out, dialect: $('dialect').value, schema: $('schema').value, config: uiConfig() };
  if (worker) worker.postMessage(msg);
  else {
    const pm = await import('./project.js'); await (await import('./job.js')).prepareJob(msg);
    try { onResult({ data: { id, ok: true, project: true, data: pm.runProject(out, { dialect: msg.dialect, schema: msg.schema, config: msg.config }) } }); }
    catch (e) { onResult({ data: { id, ok: false, code: e.code || 'internal' } }); }
  }
}
function openProjectFile(i, line) {
  // Proje sonucundaki sıra girdi sırasından farklı olabilir (gömülü parçalar, dbt ref sırası): ada göre bul
  const pf = S.project && S.project.files[i]; if (!pf) return;
  const f = pf.partSql != null ? { sql: pf.partSql } : (S.prFiles || []).find(x => x.name === pf.name); if (!f) return;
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
  return `<p class="muted m0">${esc(L('doc.lead'))}</p><div class="btns mt12"><button class="btn primary" type="button" data-dl="md">${esc(L('doc.md'))}</button><button class="btn" type="button" data-dl="xlsx">${esc(L('doc.xlsx'))}</button><button class="btn" type="button" data-dl="svg">${esc(L('doc.svg'))}</button><button class="btn" type="button" data-dl="copy">${esc(L('doc.copy'))}</button><span class="status muted" id="docMsg" role="status"></span></div>
    <h3 class="fs135 mt12">${esc(L('doc.preview'))}</h3><pre class="mdprev">${esc(md)}</pre>`;
}
function download(name, mime, text) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// Tek sorgu → Excel: bulgular (öneri ve kontrol sorgusuyla), çıktı sütunlarının kökeni, okunan tablolar
function queryXlsx() {
  const d = S.data, tr = S.lang === 'tr';
  const sev = { high: tr ? 'yüksek' : 'high', mid: tr ? 'orta' : 'medium', info: tr ? 'bilgi' : 'info' };
  const b = [[tr ? 'İfade' : 'Statement', tr ? 'Satır' : 'Line', tr ? 'Önem' : 'Severity', tr ? 'Başlık' : 'Title', tr ? 'Neden' : 'Why', tr ? 'Öneri' : 'Suggestion', tr ? 'Önerilen yazım' : 'Suggested rewrite', tr ? 'Kontrol sorgusu' : 'Check query']];
  for (const f of d.findings) { const ft = findingText(f, S.lang); b.push([f.stmt + 1, f.line, sev[f.sev], ft.title, ft.why, ft.fix, f.params.fix ? fixText(f.params.fix, S.lang) : '', f.params.check ? checkSql(f.params.check, S.lang) : '']); }
  const k = [[tr ? 'İfade' : 'Statement', tr ? 'Çıktı sütunu' : 'Output column', tr ? 'Tür' : 'Kind', tr ? 'İfade metni' : 'Expression', tr ? 'Kaynak sütunlar' : 'Source columns']];
  const t = [[tr ? 'İfade' : 'Statement', tr ? 'Tablo' : 'Table', tr ? 'Satır' : 'Line']];
  for (const st of d.stats.filter(x => x.mappable)) {
    for (const o of outputsOf(d, st.index)) k.push([st.index + 1, o.name, L('lin.kind.' + o.kind), o.expr || '', o.sources.map(x => x.rows ? `${x.table} (${L('lin.rows')})` : `${x.table}.${x.column}`).join(', ')]);
    for (const id of d.statements[st.index].nodes) { const n = d.nodes.get(id); if (n && n.kind === 'table') t.push([st.index + 1, n.name, n.line]); }
  }
  return xlsx([{ name: tr ? 'Bulgular' : 'Findings', rows: b }, { name: tr ? 'Sütun kökeni' : 'Lineage', rows: k }, { name: tr ? 'Tablolar' : 'Tables', rows: t }]);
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
  const pe = ev.target.closest('[data-zc],[data-zcref],[data-zccol],[data-pbi],[data-prtab],[data-propen],[data-prtable],[data-prmx],[data-prmxc],[data-prdl],[data-copyfix],[data-applyfix],[data-applyek],[data-ekkapat],[data-undo],[data-applyone],[data-ignore],[data-prmore]');
  if (pe) {
    if (pe.dataset.zc != null || pe.dataset.zcref || pe.dataset.zccol) {
      S.zc = pe.dataset.zc != null ? { group: pe.dataset.zcg, visual: +pe.dataset.zc } : pe.dataset.zcref ? { group: pe.dataset.zcg, ref: pe.dataset.zcref } : { col: pe.dataset.zccol };
      const top = document.querySelector('.zclist'), y = top ? top.scrollTop : 0; S.prTab = 'chain'; renderProject(); const l = document.querySelector('.zclist'); if (l) l.scrollTop = y;
      if (innerWidth <= 640 || !l) $('zcOut').scrollIntoView({ block: 'start' }); const on = document.querySelector('.zclist .on'); if (on && pe.dataset.zc != null) on.focus({ preventScroll: true }); return;
    }
    if (pe.dataset.pbi) { S.pbiItem = pe.dataset.pbi; S.prTab = 'powerbi'; renderProject(); return; }
    if (pe.dataset.prtab) { S.prTab = pe.dataset.prtab; S.prTabChosen = true; renderProject(); $('prtab-' + S.prTab).focus(); return; }
    if (pe.dataset.propen) { openProjectFile(+pe.dataset.propen, pe.dataset.prline ? +pe.dataset.prline : null); return; }
    if (pe.dataset.prmore) { S.prShow += 100; renderPrPanel(); return; }
    if (pe.dataset.prmx) { S.prMx = pe.dataset.prmx === '1'; renderPrPanel(); const b = document.querySelector('[data-prmx][aria-pressed=true]'); if (b) b.focus(); return; }
    if (pe.dataset.prmxc) { const k = pe.dataset.prmxc + '\n' + pe.dataset.prmxt, w = document.querySelector('.mxwrap'), x = w.scrollLeft, y = w.scrollTop; S.prMxCell = S.prMxCell === k ? null : k; renderPrPanel(); const v = document.querySelector('.mxwrap'); v.scrollLeft = x; v.scrollTop = y; const b = document.querySelector('.mxb.on') || [...document.querySelectorAll('.mxb')].find(z => z.dataset.prmxc === pe.dataset.prmxc && z.dataset.prmxt === pe.dataset.prmxt); if (b) b.focus({ preventScroll: true }); return; }
    if (pe.dataset.prtable) { S.prMx = false; S.prTable = pe.dataset.prtable; S.prTab = 'tables'; renderProject(); return; }
    if (pe.dataset.prdl) {
      const md = projectMarkdown(S.project, S.lang, r => ruleLabel(r, S.lang));
      if (pe.dataset.prdl === 'xlsx') { download((S.lang === 'tr' ? 'proje-taramasi' : 'project-scan') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', projectXlsx(S.project, S.lang, r => ruleLabel(r, S.lang), f => findingText(f, S.lang).title)); return; }
      if (pe.dataset.prdl === 'md') download((S.lang === 'tr' ? 'proje-taramasi' : 'project-scan') + '.md', 'text/markdown;charset=utf-8', md);
      else navigator.clipboard && navigator.clipboard.writeText(md).then(() => { const m = $('prMsg'); if (m) m.textContent = L('doc.copied'); }, () => {});
      return;
    }
    if (pe.dataset.copyfix != null) { navigator.clipboard && navigator.clipboard.writeText(pe.dataset.copyfix).then(() => { pe.textContent = L('fix.copied'); }, () => {}); return; }
    if (pe.dataset.applyfix && S.data) {
      const list = S.data.findings.filter(f => !f.ek && (S.riskAll || f.stmt === S.stmt));
      const r = applyFixes(S.sqlText, list, fixOpts());
      if (!r.applied) return;
      S.undo = S.sqlText; $('sql').value = r.sql;
      S.fixMsg = L('fix.applied', { n: r.applied, s: r.skipped ? L('fix.skipped', { n: r.skipped }) : '' }); S.keepTab = 'risks';
      analyzeNow(); return;
    }
    if (pe.dataset.applyek && S.data) {
      const r = applyFixes(S.sqlText, S.data.findings.filter(f => f.ek), fixOpts()); if (!r.applied) { pe.disabled = true; pe.textContent = L('fix.cant'); return; }
      S.undo = S.sqlText; $('sql').value = r.sql; S.fixMsg = L('fix.applied', { n: r.applied, s: r.skipped ? L('fix.skipped', { n: r.skipped }) : '' }); S.keepTab = 'risks'; analyzeNow(); return;
    }
    if (pe.dataset.ekkapat) { const k = uiRules(); k[pe.dataset.ekkapat] = 'kapali'; store.set('sh.rules', JSON.stringify(k)); renderRuleBox(); S.keepTab = 'risks'; analyzeNow(); return; }
    if (pe.dataset.applyone != null && S.data) {
      const f = S.data.findings[+pe.dataset.applyone]; if (!f) return;
      const r = safeFix(f) ? applyFixes(S.sqlText, [f], fixOpts()) : { sql: applyRisky(S.sqlText, f, fixOpts()) };
      if (r.applied === 0 || r.sql == null) { pe.disabled = true; pe.textContent = L('fix.cant'); return; }
      S.undo = S.sqlText; $('sql').value = r.sql; S.fixMsg = L('fix.applied', { n: 1, s: '' }); S.keepTab = 'risks'; analyzeNow(); return;
    }
    if (pe.dataset.ignore != null && S.data) {
      const f = S.data.findings[+pe.dataset.ignore]; if (!f) return;
      const lines = S.sqlText.split('\n'); const i = Math.max(0, f.line - 1);
      if (i >= lines.length) return;
      lines[i] = lines[i].replace(/\s+$/, '') + `  -- ${S.lang === 'tr' ? 'sorgu-haritasi: yoksay' : 'query-map: ignore'} ${f.rule}`;
      S.undo = S.sqlText; $('sql').value = lines.join('\n'); S.fixMsg = L('risk.ignored', { r: f.rule }); S.keepTab = 'risks'; analyzeNow(); return;
    }
    if (pe.dataset.undo && S.undo != null) { $('sql').value = S.undo; S.undo = null; S.fixMsg = ''; S.keepTab = 'risks'; analyzeNow(); return; }
  }
  const el = ev.target.closest('[data-tab],[data-node],[data-goline],[data-col],[data-lmode],[data-view],[data-rscope],[data-dl],[data-shownode]');
  if (!el || !S.data) return;
  if (el.dataset.gostmt != null && +el.dataset.gostmt !== S.stmt) { S.stmt = +el.dataset.gostmt; S.node = null; }
  if (el.dataset.tab) { S.tab = el.dataset.tab; S.sekmeSecildi = true; renderTabs(); renderPanel(); if (el.closest('#riskSum') || el.closest('.detail')) $('tab-risks').focus(); return; }
  if (el.dataset.shownode) { S.node = el.dataset.shownode; S.tab = 'map'; render(); return; }
  if (el.dataset.node !== undefined && !el.dataset.goline) { S.node = el.dataset.node || null; renderPanel(); const f = S.node && document.querySelector(`.detail h3`); if (f && narrow()) f.scrollIntoView({ block: 'nearest' }); return; }
  if (el.dataset.goline) { goLine(+el.dataset.goline, el.dataset.goend); return; }
  if (el.dataset.col) { if (el.dataset.cmode === 'down') { S.linMode = 'down'; S.srcKey = el.dataset.col; } else { S.linMode = 'up'; S.linKey = el.dataset.col; } S.tab = 'lineage'; renderTabs(); renderPanel(); return; }
  if (el.dataset.lmode) { S.linMode = el.dataset.lmode; renderPanel(); return; }
  if (el.dataset.view) { S.view = el.dataset.view; renderPanel(); return; }
  if (el.dataset.rscope) { S.riskAll = el.dataset.rscope === 'all'; renderPanel(); return; }
  if (el.dataset.dl) {
    const msg = $('docMsg');
    if (el.dataset.dl === 'xlsx') download(fileBase() + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', queryXlsx());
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
    const nx = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; S.tab = nx.dataset.tab; S.sekmeSecildi = true; renderTabs(); renderPanel(); $('tab-' + S.tab).focus();
  }
  if (ev.key === 'Escape' && S.node) { S.node = null; renderPanel(); }
});
document.addEventListener('toggle', ev => { if (ev.target.classList && ev.target.classList.contains('bilgiler')) S.bilgiAcik = ev.target.open; }, true);
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'zcWarn') { S.zcWarn = ev.target.checked; renderPrPanel(); $('zcWarn').focus(); return; }
  if (ev.target.id === 'prMxDir') { S.prMxDir = ev.target.value; S.prMxCell = null; renderPrPanel(); $('prMxDir').focus(); return; }
  if (ev.target.id === 'prFolder') { S.prFolder = ev.target.value; S.prShow = 50; renderPrPanel(); $('prFolder').focus(); return; }
  if (ev.target.id === 'srcSel') { S.srcKey = ev.target.value; renderPanel(); $('srcSel').focus(); }
  if (ev.target.id === 'stmt') { S.stmt = +ev.target.value; S.node = null; S.hi = null; const o = outputsOf(S.data, S.stmt); S.linKey = o[0] ? o[0].key : null; S.srcKey = null; render(); }
});
$('runBtn').addEventListener('click', () => { S.userRun = true; analyzeNow(); });
$('sql').addEventListener('keydown', ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); S.userRun = true; analyzeNow(); } });
// Yapıştırılan sorgu düğmeye basmadan okunur
$('sql').addEventListener('paste', () => setTimeout(() => { if (!$('sql').value.trim()) return; S.userRun = true; analyzeNow(); }, 0));
$('sql').addEventListener('input', () => { markStale(); if (S.sample) { S.sample = false; $('sampleBadge').hidden = true; } });
$('oldSql').addEventListener('input', markStale);
// Yazılan sorgu hiçbir yere kaydedilmez (gizlilik notu); sayfa yenilenirken ya da kapanırken tarayıcı sorar
window.addEventListener('beforeunload', ev => { if (!S.sample && $('sql').value.trim() && !(ILK && $('sql').value === ILK.sql)) ev.preventDefault(); });
$('sampleBtn').addEventListener('click', () => { keepText(); loadSample(); });
$('restoreBtn').addEventListener('click', () => {
  const o = S.lost; if (!o) return; S.lost = null; $('lostBar').hidden = true;
  $('sql').value = o.sql; $('schema').value = o.schema; $('dialect').value = o.dialect; S.sample = false; $('sampleBadge').hidden = true; S.undo = null; S.fixMsg = ''; S.fromProject = null; S.extraSchema = '';
  analyzeNow(); $('sql').focus();
});
$('clearBtn').addEventListener('click', () => { ++okuma; ++S.req; $('runBtn').disabled = false; keepText(); $('sql').value = ''; S.sample = false; $('sampleBadge').hidden = true; S.data = null; S.project = null; S.prFiles = null; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = ''; $('result').hidden = true; $('project').hidden = true; $('status').textContent = ''; $('sql').focus(); });
$('dialect').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('schema').addEventListener('change', () => { if (S.data) analyzeNow(); });
$('fileBtn').addEventListener('click', () => $('fileInput').click());
// Tek dosya .sql/.txt değilse (.pbix, .pbit, .tmdl, .dtsx…) klasör taramasıyla okunur; önce "yalnız .sql" hatası veriyordu
$('fileInput').addEventListener('change', ev => { const fs = ev.target.files; if (fs.length > 1 || (fs[0] && !/\.(sql|txt)$/i.test(fs[0].name))) readFiles(fs); else if (fs[0]) readFile(fs[0]); ev.target.value = ''; });
$('folderBtn').addEventListener('click', () => $('folderInput').click());
$('chainSampleBtn').addEventListener('click', async () => { const { sampleProject } = await import('./ornek-proje.js'); keepText(); openProject(sampleProject(S.lang), { group: `${S.lang === 'en' ? 'sample/Sales' : 'ornek/Satış'}`, visual: 0 }); });
$('folderInput').addEventListener('change', ev => { if (ev.target.files.length) readFiles(ev.target.files); ev.target.value = ''; });
$('projNewBtn').addEventListener('click', () => $('folderInput').click());
$('projSingleBtn').addEventListener('click', () => { setProjMode(false); $('project').hidden = true; S.fromProject = null; S.extraSchema = ''; $('sql').focus(); });
$('backBtn').addEventListener('click', () => { S.fromProject = null; S.extraSchema = ''; renderProject(); $('prtab-' + S.prTab).focus(); });
document.addEventListener('input', ev => {
  if (ev.target.id === 'prFilter') { S.prShow = 50; S.prFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('prFilter'); el.focus(); el.setSelectionRange(pos, pos); }
  if (ev.target.id === 'zcFilter') { S.zcFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('zcFilter'); el.focus(); el.setSelectionRange(pos, pos); return; }
  if (ev.target.id === 'pbiFilter') { S.pbiFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('pbiFilter'); el.focus(); el.setSelectionRange(pos, pos); return; }
  if (ev.target.id === 'prTblFilter') { S.prTblFilter = ev.target.value; const pos = ev.target.selectionStart; renderPrPanel(); const el = $('prTblFilter'); el.focus(); el.setSelectionRange(pos, pos); }
});
const drop = $('drop');
drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); const fs = ev.dataTransfer.files; if (fs.length > 1 || (fs[0] && !/\.(sql|txt)$/i.test(fs[0].name))) readFiles(fs); else if (fs[0]) readFile(fs[0]); });
async function readFile(f) {
  hideErr();
  if (!/\.(sql|txt)$/i.test(f.name)) { showErr(L('err.fileType')); return; }
  if (f.size > MAX_CHARS * 2) { showErr(L('err.tooLarge')); return; }
  const benim = ++okuma;
  try {
    const text = cozMetin(await f.arrayBuffer());
    if (benim !== okuma) return;
    keepText();
    $('sql').value = text; S.sample = false; $('sampleBadge').hidden = true; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = ''; analyzeNow();
  } catch { if (benim === okuma) showErr(L('err.file')); }
}
$('langSwitch').addEventListener('click', () => {
  S.lang = S.lang === 'tr' ? 'en' : 'tr'; store.set('sh.lang', S.lang);
  const u = new URL(location.href); u.searchParams.set('lang', S.lang); history.replaceState(null, '', u);
  applyStatic(); renderRuleBox();
  if (S.sample) loadSample(); else if (S.project && !$('project').hidden) renderProject(); else if (S.data) render();
});
matchMedia('(max-width: 640px)').addEventListener('change', () => { if (S.data && S.tab === 'map' && !S.view) renderPanel(); });

function loadSample() {
  $('sql').value = sampleSql(S.lang); $('schema').value = ''; $('dialect').value = 'auto'; S.fromProject = null; S.extraSchema = ''; S.undo = null; S.fixMsg = '';
  S.sample = true; $('sampleBadge').hidden = false; analyzeNow();
}

if (ILK) $('gizlilik').dataset.i18n = 'in.privacyDosya';
applyStatic();
// Örnek sorgu HTML'de hazır durur (ilk ekran betikleri beklemesin); betik gelene kadar kullanıcı kutuya yazdıysa üstüne yazılmaz.
if (ILK) { $('sql').value = ILK.sql; ILK.sql = $('sql').value; /* satır sonları kutuda \n olur */ $('schema').value = ILK.sema || ''; $('dialect').value = ILK.diyalekt || 'auto'; analyzeNow(); }
else if ($('sql').value === $('sql').defaultValue) loadSample(); else analyzeNow();
export { S, DICT };

// Akış haritasındaki kutular klavyeyle de açılır (Enter / boşluk)
document.addEventListener('keydown', ev => {
  const g = ev.target.closest && ev.target.closest('.flowmap [role=button]');
  if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});

// ---------- 0.6.0: kural ayarları ve hazır şema sorgusu ----------
// Ayar tarayıcıda (localStorage) kalır; "Ayar dosyasını indir" aynı ayarı .sorgu-haritasi.json olarak verir (CI ve ekip için)
function uiRules() { try { return JSON.parse(store.get('sh.rules') || '{}') || {}; } catch { return {}; } }
function uiEk() { try { return [].concat(JSON.parse(store.get('sh.ek') || '[]')).filter(g => EK_GRUP.includes(g)); } catch { return []; } }
function uiConfig() { const r = uiRules(), e = uiEk(); return Object.keys(r).length || e.length ? { kurallar: r, ...(e.length ? { ek: e } : {}) } : null; }
// Ekip ayarı önemi değiştirdiyse bulgunun yanında söylenir (kodun verdiği önem gizlenmez)
function sevNote(f) { return f.sevFrom ? ` <span class="muted fs13" title="${esc(L('cfg.changedTitle'))}">${esc(L('cfg.changed', { s: L('sev.' + f.sevFrom) }))}</span>` : ''; }
function renderRuleBox() {
  const r = uiRules(), acikG = uiEk(); const labels = { ...(RULE_LABELS[S.lang] || RULE_LABELS.tr), ...Object.fromEntries(Object.entries(EK_ADLAR[S.lang]).filter(([k]) => acikG.includes(EK[k][0]) || r[k])) };
  $('ekList').innerHTML = EK_GRUP.map(g => `<label><input type="checkbox" data-ekgrup="${g}"${acikG.includes(g) ? ' checked' : ''}> ${esc(EK_GRUP_AD[S.lang][g])} <span class="muted">(${Object.values(EK).filter(x => x[0] === g).length})</span></label>`).join('');
  const opts = [['', L('cfg.default')], ['kapali', L('cfg.off')], ['yuksek', L('sev.high')], ['orta', L('sev.mid')], ['bilgi', L('sev.info')]];
  $('ruleList').innerHTML = Object.keys(labels).sort((a, b) => labels[a].localeCompare(labels[b], S.lang)).map(k => `<label class="rule"><span>${esc(labels[k])}</span><select data-rule="${esc(k)}">${opts.map(([v, t]) => `<option value="${v}"${(r[k] || '') === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`).join('');
  const n = Object.keys(r).length + acikG.length; $('ruleCount').textContent = n ? L('cfg.count', { n }) : '';
}
document.addEventListener('change', ev => {
  if (ev.target.dataset && ev.target.dataset.ekgrup) { const g = ev.target.dataset.ekgrup, e = uiEk().filter(x => x !== g); if (ev.target.checked) e.push(g); store.set('sh.ek', JSON.stringify(e)); renderRuleBox(); document.querySelector(`[data-ekgrup="${g}"]`).focus(); if (S.data && $('sql').value.trim()) { S.keepTab = e.length ? 'risks' : S.tab; analyzeNow(); } return; }
  const k = ev.target.dataset && ev.target.dataset.rule; if (!k) return;
  const r = uiRules(); if (ev.target.value) r[k] = ev.target.value; else delete r[k];
  store.set('sh.rules', JSON.stringify(r)); renderRuleBox(); if (S.data && $('sql').value.trim()) analyzeNow();
});
$('cfgReset').addEventListener('click', () => { store.set('sh.rules', '{}'); store.set('sh.ek', '[]'); renderRuleBox(); if (S.data && $('sql').value.trim()) analyzeNow(); });
$('cfgDownload').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ ...(uiEk().length ? { ek: uiEk() } : {}), kurallar: uiRules(), yoksay: [] }, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sorgu-haritasi.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
function renderSchemaQuery() { const d = $('dialect').value === 'auto' ? (S.data && S.data.dialect) || 'tsql' : $('dialect').value; $('schemaQueryText').textContent = schemaQuery(d); return d; }
$('schemaQueryBtn').addEventListener('click', async () => {
  const d = renderSchemaQuery();
  try { await navigator.clipboard.writeText(schemaQuery(d)); $('schemaQueryMsg').textContent = L('sq.copied', { d: L('d.' + d) }); }
  catch { $('schemaQueryMsg').textContent = L('sq.manual'); document.querySelector('details.sq').open = true; }
});
$('dialect').addEventListener('change', renderSchemaQuery);
renderRuleBox(); renderSchemaQuery();

// Çevrimdışı çalışma ve "uygulama olarak yükle": yalnız HTTPS'te kaydedilir (Sırdaş ve İngilizce Atölyesi'ndeki gibi).
// Yerel http adresinde kaydedilmez: orada koşan tarayıcı testleri istekleri route() ile yönetir ve service worker'ın
// kendi istekleri route()'a uğramaz (ysfdurak.com hata defteri, 24 Aralık 2026). Çevrimdışı testi worker'ı kendisi kaydeder.
// Kayıt başarısız olursa uygulama aynen çalışır; yalnız internetsiz açılamaz. Tek dosyalık sürümde (bildirim bağı yok) denenmez.
if ('serviceWorker' in navigator && location.protocol === 'https:' && document.querySelector('link[rel="manifest"]')) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
