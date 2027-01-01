// SSMS paneli. Eklenti (C#) açık sorgunun metnini gönderir; çözümleme burada, web ile aynı çekirdekte yapılır.
//   eklenti → panel: {tip:'sorgu', sql, ad, surum, koyu} · {tip:'bos', koyu} · {tip:'imlec', satir} · {tip:'hata'} · {tip:'sonuc', ok}
//   panel → eklenti: {tip:'hazir'} · {tip:'git', satir} · {tip:'degistir', surum, sql} · {tip:'kopyala', metin}
import { hydrate, mainStatement, outputsOf, safeFix, applyFixes, fixText } from '../../web/js/core.js';
import { t, findingText, checkSql, ruleLabel } from '../../web/js/i18n.js';
import { layoutStmt, mapSvg, MAP_MAX } from '../../web/js/map.js';
import { ignoreEdit } from '../../vscode/src/adapter.mjs';
import { EK_GRUP_AD } from '../../web/js/ek-kural.js';

const $ = i => document.getElementById(i), kopru = window.chrome && window.chrome.webview;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gonder = m => { if (kopru) kopru.postMessage(m); };
const sakla = { al(k) { try { return localStorage.getItem(k); } catch { return null; } }, koy(k, v) { try { localStorage.setItem(k, v); } catch { /* yok */ } } };
const S = { ek: sakla.al('ek') === '1', dil: sakla.al('dil') || ((navigator.language || '').startsWith('tr') ? 'tr' : 'en'), sekme: 'bulgu', sql: '', ad: '', surum: 0, d: null, ifade: 0, elle: false, acik: null, dugum: null, olcek: 0, no: 0, hata: '', kurallar: new Set(), sira: sakla.al('sira') || 'onem', gizli: new Set(), yer: null };
const L = (tr, en) => (S.dil === 'tr' ? tr : en), T = (k, p) => t(S.dil, k, p);

const isci = new Worker('isci.js');
isci.onmessage = e => {
  const m = e.data; if (m.progress) return;
  calisan = false; clearTimeout(bekleme); if (sirada) { sirada = false; if (S.sql.trim()) { cozumle(); return; } } // bu arada metin değişti: eski sonuç çizilmez
  if (m.id !== S.no) return;
  S.hata = m.ok ? '' : m.code === 'tooLarge' ? L('Dosya çok büyük: panel en çok 10 MB okur.', 'The file is too large: the panel reads up to 10 MB.') : L('Çözümlenemedi.', 'Could not be analyzed.');
  S.d = m.ok ? hydrate(m.data) : null;
  if (S.d && !(S.elle && S.d.statements[S.ifade])) { S.elle = false; S.ifade = ifadeBul(S.imlec) ?? Math.max(0, mainStatement(S.d)); }
  if (S.d && S.dugum && !S.d.nodes.get(S.dugum)) S.dugum = null;
  // Düzeltilen ya da yoksayılan bulgu gidince sıradaki seçilir: liste baştan aranmaz
  if (S.d && S.yer != null) { const l = gorunen(); S.acik = l.length ? kimlik(l[Math.min(S.yer, l.length - 1)].f) : null; S.yer = null; }
  ciz();
};
isci.onerror = () => { calisan = sirada = false; clearTimeout(bekleme); S.d = null; S.hata = L('Çözümlenemedi.', 'Could not be analyzed.'); ciz(); };
// Aynı anda tek iş: büyük dosyada yazarken her duraklama yeni iş kuyruğa atıyor, panel dakikalarca eski metinleri okuyordu
let calisan = false, sirada = false, bekleme;
function cozumle() {
  S.no++; if (calisan) { sirada = true; return; }
  calisan = true; clearTimeout(bekleme); bekleme = setTimeout(() => { if (calisan && S.sql.trim()) $('ozet').textContent = L('Okunuyor…', 'Reading…'); }, 700);
  isci.postMessage({ id: S.no, sql: S.sql, dialect: 'tsql', schema: '', config: S.ek ? { ek: true } : null });
}
function ifadeBul(satir) { if (!satir || !S.d) return null; let b = null; for (const st of S.d.statements) if (st.line <= satir && S.d.stats[st.index] && S.d.stats[st.index].mappable) b = st.index; return b; }

