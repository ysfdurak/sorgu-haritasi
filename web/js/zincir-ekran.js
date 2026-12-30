// "Zincir" sekmesi: raporda bir görsel seçilir, sayının geldiği yol kaynağa kadar durak durak gösterilir; her durakta o adımın uyarıları durur.
import { traceBack, chainSummary, stationsOf } from './zincir.js';
import { findingText } from './i18n.js';
const baseOf = n => n.slice(n.lastIndexOf('/') + 1);
const RANK = { high: 0, mid: 1, info: 2 };
/** o: { P, L, esc, lang, vtName, sel, filter, onlyWarn, HT } — sel: { group, visual } | { ref, group } | { col }; HT: sağlık kuralı metinleri (yoksa kod adı) */
export function chainPanel(o) {
  const { P, L, esc } = o, gs = (P.powerbi || []).filter(g => g.visuals.some(v => v.fields.length)); let h = `<p class="muted m0">${esc(L('zc.lead'))}</p>`;
  const q = String(o.filter || '').toLocaleLowerCase(o.lang), items = gs.flatMap(g => chainSummary(P, g.name).map(x => ({ ...x, group: g.name })));
  h += '<div class="prgrid"><div>';
  if (items.length) {
    const show = items.filter(x => (!o.onlyWarn || x.high + x.mid) && (!q || `${x.page} ${o.vtName(x)}`.toLocaleLowerCase(o.lang).includes(q))), W = items.filter(x => x.high + x.mid).length; let page = null;
    h += `<label class="filter"><span class="vh">${esc(L('zc.search'))}</span><input type="search" id="zcFilter" placeholder="${esc(L('zc.search'))}" value="${esc(o.filter || '')}"></label>`;
    if (W) h += `<label class="fs13 zcw"><input type="checkbox" id="zcWarn"${o.onlyWarn ? ' checked' : ''}> ${esc(L('zc.onlyWarn', { n: W }))}</label>`;
    h += `<ul class="tlist zclist">${show.slice(0, 400).map(x => { const p = `${x.group}|${x.page}`, head = p !== page ? `<li class="zcpage">${esc(gs.length > 1 ? `${baseOf(x.group)} · ${x.page}` : x.page)}</li>` : ''; page = p; const on = o.sel && o.sel.group === x.group && o.sel.visual === x.visual; return `${head}<li><button type="button" class="link${on ? ' on' : ''}" data-zc="${x.visual}" data-zcg="${esc(x.group)}"${on ? ' aria-current="true"' : ''}>${esc(o.vtName(x))}</button>${x.high ? ` <span class="chip zch">${esc(L('zc.nHigh', { n: x.high }))}</span>` : ''}${x.mid ? ` <span class="chip zcm">${esc(L('zc.nMid', { n: x.mid }))}</span>` : ''}</li>`; }).join('') || `<li class="muted">${esc(L('zc.noMatch'))}</li>`}</ul>`;
  } else h += `<p class="muted">${esc(L('zc.noVisual'))}</p>`;
  h += '</div><div class="imp" id="zcOut">';
  const t = o.sel ? traceBack(P, o.sel) : null;
  return h + (t ? chainHtml(t, o) : `<p class="muted">${esc(L('zc.pick'))}</p>`) + '</div></div>';
}
const warnText = (w, o) => { if (w.src !== 'health') { const f = findingText(w, o.lang); return { title: f.title, why: f.why, fix: f.fix }; } const x = o.HT && o.HT[o.lang] && o.HT[o.lang][w.rule]; return { title: x ? x[0] : w.rule, why: x ? x[1] : '', fix: '' }; };
export { warnText as chainWarnText };
function chainHtml(t, o) {
  const { P, L, esc } = o, S = stationsOf(t), by = new Map(S.map(s => [s.id, s])), src = S.filter(s => s.kind === 'sql' && s.states.includes('source')).length, W = [...t.warnings].filter(w => w.sev !== 'info').length;
  const title = t.nodes[0].kind === 'visual' ? o.vtName({ title: t.nodes[0].label, type: t.nodes[0].type }) : t.title;
  let h = `<h3>${esc(title)}</h3><p class="m0 zcsum"><span class="pill">${esc(L('zc.stations', { n: S.length }))}</span>${src ? `<span class="pill">${esc(L('zc.sources', { n: src }))}</span>` : ''}<span class="pill ${W ? (t.warnings.some(w => w.sev === 'high') ? 'high' : 'mid') : 'ok'}">${esc(W ? L('zc.warns', { n: W }) : L('zc.clean'))}</span>${t.ends.lost ? `<span class="pill">${esc(L('zc.lostN', { n: t.ends.lost }))}</span>` : ''}</p>`;
  if (t.cut) h += `<p class="notebar warn">${esc(L('zc.cut'))}</p>`;
  let layer = null; h += '<ol class="zc">';
  for (const s of S) {
    if (s.layer !== layer) { layer = s.layer; h += `<li class="zclayer" aria-hidden="true">${esc(L(layer === 0 ? 'zc.l.visual' : layer === 1 ? 'zc.l.measure' : layer === 2 ? 'zc.l.model' : 'zc.l.sql', { n: layer - 2 }))}</li>`; }
    h += station(s, t, o, by);
  }
  return h + '</ol>';
}
function station(s, t, o, by) {
  const { P, L, esc } = o, ws = s.warns.map(i => t.warnings[i]).sort((a, b) => RANK[a.sev] - RANK[b.sev]), worst = ws.length ? ws[0].sev : '', n0 = s.nodes[0];
  const kind = s.kind === 'sql' ? L('zc.k.' + (s.object || 'table')) : L('zc.k.' + s.kind), name = s.kind === 'visual' ? o.vtName({ title: n0.label, type: n0.type }) : s.kind === 'measure' ? n0.label.slice(n0.label.indexOf('[') + 1, -1) : s.name;
  const link = s.kind === 'sql' && s.object !== 'temp' ? `<button type="button" class="link" data-prtable="${esc(s.name)}">${esc(name)}</button>` : esc(name);
  let h = `<li class="zcs ${worst}" id="zc-${esc(s.id)}"><div class="zch1"><span class="chip">${esc(kind)}</span> <b>${link}</b>${s.kind === 'visual' && n0.page ? ` <span class="muted fs13">${esc(n0.page)}</span>` : ''}${s.kind === 'measure' ? ` <span class="muted fs13">${esc(s.name.slice(0, s.name.indexOf('[')))}</span>` : ''}</div>`;
  if (s.cols.length) h += `<p class="zccols">${s.cols.slice(0, 14).map(c => `<code>${esc(c)}</code>`).join(' ')}${s.cols.length > 14 ? ` <span class="muted fs13">+${s.cols.length - 14}</span>` : ''}</p>`;
  if (s.kind === 'measure' && n0.expr) h += `<details><summary class="fs13">${esc(L('zc.formula'))}</summary><code class="expr">${esc(n0.expr)}</code></details>`;
  const calc = s.kind === 'pbitable' && s.nodes.filter(n => n.expr); if (calc && calc.length) h += `<details><summary class="fs13">${esc(L('zc.calcCols', { n: calc.length }))}</summary>${calc.slice(0, 10).map(n => `<p class="fs13 m0">${esc(n.label)}</p><code class="expr">${esc(n.expr)}</code>`).join('')}</details>`;
  if (s.steps.length) h += `<details><summary class="fs13">${esc(L('zc.steps', { n: s.steps.length }))}</summary><ol class="fs13 zcst">${s.steps.slice(0, 60).map(x => `<li>${esc(x.step || x.fn)}${x.query ? ` <span class="muted">(${esc(x.query)})</span>` : ''}${x.step ? ` <span class="muted">${esc(x.fn)}</span>` : ''}</li>`).join('')}</ol></details>`;
  if (s.by.length) h += `<p class="fs13 m0">${esc(L(s.object === 'view' || s.object === 'procedure' || s.object === 'function' ? 'zc.defined' : 'zc.filled'))}: ${s.by.slice(0, 4).map(b => fileBtn(b, o)).join(', ')}${s.by.length > 4 ? ` <span class="muted">${esc(L('zc.more', { n: s.by.length - 4 }))}</span>` : ''}</p>`;
  if (ws.length) h += `<ul class="zcw2">${ws.slice(0, 8).map(w => { const x = warnText(w, o); return `<li><details><summary><span class="sev ${w.sev}">${esc(L('sev.' + w.sev))}</span> ${esc(x.title)}</summary><p class="fs13">${w.detail ? `<b>${esc(w.detail)}.</b> ` : ''}${esc(x.why)}${x.fix ? ` <b>${esc(L('risk.fix'))}:</b> ${esc(x.fix)}` : ''}${w.src === 'sql' ? ` ${fileBtn({ file: w.fileIndex, name: w.file, line: w.line }, o)}` : ''}</p></details></li>`; }).join('')}${ws.length > 8 ? `<li class="muted fs13">${esc(L('zc.more', { n: ws.length - 8 }))}</li>` : ''}</ul>`;
  for (const st of s.states) h += `<p class="zcend ${st} fs13">${esc(L('zc.e.' + st, { x: st === 'other' ? s.other.map(f => { const k = 'zc.o.' + f.split('.')[0], r = L(k); return r === k ? f : r; }).filter((x, i, a) => a.indexOf(x) === i).join(', ') : st === 'lost' ? s.writers.slice(0, 3).map(baseOf).join(', ') : '' }))}</p>`;
  if (s.unsure && !s.states.includes('lost')) h += `<p class="zcend fs13">${esc(L('zc.unsure'))}</p>`;
  const nx = s.next.map(x => by.get(x)).filter(Boolean); if (nx.length) h += `<p class="fs13 muted zcnx">↓ ${nx.slice(0, 6).map(x => esc(x.kind === 'measure' ? x.nodes[0].label.replace(/^[^[]*/, '') : x.name)).join(', ')}${nx.length > 6 ? ` +${nx.length - 6}` : ''}</p>`;
  return h + '</li>';
}
function fileBtn(b, o) { const f = o.P.files[b.file]; return f ? `<button type="button" class="link" data-propen="${b.file}"${b.line && !f.origin ? ` data-prline="${b.line}"` : ''}>${o.esc(baseOf(b.name))}${b.line && !f.origin ? ':' + b.line : ''}</button>` : o.esc(b.name || ''); }