if (kopru) kopru.addEventListener('message', e => {
  if (e.source && e.source !== kopru) return; // yalnız eklentinin kendisi; web sayfaları bu köprüye yazamaz
  const m = e.data;
  if ('koyu' in m) document.documentElement.dataset.tema = m.koyu ? 'koyu' : 'acik';
  if (m.tip === 'sorgu') { const yeni = m.ad !== S.ad; S.sql = m.sql; S.ad = m.ad; S.surum = m.surum; if (yeni) { S.d = null; S.kurallar.clear(); S.hata = L('Okunuyor…', 'Reading…'); ciz(); S.elle = false; S.acik = S.dugum = null; S.imlec = 0; } if (S.sql.trim()) cozumle(); else { S.no++; S.d = null; S.hata = ''; ciz(); } }
  else if (m.tip === 'bos') { S.no++; S.sql = S.ad = ''; S.d = null; S.hata = ''; ciz(); }
  else if (m.tip === 'hata') { S.no++; S.d = null; S.hata = L('Sorgu penceresi okunamadı. SSMS sürümünüzle birlikte bize yazabilirsiniz: github.com/ysfdurak/sorgu-haritasi/issues', 'The query window could not be read. Please report it with your SSMS version: github.com/ysfdurak/sorgu-haritasi/issues'); ciz(); }
  else if (m.tip === 'imlec') { S.imlec = m.satir; const i = ifadeBul(m.satir); if (i != null && i !== S.ifade) { S.elle = false; S.ifade = i; S.dugum = null; ciz(); } }
  else if (m.tip === 'sonuc') { if (!m.ok) S.yer = null; bildir(m.ok ? L('Uygulandı. Geri almak için sorguda Ctrl+Z.', 'Applied. Press Ctrl+Z in the query to undo.') : L('Sorgu bu arada değişti; yeniden deneyin.', 'The query changed meanwhile; please try again.')); }
});
let zaman; function bildir(m) { $('mesaj').textContent = m; $('mesaj').hidden = false; clearTimeout(zaman); zaman = setTimeout(() => { $('mesaj').hidden = true; }, 6000); }

const okunmayan = () => (S.d.issues || []).filter(i => ['expected', 'unexpected', 'unsupported', 'tooDeep'].includes(i.code));
const SIRA = { high: 0, mid: 1, info: 2 }, duzey = f => SIRA[f.sev] + (f.ek ? 1 : 0);
const KARSILASTIR = { onem: (a, b) => duzey(a.f) - duzey(b.f) || a.f.line - b.f.line, satir: (a, b) => a.f.line - b.f.line || SIRA[a.f.sev] - SIRA[b.f.sev], ad: (a, b) => ruleLabel(a.f.rule, S.dil).localeCompare(ruleLabel(b.f.rule, S.dil), S.dil) || a.f.line - b.f.line };
const bulgular = () => S.d.findings.map((f, i) => ({ f, i })).sort(KARSILASTIR[S.sira] || KARSILASTIR.onem);
const gorunen = () => bulgular().filter(x => !S.gizli.has(x.f.sev));
const guvenli = () => S.d.findings.filter(f => f.params && f.params.fix && f.params.fix.safe);
const kimlik = f => f.rule + '|' + f.line + '|' + f.stmt;

function ciz() {
  document.documentElement.lang = S.dil; document.title = L('Sorgu Haritası', 'Query Map');
  $('ek').textContent = S.ek ? L('Ekip kurallarını kapat', 'Hide team rules') : L('Ekip kurallarını aç', 'Show team rules'); $('ek').setAttribute('aria-pressed', S.ek); $('ek').title = L('Hız, tasarım, ad ve biçim kuralları. Hata değildir, puana girmez.', 'Speed, design, naming and style rules. They are not errors and do not affect the score.');
  $('dil').textContent = S.dil === 'tr' ? 'English' : 'Türkçe'; $('dil').lang = S.dil === 'tr' ? 'en' : 'tr';
  $('ad').textContent = S.ad || L('Sorgu Haritası', 'Query Map'); $('ad').title = S.ad;
  const d = S.d, var_ = !!d && d.statements.length > 0;
  $('sekmeler').hidden = !var_; $('ifadeKutu').hidden = true; $('ayrinti').hidden = true; $('govde').classList.toggle('tablo', var_ && S.sekme === 'bulgu');
  if (!var_) {
    $('ozet').textContent = '';
    $('govde').innerHTML = `<p class="sol">${esc(S.hata || (S.ad ? L('Sorguyu yazmaya başlayın; bulgular ve harita burada çıkar.', 'Start typing a query; findings and the map appear here.') : L('Bir sorgu penceresi açın; bulgular ve harita burada çıkar.', 'Open a query window; findings and the map appear here.')))}</p>`; return;
  }
  const n = { high: 0, mid: 0, info: 0 }; for (const f of d.findings) n[f.sev]++;
  const ok = okunmayan().length, parca = [];
  const suz = (k, c, a) => `<button type="button" class="suz ${c}" data-suz="${k}" aria-pressed="${!S.gizli.has(k)}" title="${esc(L('Listede göster / gizle', 'Show or hide in the list'))}">${n[k]} ${esc(a)}</button>`;
  if (n.high) parca.push(suz('high', 'h', L('yüksek', 'high'))); if (n.mid) parca.push(suz('mid', 'm', L('orta', 'medium'))); if (n.info) parca.push(suz('info', '', L('bilgi', n.info === 1 ? 'note' : 'notes')));
  if (!parca.length && !ok) parca.push(esc(L('Bilinen bir risk kalıbı yok', 'No known risk pattern')));
  if (ok) parca.push(esc(L(`${ok} parça okunamadı, denetlenmedi`, `${ok} ${ok === 1 ? 'part' : 'parts'} not read or checked`)));
  $('ozet').innerHTML = parca.join(' · ');
  $('sekmeler').innerHTML = [['bulgu', `${L('Bulgular', 'Findings')} (${d.findings.length})`], ['harita', L('Harita', 'Map')], ['sutun', L('Sütunlar', 'Columns')]].map(([k, a]) => `<button type="button" role="tab" data-sekme="${k}" aria-selected="${S.sekme === k}">${esc(a)}</button>`).join('');
  const cizilir = d.stats.filter(s => s.mappable);
  if (S.sekme !== 'bulgu' && cizilir.length > 1) {
    $('ifadeKutu').hidden = false; $('ifadeEt').textContent = L('İfade', 'Statement');
    $('ifade').innerHTML = cizilir.map(s => `<option value="${s.index}"${s.index === S.ifade ? ' selected' : ''}>${s.index + 1}. ${esc(String(s.kind).toUpperCase().replace('_', ' '))}${s.target ? ' ' + esc(s.target) : ''} · ${esc(L('satır', 'line'))} ${s.line}</option>`).join('');
  }
  $('govde').innerHTML = S.sekme === 'bulgu' ? bulguCiz() : !cizilir.some(s => s.index === S.ifade) ? `<p class="sol">${esc(L('Bu betikte haritası çizilecek bir sorgu yok.', 'There is no query to map in this script.'))}</p>` : S.sekme === 'harita' ? haritaCiz() : sutunCiz();
}
// Sonucu değiştiren öneri: eski metin sorguda tam o yerde duruyorsa yazılabilir; karar kullanıcının, Ctrl+Z geri alır
const yeri = fx => fx.dinamik ? null : (fx.at || []).find(a => S.sql.startsWith(fx.from, a)) ?? null;
function bulguCiz() {
  let h = ''; const hepsi = gorunen(), grup = f => f.sev + '|' + f.rule, say = new Map(), basili = new Map();
  for (const { f } of hepsi) say.set(grup(f), (say.get(grup(f)) || 0) + 1);
  if (S.d.findings.length) h += `<div class="lb">${[['onem', L('Önem', 'Level')], ['ad', L('Bulgu', 'Finding')], ['satir', L('Satır', 'Line')]].map(([k, a]) => `<button type="button" data-sira="${k}" aria-pressed="${S.sira === k}" title="${esc(L('Buna göre sırala', 'Sort by this'))}">${esc(a)}${S.sira === k ? ' ▾' : ''}</button>`).join('')}</div>`;
  // Uzun listede aynı kuralın tekrarı ötekileri gömmesin: ilk 5'i görünür, kalanı tek düğmeyle açılır
  const EN = 5, topla = hepsi.length > 40 && S.sira !== 'satir';
  for (const { f, i } of hepsi) {
    const g = grup(f), n = (basili.get(g) || 0) + 1; basili.set(g, n);
    if (topla && n > EN && !S.kurallar.has(g) && S.acik !== kimlik(f)) { if (n === EN + 1) h += `<button type="button" class="dg cok" data-kural="${esc(g)}">+${say.get(g) - EN} ${esc(ruleLabel(f.rule, S.dil))}</button>`; continue; }
    const ft = findingText(f, S.dil);
    h += `<div class="bul ${f.sev}"><button type="button" class="bas" data-bulgu="${i}" aria-current="${S.acik === kimlik(f)}" title="${esc(ft.title)}"><span class="et ${f.sev}">${esc(f.ek ? EK_GRUP_AD[S.dil][f.ek] : T('sev.' + f.sev))}</span><span class="bs">${esc(ft.title)}</span><span class="st" aria-label="${esc(L('satır', 'line'))} ${f.line}">${f.line}</span></button></div>`;
  }
  const o = okunmayan(), gv = guvenli().length; let alt = '';
  if (gv > 1) alt += `<div class="dug"><button type="button" class="dg" data-hepsi="1">${esc(L(`Sonucu değiştirmeyen ${gv} düzeltmeyi uygula`, `Apply ${gv} fixes that keep the result`))}</button></div>`;
  if (S.d.findings.length && !hepsi.length) alt += `<p class="sol">${esc(L('Bütün düzeyler gizli. Yukarıdaki sayıya basınca geri gelir.', 'All levels are hidden. Click a count above to show them again.'))}</p>`;
  if (o.length) alt += `<p class="sol">${esc(L('Okunamayan parçalar:', 'Parts that could not be read:'))}</p><ul>${o.slice(0, 20).map(x => `<li><button type="button" class="bag" data-git="${x.line || 1}">${esc(L('satır', 'line'))} ${x.line || 1}</button></li>`).join('')}</ul>`;
  if (!S.d.findings.length && !o.length) alt += `<p class="sol">${esc(L('Bu sorguda bilinen bir risk kalıbı bulunmadı. Sonucun doğru olduğu anlamına gelmez.', 'No known risk pattern was found. That does not prove the result is right.'))}</p>`;
  ayrintiCiz(hepsi);
  return h + (alt ? `<div class="alt">${alt}</div>` : '');
}
function ayrintiCiz(hepsi) {
  const yer = hepsi.findIndex(x => kimlik(x.f) === S.acik), k = $('ayrinti'); k.hidden = yer < 0; if (yer < 0) { k.innerHTML = ''; return; }
  const { f, i } = hepsi[yer], ft = findingText(f, S.dil), fx = f.params && f.params.fix, ck = f.params && f.params.check;
  k.innerHTML = `<div class="gez"><b>${esc(ft.title)}</b><span class="sol">${yer + 1}/${hepsi.length}</span><button type="button" class="bag" data-adim="-1"${yer ? '' : ' disabled'} aria-label="${esc(L('Önceki bulgu', 'Previous finding'))}">▲</button><button type="button" class="bag" data-adim="1"${yer < hepsi.length - 1 ? '' : ' disabled'} aria-label="${esc(L('Sonraki bulgu', 'Next finding'))}">▼</button></div>
<div class="ic"><p>${esc(ft.why)}</p><p><b>${esc(L('Öneri', 'Suggestion'))}:</b> ${esc(ft.fix)}</p>${fx ? `<pre>${esc(fixText(fx, S.dil))}</pre>${yeri(fx) != null && !fx.safe ? `<p class="sol">${esc(L('Bu düzeltme sorgunun sonucunu değiştirir.', 'This fix changes the result of the query.'))}</p>` : ''}` : ''}<div class="dug">${fx && (fx.safe || yeri(fx) != null) ? `<button type="button" class="dg ana" data-uygula="${i}">${esc(L('Sorguda düzelt', 'Fix in query'))}</button>` : ''}${ck ? `<button type="button" class="dg" data-kontrol="${i}">${esc(L('Kontrol sorgusunu kopyala', 'Copy check query'))}</button>` : ''}<button type="button" class="dg" data-yoksay="${i}" title="${esc(ruleLabel(f.rule, S.dil))}">${esc(L('Bunu yoksay', 'Ignore this'))}</button></div></div>`;
}
/** Listede bir satıra geçer: ayrıntı değişir, sorguda o satıra gidilir; liste yerinde kalır. */
function sec(x, odak) {
  if (!x) return; const kay = $('govde').scrollTop; S.acik = kimlik(x.f); gonder({ tip: 'git', satir: x.f.line }); ciz(); $('govde').scrollTop = kay;
  const b = document.querySelector(`[data-bulgu="${x.i}"]`); if (b) { b.scrollIntoView({ block: 'nearest' }); if (odak) b.focus({ preventScroll: true }); }
}
const komsu = yon => { const l = gorunen(); return l[l.findIndex(x => kimlik(x.f) === S.acik) + yon]; };
const yerTut = () => { S.yer = Math.max(0, gorunen().findIndex(x => kimlik(x.f) === S.acik)); };
const dugumAdi = n => (n.kind === 'result' ? T('n.result') : n.name || T('n.sub'));
function etiket(n) { const c = n.cols.filter(k => !k.endsWith('::*')).length; return { name: dugumAdi(n), sub: n.op && n.kind === 'target' ? n.op : `${n.fromStmt != null ? T('k.stage') : T('k.' + n.kind)}${c ? ' · ' + T('n.cols', { n: c }) : ''}` }; }
function haritaCiz() {
  const d = S.d; if (!d.statements[S.ifade].nodes.length) return `<p class="sol">${esc(T('map.empty'))}</p>`;
  const buyuk = d.statements[S.ifade].nodes.length > MAP_MAX, n = S.dugum && d.nodes.get(S.dugum);
  if (buyuk) return (n ? dugumAyrinti(n) : '') + listeCiz();
  const y = layoutStmt(d, S.ifade);
  const gen = Math.max(220, $('govde').clientWidth - 24), sig = Math.min(1, Math.max(.85, gen / y.width)), k = S.olcek || sig;
  const svg = mapSvg(y, { label: etiket, badge: n => { const f = d.findings.filter(x => x.node === n.id && x.stmt === S.ifade); return { high: f.filter(x => x.sev === 'high').length, mid: f.filter(x => x.sev === 'mid').length }; }, selected: S.dugum, title: L('Harita', 'Map') }).replace(/ width="([\d.]+)" height="([\d.]+)" role/, (_, w, h) => ` width="${Math.round(w * k)}" height="${Math.round(h * k)}" role`);
  let h = `<div class="arac"><span class="sol">${esc(L('Kutuya basın: sorgudaki yerine gider.', 'Click a box to go to its place in the query.'))}</span><button type="button" class="dg" data-olcek="-" aria-label="${esc(L('Küçült', 'Zoom out'))}">−</button><button type="button" class="dg" data-olcek="+" aria-label="${esc(L('Büyüt', 'Zoom in'))}">+</button><button type="button" class="dg" data-olcek="0">${esc(L('Sığdır', 'Fit'))}</button></div><div class="kap">${svg}</div>`;
  return n ? h + dugumAyrinti(n) : h;
}
// Harita çok büyükse (MAP_MAX kutudan çok) çizilmez: okunmaz ve panel saniyelerce donardı. En çok bağı olan kutular önce gelir.
function listeCiz() {
  const d = S.d, bag = new Map(); for (const e of d.edges) if (e.stmt === S.ifade) { bag.set(e.from, (bag.get(e.from) || 0) + 1); bag.set(e.to, (bag.get(e.to) || 0) + 1); }
  const hepsi = d.statements[S.ifade].nodes.map(i => d.nodes.get(i)).filter(Boolean).sort((a, b) => (bag.get(b.id) || 0) - (bag.get(a.id) || 0) || a.line - b.line), ilk = hepsi.slice(0, 150);
  return `<p class="sol">${esc(L(`Harita çok büyük (${hepsi.length} kutu); en çok bağlananlardan ${ilk.length} tanesi listelendi.`, `The map is too large (${hepsi.length} boxes); the ${ilk.length} most connected are listed.`))}</p><ul class="liste">${ilk.map(x => `<li><button type="button" class="bag" data-node="${esc(x.id)}">${esc(dugumAdi(x))}</button> <span class="sol">${esc(L('satır', 'line'))} ${x.line} · ${bag.get(x.id) || 0} ${esc(L('bağ', 'links'))}</span></li>`).join('')}</ul>`;
}
function dugumAyrinti(n) {
  const d = S.d; let h = '';
  {
    const enCok = 60, kisa = (l, f) => l.slice(0, enCok).map(f).join('') + (l.length > enCok ? `<li class="sol">… +${l.length - enCok}</li>` : ''), bag = (e, id) => `<li><button type="button" class="bag" data-node="${esc(id)}">${esc(dugumAdi(d.nodes.get(id)))}</button> ${esc(e.labels.filter(x => x !== 'FROM').join(' · '))}${e.conds.length ? `<br><code>${esc(e.conds.join('  ·  '))}</code>` : ''}</li>`;
    const g = d.edges.filter(e => e.to === n.id), c = d.edges.filter(e => e.from === n.id), fs = bulgular().filter(x => x.f.node === n.id);
    h += `<div class="det"><b>${esc(dugumAdi(n))}</b> <button type="button" class="bag" data-git="${n.line}">${esc(L('satır', 'line'))} ${n.line}</button>${fs.map(x => `<br><button type="button" class="bag" data-ac="${x.i}"><span class="et ${x.f.sev}">${esc(T('sev.' + x.f.sev))}</span> ${esc(findingText(x.f, S.dil).title)}</button>`).join('')}${g.length ? `<p class="sol">${esc(T('det.fedBy'))}</p><ul>${kisa(g, e => bag(e, e.from))}</ul>` : ''}${c.length ? `<p class="sol">${esc(T('det.feeds'))}</p><ul>${kisa(c, e => bag(e, e.to))}</ul>` : ''}</div>`;
  }
  return h;
}
function sutunCiz() {
  const o = outputsOf(S.d, S.ifade); if (!o.length) return `<p class="sol">${esc(L('Bu ifade sütun üretmiyor.', 'This statement produces no columns.'))}</p>`;
  return `<table><thead><tr><th>${esc(L('Sonuç sütunu', 'Output column'))}</th><th>${esc(L('Nereden geliyor', 'Comes from'))}</th></tr></thead><tbody>${o.map(c => `<tr><td>${esc(c.name)}</td><td>${c.sources.length ? c.sources.map(s => esc(s.rows ? `${s.table} (${T('lin.rows')})` : `${s.table}.${s.column}${s.ambiguous ? '?' : ''}`)).join('<br>') : `<span class="sol">${esc(L('tablodan gelmiyor (sabit, parametre ya da işlev)', 'not from a table (constant, parameter or function)'))}</span>`}</td></tr>`).join('')}</tbody></table>`;
}
function degistir(sql) { gonder({ tip: 'degistir', surum: S.surum, sql }); }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sekme],[data-bulgu],[data-uygula],[data-kontrol],[data-yoksay],[data-git],[data-node],[data-olcek],[data-ac],[data-kural],[data-sira],[data-suz],[data-adim],[data-hepsi]'); if (!b) return;
  const v = b.dataset, F = i => S.d.findings[+i];
  if (v.sekme) { S.sekme = v.sekme; ciz(); const x = document.querySelector(`[data-sekme="${v.sekme}"]`); if (x) x.focus(); }
  else if (v.bulgu) sec({ f: F(v.bulgu), i: +v.bulgu }, true);
  else if (v.adim) { const x = komsu(+v.adim); sec(x); const b2 = document.querySelector(`[data-adim="${v.adim}"]`); if (b2) b2.focus(); }
  else if (v.sira) { S.sira = v.sira; sakla.koy('sira', v.sira); ciz(); document.querySelector(`[data-sira="${v.sira}"]`).focus(); }
  else if (v.suz) { if (!S.gizli.delete(v.suz)) S.gizli.add(v.suz); S.sekme = 'bulgu'; ciz(); document.querySelector(`[data-suz="${v.suz}"]`).focus(); }
  else if (v.hepsi) { const r = applyFixes(S.sql, guvenli(), { dialect: 'tsql', schema: '' }); if (r.applied) { S.acik = null; degistir(r.sql); } else bildir(L('Uygulanacak düzeltme kalmadı.', 'There is no fix left to apply.')); }
  else if (v.kural) { S.kurallar.add(v.kural); ciz(); }
  else if (v.ac) { S.sekme = 'bulgu'; S.acik = kimlik(F(v.ac)); gonder({ tip: 'git', satir: F(v.ac).line }); ciz(); }
  else if (v.uygula) { const fx = F(v.uygula).params.fix; if (!fx.safe) { const a = yeri(fx); yerTut(); degistir(S.sql.slice(0, a) + fx.to + S.sql.slice(a + fx.from.length)); return; } const r = applyFixes(S.sql, [F(v.uygula)], { dialect: 'tsql', schema: '' }); if (r.applied) { yerTut(); degistir(r.sql); } else bildir(L('Bu öneri sorguyu bozabileceği için uygulanmadı; elle düzeltin.', 'Not applied because it could break the query; please edit by hand.')); }
  else if (v.kontrol) { gonder({ tip: 'kopyala', metin: checkSql(F(v.kontrol).params.check, S.dil) }); bildir(L('Kopyalandı. Yeni bir sorgu penceresine yapıştırıp çalıştırın.', 'Copied. Paste it into a new query window and run it.')); }
  else if (v.yoksay) { const f = F(v.yoksay), ed = ignoreEdit(S.sql, f.line - 1, f.rule, S.dil), cr = S.sql.includes('\r\n'), ss = S.sql.split('\n'); ss.splice(ed.line, 0, ed.insert.replace(/\n$/, '') + (cr ? '\r' : '')); yerTut(); degistir(ss.join('\n')); }
  else if (v.git) gonder({ tip: 'git', satir: +v.git });
  else if ('node' in v) { S.dugum = v.node; const n = S.d.nodes.get(v.node); if (n) gonder({ tip: 'git', satir: n.line }); ciz(); }
  else if (v.olcek) { const s = document.querySelector('.qmap'), k = s ? s.clientWidth / +s.viewBox.baseVal.width : 1; S.olcek = v.olcek === '0' ? (s ? Math.min(1, Math.max(.3, ($('govde').clientWidth - 24) / s.viewBox.baseVal.width)) : 0) : Math.min(2, Math.max(.3, k * (v.olcek === '+' ? 1.25 : .8))); ciz(); }
});
document.addEventListener('keydown', e => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.closest && e.target.closest('.bas')) { const x = S.acik ? komsu(e.key === 'ArrowDown' ? 1 : -1) : gorunen()[0]; if (x) { e.preventDefault(); sec(x, true); } return; } const g = e.target.closest && e.target.closest('.node'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
$('ifade').addEventListener('change', e => { S.ifade = +e.target.value; S.elle = true; S.dugum = null; const s = S.d.stats.find(x => x.index === S.ifade); if (s) gonder({ tip: 'git', satir: s.line }); ciz(); });
$('ek').addEventListener('click', () => { S.ek = !S.ek; sakla.koy('ek', S.ek ? '1' : '0'); if (S.sql.trim()) cozumle(); ciz(); });
$('dil').addEventListener('click', () => { S.dil = S.dil === 'tr' ? 'en' : 'tr'; $('mesaj').hidden = true; sakla.koy('dil', S.dil); ciz(); });
let bw = 0; new ResizeObserver(() => { const w = $('govde').clientWidth; if (Math.abs(w - bw) > 8) { bw = w; if (S.sekme === 'harita' && !S.olcek && S.d) ciz(); } }).observe($('govde'));
ciz(); gonder({ tip: 'hazir' });
