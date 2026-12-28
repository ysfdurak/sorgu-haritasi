#!/usr/bin/env node
// Fark taraması: geniş bir girdi kümesi iki sürümde koşar, çıktının TAMAMI karşılaştırılır. Beklenen cevap gerekmez.
//   node tests/altin/fark.mjs --yeni . --eski ../ana [--aciklama fark-aciklama.json] [--eski-aciklama ../ana/…/fark-aciklama.json] [--ozet dosya]
//                             [--en-az 8000] [--parca 2] [--taslak dosya] [--saniye 170] [--dokum dosya]
// Davranış değiştiyse tür tür sayar. Her tür fark-aciklama.json'da nedeniyle yazılı değilse KIRMIZI; yazılıysa yeşil ama özette görünür.
// Açıklama yalnız o PR için geçerlidir: ana dalda da duran satır sayılmaz. "en_cok" aşılırsa yine kırmızıdır.
// Biçim fark sayılmaz: boşluk, girinti, Markdown çizgisi, liste sırası, JSON alan sırası. Yeni eklenen sütun ve alan özette bilgi olarak yazılır.
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { turevler } from './fark-turev.mjs';
import { excelOku, mcpAc } from './uyarlayici.mjs';

const BU = fileURLToPath(import.meta.url), BURASI = dirname(BU);
const tekil = l => [...new Set(l)].sort(), ad = x => String(x ?? '').normalize('NFC');
/** Satırı biçimden arındırır: Markdown imleri, boşluk ve bir satırdaki listenin sırası önemsizdir; süre ve tarih her koşuda değişir. */
const duzle = x => ad(x).replace(/\b[\d.,]+ ms\b/g, '').replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z\b/g, '').replace(/[*_`#>|]+/g, ' ').replace(/^[\s\-:]+$/, '').split(/[,;·]\s|\s[·←→]\s/).map(y => y.replace(/\s+/g, ' ').trim()).filter(Boolean).sort().join(' ¦ ');
const satirlar = m => String(m).split('\n').map(duzle).filter(Boolean).sort();
/** Kısaltılmış ("…") metin, uzunluğu değişse de aynı başlıyorsa aynıdır. */
const ayni = (a, b) => { if (a === b) return true; if (typeof a !== 'string' || typeof b !== 'string' || !(a.includes('…') || b.includes('…'))) return false; const p = [a, b].map(x => x.split('…')[0]).sort((x, y) => x.length - y.length); return p[0].length > 20 && p[1].startsWith(p[0]); };
const fark = (a, b) => { const y = [...b], e = []; for (const x of a) { const i = y.findIndex(z => ayni(x, z)); if (i < 0) e.push(x); else y.splice(i, 1); } return [e, y]; };

// ---------------------------------------------------------------- bir sürüm
async function yukle(kok) {
  const al = y => import(pathToFileURL(join(kok, 'web', 'js', y)).href), m = {};
  for (const y of ['core', 'docgen', 'i18n', 'project', 'xlsx', 'score', 'diff', 'map', 'pbiusage', 'schemaquery', 'describe']) m[y] = await al(y + '.js').catch(() => ({}));
  await m.pbiusage.ortakYukle?.();
  return m;
}
/** Sonucun insanca karşılığı: iç kimlikler (s0:table:3) ada çevrilir. Dönen: { tür: [değerler] }. */
function asil(v, x) {
  const r = v.core.run(x.sql, { dialect: x.lehce, schema: x.sema }), N = id => { const n = r.nodes.get(id); return n ? `${n.kind}:${ad(n.name)}` : String(id ?? ''); }, K = k => { const c = r.cols.get(k); return c ? `${N(c.node)}.${ad(c.name)}` : ''; };
  const c = { 'lehçe tahmini': [r.dialect], ifadeler: r.statements.map(s => `${s.kind} satır ${s.line} ${ad(s.target)}`), tablolar: tekil([...r.nodes.values()].map(n => N(n.id))), 'haritadaki satır': [...r.nodes.values()].map(n => `${N(n.id)} satır ${n.line}`),
    birleşim: r.edges.map(e => `${N(e.from)} → ${N(e.to)} [${e.labels.join(', ')}] ${e.conds.join(' / ')}`), köken: [], 'sütun türü': [], 'sütun ifadesi': [], 'koşulda kullanım': r.condUses.map(u => `${u.role} ${K(u.key)} → ${N(u.node)}`), puan: [String(v.score.fileScore(r))],
    sayaçlar: r.stats.map(s => `${s.tables} tablo ${s.ctes} CTE ${s.subs} alt ${s.cols} sütun ${s.mappable} ${s.fanUnknown ?? ''} ${(s.actions ?? []).join()}`), susturulan: (r.suppressed ?? []).map(f => `${f.rule} ${f.line}`), 'veritabanı açıklaması': Object.entries(r.descriptions ?? {}).map(([k, d]) => `${k}: ${d.text}`) };
  for (const s of r.statements) if (s.result) for (const o of v.core.outputsOf(r, s.index)) { const on = `${s.index}.${ad(o.name)}`; c.köken.push(`${on} ← ${tekil(o.sources.map(y => `${ad(y.table)}.${ad(y.column)}${y.rows ? ' (satır)' : ''}${y.inferred ? ' (tahmini)' : ''}${y.ambiguous ? ' (belirsiz)' : ''}`)).join(', ')}`); c['sütun türü'].push(`${on} ${o.kind}`); c['sütun ifadesi'].push(`${on} ${ad(o.expr).replace(/\s+/g, ' ')}`); }
  c.bulgu = r.findings.map(f => ({ kural: f.rule, dz: f.sev, satir: f.line, ifade: f.stmt, dugum: N(f.node), f }));
  c.bildirim = r.issues.map(i => ({ kod: i.code, satir: i.line, metin: ad(i.text).slice(0, 80) }));
  return { r, c };
}
function metinler(v, x, r) {
  const o = {};
  for (const d of ['tr', 'en']) {
    const D = d.toUpperCase();
    o['özet cümlesi ' + D] = r.statements.map((_, i) => v.docgen.summaryText(r, i, d)); o['risk cümlesi ' + D] = [v.docgen.riskText(r, null, d), ...r.statements.map((_, i) => v.docgen.riskText(r, i, d))];
    o['bildirim metni ' + D] = v.docgen.issueList(r, d).map(i => `${i.line} ${i.label} ${i.text}`); o['sorgu belgesi ' + D] = satirlar(v.docgen.docMarkdown(r, d, { date: '2026-01-01' }));
  }
  const f = v.core.applyFixes(x.sql, r.findings, { dialect: r.dialect, schema: x.sema }); o['düzeltilmiş SQL'] = [`${f.applied} ${f.sql}`];
  if (v.map.layoutStmt && !x.turev) o['harita çizimi'] = r.statements.flatMap((s, i) => (s.result ? satirlar(v.map.mapSvg(v.map.layoutStmt(r, i), { standalone: true, label: n => ({ name: n.name || '', sub: n.kind }) }).replace(/<[^>]*>/g, '\n')) : []));
  return o;
}
/** İki sürümün cevabından farklar: [{ tur, eski, yeni }]. Önce sonuç; sonuç aynıysa ondan yazılan metinler. */
function kiyasla(V, x) {
  const s = V.map(v => { try { return asil(v, x); } catch (e) { return { hata: e.code ?? String(e.message).slice(0, 80) }; } }), F = [];
  if (s[0].hata || s[1].hata) { if (s[0].hata !== s[1].hata) F.push({ tur: 'hata', eski: s[0].hata ?? 'sonuç', yeni: s[1].hata ?? 'sonuç' }); return F; }
  const [A, B] = s.map(y => y.c), ek = (tur, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur, eski: e.slice(0, 3).join(' ; ') || 'yok', yeni: y.slice(0, 3).join(' ; ') || 'yok' }); };
  for (const k of Object.keys(A)) if (!['bulgu', 'bildirim'].includes(k)) ek(k, A[k], B[k]);
  const kural = tekil([...A.bulgu, ...B.bulgu].map(f => f.kural));
  for (const k of kural) {
    const [a, b] = [A, B].map(z => z.bulgu.filter(f => f.kural === k)), yaz = l => l.map(f => `satır ${f.satir} ${f.dz}`).join(', ') || 'yok';
    if (a.length !== b.length) { F.push({ tur: `bulgu ${b.length > a.length ? '+' : '−'} ${k}`, eski: yaz(a), yeni: yaz(b) }); continue; }
    ek(`bulgu düzeyi ${k}`, a.map(f => f.dz), b.map(f => f.dz)); ek(`bulgu satırı ${k}`, a.map(f => `ifade ${f.ifade} satır ${f.satir} ${f.dugum}`), b.map(f => `ifade ${f.ifade} satır ${f.satir} ${f.dugum}`));
    ek(`öneri ${k}`, a.map(f => `${f.f.params.fix?.to} ${f.f.params.fix?.safe}`), b.map(f => `${f.f.params.fix?.to} ${f.f.params.fix?.safe}`)); ek(`kontrol sorgusu ${k}`, a.map(f => String(f.f.params.check)), b.map(f => String(f.f.params.check)));
    for (const d of ['tr', 'en']) ek(`bulgu metni ${d.toUpperCase()} ${k}`, ...[[V[0], a], [V[1], b]].map(([v, l]) => l.map(f => { const m = v.i18n.findingText(f.f, d); return [m.title, m.why, m.fix].join(' | '); })));
  }
  for (const k of tekil([...A.bildirim, ...B.bildirim].map(i => i.kod))) { const [a, b] = [A, B].map(z => z.bildirim.filter(i => i.kod === k).map(i => `satır ${i.satir} ${i.metin}`)), [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur: `bildirim ${b.length > a.length ? '+' : b.length < a.length ? '−' : '≠'} ${k}`, eski: e.slice(0, 2).join(' ; ') || 'yok', yeni: y.slice(0, 2).join(' ; ') || 'yok' }); }
  if (!F.length) { const [a, b] = V.map((v, i) => { try { return metinler(v, x, s[i].r); } catch (e) { return { hata: [String(e.message)] }; } }); for (const k of tekil([...Object.keys(a), ...Object.keys(b)])) if (a[k] && b[k]) ek(k, a[k], b[k]); else ek('hata', a.hata ?? [], b.hata ?? []); }
  return F;
}
/** Sonuç nesnesi → "yol=değer" satırları. Metin konumları, süre ve iç kimlik dışarıda; döngü ve çok derin dal kesilir. */
const ATLA = new Set(['ms', 'analyzeMs', 'date', 's', 'end', 'id', 'at', 'src', 'i', 'res', 'node']);
function temizle(p, on = '', yol = []) {
  if (p === null || typeof p !== 'object') return typeof p === 'function' ? [] : [`${on}=${ad(p)}`];
  if (yol.includes(p) || yol.length > 9) return [`${on}=…`];
  const y2 = [...yol, p]; if (p instanceof Map) p = Object.fromEntries(p); else if (p instanceof Set) p = [...p];
  if (Array.isArray(p)) return p.map(y => `${on}[${temizle(y, '', y2).sort().join('&')}]`);
  return Object.entries(p).filter(([k]) => !ATLA.has(k)).flatMap(([k, y]) => temizle(y, on ? `${on}.${k}` : k, y2));
}
/** Klasör sonucu: dosyalar, tablolar, metrikler, Power BI, etki; aynıysa Markdown ve Excel hücreleri. */
function projeKiyasla(V, x, ince = true) {
  const F = [], P = V.map(v => { try { return v.project.runProject(x.dosyalar.map(f => ({ ...f })), { dialect: x.lehce, schema: x.sema, config: x.ayar }); } catch (e) { return { hata: String(e.message).slice(0, 80) }; } });
  const ek = (tur, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur, eski: e.slice(0, 2).join(' ; ').slice(0, 300) || 'yok', yeni: y.slice(0, 2).join(' ; ').slice(0, 300) || 'yok' }); };
  if (P[0].hata || P[1].hata) { if (P[0].hata !== P[1].hata) F.push({ tur: 'klasör hatası', eski: P[0].hata ?? 'sonuç', yeni: P[1].hata ?? 'sonuç' }); return F; }
  if (ince) {
    const ortak = Object.keys(P[0]).filter(k => k in P[1] && !ATLA.has(k)); for (const k of ortak) ek('klasör: ' + k, temizle(P[0][k]), temizle(P[1][k]));
    for (const t of P[0].tables.slice(0, 12)) ek('klasör: tablo etkisi', ...P.map((p, i) => temizle(V[i].project.impactOf(p, t.name))));
    ek('klasör: değişen dosya etkisi', ...P.map((p, i) => ['tr', 'en'].flatMap(d => satirlar(V[i].project.changeImpactMarkdown(p, V[i].project.changeImpact(p, p.files.slice(0, 3).map(f => f.name)), d)))));
    for (const g of P[0].powerbi) for (const m of g.measures.slice(0, 8)) ek('Power BI: öğe etkisi', ...P.map((p, i) => temizle(V[i].project.powerbiItemImpact(p, `${m.table}[${m.name}]`))));
  }
  if (!F.length) for (const d of ['tr', 'en']) {
    const D = d.toUpperCase(), L = V.map(v => r => v.i18n.ruleLabel(r, d)); ek('Markdown raporu ' + D, ...P.map((p, i) => satirlar(V[i].project.projectMarkdown(p, d, L[i])))); excelFark(ek, D, ...P.map((p, i) => excelOku(V[i].xlsx.projectXlsx(p, d, L[i], f => V[i].i18n.findingText(f, d).title))));
  }
  return F;
}
/** Excel: sayfa sayfa, sütunlar başlık adıyla. Yeni sütun ve sayfa bilgi, kaybolan ya da değeri değişen farktır. */
function excelFark(ek, D, a, b) {
  for (const [s, r] of Object.entries(a)) {
    if (!b[s]) { ek(`Excel ${D}: sayfa kayboldu`, [s], []); continue; }
    const [ha, hb] = [r[0] ?? [], b[s][0] ?? []].map(h => h.map(ad)), ortak = ha.filter(h => hb.includes(h)); ek(`Excel ${D}: ${s} sütunları`, ha.filter(h => !hb.includes(h)), []);
    const yaz = (l, h) => l.slice(1).map(y => ortak.map(o => duzle(y[h.indexOf(o)])).join(' ¦¦ ')); ek(`Excel ${D}: ${s}`, r.length > 1 && ha.length <= 2 ? r.map(y => y.map(duzle).join(' = ')) : yaz(r, ha), r.length > 1 && ha.length <= 2 ? b[s].map(y => y.map(duzle).join(' = ')) : yaz(b[s], hb));
  }
}
function surumKiyasla(V, x) {
  const F = [], D = V.map(v => { try { return v.diff.diffQueries(x.eski, x.sql, { dialect: x.lehce, schema: x.sema }); } catch (e) { return { hata: String(e.message).slice(0, 80) }; } });
  const [e, y] = fark(temizle(D[0]), temizle(D[1])); if (e.length || y.length) F.push({ tur: 'sürüm farkı', eski: e.slice(0, 2).join(' ; ').slice(0, 200) || 'yok', yeni: y.slice(0, 2).join(' ; ').slice(0, 200) || 'yok' });
  else if (!D[0].hata) for (const d of ['tr', 'en']) { const [a, b] = fark(...D.map((z, i) => [V[i].i18n.diffSummary(z, d), ...z.statements.flatMap(s => s.changes.map(c => V[i].i18n.diffText(c, d)))])); if (a.length || b.length) F.push({ tur: 'sürüm farkı metni ' + d.toUpperCase(), eski: a[0] ?? 'yok', yeni: b[0] ?? 'yok' }); }
  return F;
}

// ---------------------------------------------------------------- parça süreci
async function isci(girdi, cikti, eski, yeni, no, kac) {
  const G = JSON.parse(readFileSync(girdi, 'utf8')), V = [await yukle(eski), await yukle(yeni)], F = [], ayniler = [];
  const ILK = process.env.FARK_ILK; // ölçüm: ilk farkta dur
  G.forEach((x, i) => { if (i % kac !== no || (ILK && F.length)) return; const l = x.tur === 'sql' ? kiyasla(V, x) : x.tur === 'proje' ? projeKiyasla(V, x) : surumKiyasla(V, x); for (const f of l) F.push({ i, ...f }); if (!l.length && x.tur === 'sql' && !x.turev && !x.sema) ayniler.push(i); });
  writeFileSync(cikti, JSON.stringify({ F, ayniler, sayi: G.filter((_, i) => i % kac === no).length }));
}
/** Rapor dosyaları, komut satırı ve MCP sunucusu: yalnız sonucu aynı kalan girdilerle; çıkan fark yazma katmanındandır. */
async function disari(girdi, cikti, kokler, ayniler, gecici) {
  const G = JSON.parse(readFileSync(girdi, 'utf8')), F = [], sec = ayniler.map(i => ({ i, ...G[i] })), ek = (tur, i, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ i, tur, eski: (e[0] ?? 'yok').slice(0, 300), yeni: (y[0] ?? 'yok').slice(0, 300) }); };
  const kume = {}; for (const x of sec) if (!/\bCREATE\s[^;]*\bTABLE\b/i.test(x.sql)) (kume[x.lehce] ??= []).push(x);
  const V = [await yukle(kokler[0]), await yukle(kokler[1])]; let n = 0;
  for (const l of Object.values(kume)) for (let j = 0; j < l.length; j += 400) { const p = l.slice(j, j + 400); n++; for (const f of projeKiyasla(V, { dosyalar: p.map(x => ({ name: `s${x.i}.sql`, sql: x.sql })), lehce: p[0].lehce, sema: '', ayar: null })) F.push({ i: p[0].i, ...f }); }
  // Komut satırı: aynı klasör, iki dil, dört eşik; JSON ayrıştırılır, Markdown ve Excel okunur
  const dal = Object.entries(kume).filter(([d]) => d !== 'auto').map(([d, l], k) => [d, l.filter((_, z) => z % Math.ceil(l.length / 60) === 0), ['yok', 'yuksek', 'orta', 'bilgi'][k % 4], k % 2 ? 'en' : 'tr']);
  // Dalların yarısı eski bir temelle koşar: eğilim satırı, yeni ve giderilen bulgu sayısı da görülsün
  const temel = join(gecici, 'temel.json'); writeFileSync(temel, JSON.stringify({ date: '2026-01-01T00:00:00.000Z', totals: { high: 3, mid: 1, info: 2 }, score: 41, findings: [{ key: 'zq.sql|yok|{}', file: 'zq.sql', line: 1, sev: 'high', rule: 'yok', title: 'zq' }] }));
  await Promise.all(dal.map(async ([d, l, esik, dil], k0) => {
    const k = join(gecici, 'k-' + d); mkdirSync(k, { recursive: true }); for (const x of l) writeFileSync(join(k, `s${x.i}.sql`), x.sql);
    const c = await Promise.all(kokler.map((kok, s) => new Promise(r => { const o = join(gecici, `o${s}-${d}`); let c = ''; const p = spawn(process.execPath, [join(kok, 'mcp', 'cli.mjs'), k, '--diyalekt', d, '--esik', esik, '--dil', dil, '--json', o + '.json', '--md', o + '.md', '--xlsx', o + '.xlsx', ...([1, 2].includes(k0 % 4) ? ['--temel', temel] : [])], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GITHUB_ACTIONS: '', NODE_OPTIONS: '' } }); p.stdout.on('data', y => { c += y; }); p.on('close', kod => r({ kod, c, o })); })));
    const i = l[0].i; ek('komut satırı: çıkış kodu', i, [`${c[0].kod}`], [`${c[1].kod}`]); ek('komut satırı: ekran', i, ...c.map(x => satirlar(x.c)));
    const J = c.map(x => { try { const j = JSON.parse(readFileSync(x.o + '.json', 'utf8')); delete j.date; return j; } catch { return { yok: true }; } }); for (const a of Object.keys(J[0])) if (a !== 'findings') ek(`komut satırı: JSON ${a}`, i, temizle(J[0][a]), temizle(J[1][a])); ek('komut satırı: JSON findings', i, ...J.map(j => temizle(j.findings)));
    ek('komut satırı: Markdown', i, ...c.map(x => (existsSync(x.o + '.md') ? satirlar(readFileSync(x.o + '.md', 'utf8')) : ['yok']))); const E = c.map(x => (existsSync(x.o + '.xlsx') ? excelOku(readFileSync(x.o + '.xlsx')) : {})); excelFark((t, a, b) => ek('komut satırı: ' + t, i, a, b), dil.toUpperCase(), ...E);
  }));
  // MCP: iki sunucuya aynı çağrılar; parametreler girdiden girdiye değişir
  const S = kokler.map((kok, s) => { const g = join(gecici, 'mcp'); mkdirSync(g, { recursive: true }); return { kok, gecici: g, s }; }), cag = await Promise.all(S.map(v => mcpAc(v)));
  const iste = async (x, arac, arg) => { const c = await Promise.all(cag.map(f => f(arac, arg))); ek(`MCP ${arac}`, x.i, ...c.map(y => [`hata ${y.hata}`, ...satirlar(y.metin)])); };
  for (const [z, x] of sec.filter((_, k) => k % Math.max(1, Math.floor(sec.length / 330)) === 0).entries()) {
    const o = { sql: x.sql, ...(x.lehce === 'auto' ? {} : { diyalekt: x.lehce }), ...(z % 3 === 1 ? { dil: 'en' } : {}) }; let r; try { r = V[0].core.run(x.sql, { dialect: x.lehce }); } catch { continue; }
    await iste(x, 'sorgu_haritasi', o); await iste(x, 'riskleri_listele', { ...o, ...(z % 4 ? { en_az: ['high', 'mid', 'info'][z % 4 - 1] } : {}), ...(z % 5 === 0 ? { ifade: 1 } : {}) });
    const kay = [...r.nodes.values()].filter(t => t.kind === 'table').flatMap(t => t.order.map(k => `${t.name}.${r.cols.get(k).name}`))[z % 3]; if (kay) await iste(x, 'sutun_kokeni', { ...o, sutun: kay, yon: 'asagi' });
    const st = r.statements.find(s => s.result), son = st && V[0].core.outputsOf(r, st.index)[0]?.name; if (son && z % 2) await iste(x, 'sutun_kokeni', { ...o, sutun: son }); if (r.findings.some(f => f.params.fix)) await iste(x, 'duzeltilmis_sql', o);
    if (z % 6 === 0) await iste(x, 'surum_karsilastir', { ...o, eski_sql: x.sql.replace(/=/, '<>') });
  }
  const pr = G.map((x, i) => ({ i, ...x })).filter(x => x.tur === 'proje').slice(0, 60);
  for (const [z, x] of pr.entries()) {
    const k = join(gecici, 'mcp', 'p' + x.i); try { for (const f of x.dosyalar) { const y = join(k, f.name.replace(/[^\w./ ığüşöçİĞÜŞÖÇ-]/g, '_')); if (/\.(pbix|pbit)$/i.test(y)) continue; mkdirSync(dirname(y), { recursive: true }); writeFileSync(y, f.sql); } if (x.ayar) writeFileSync(join(k, '.sorgu-haritasi.json'), typeof x.ayar === 'string' ? x.ayar : JSON.stringify(x.ayar)); } catch { continue; }
    if (!existsSync(k)) continue; const o = { klasor: k, ...(x.lehce === 'auto' ? {} : { diyalekt: x.lehce }), ...(z % 2 ? { dil: 'en' } : {}) }; let p; try { p = V[0].project.runProject(x.dosyalar, { dialect: x.lehce, schema: x.sema }); } catch { continue; }
    await iste(x, 'proje_tara', { ...o, ...(z % 3 ? {} : { degisen: [x.dosyalar[0].name] }) }); if (p.tables[0]) await iste(x, 'tablo_etkisi', { ...o, tablo: p.tables[z % p.tables.length].name }); if (p.powerbi.length) { await iste(x, 'powerbi_etkisi', o); const m = p.powerbi[0].measures[0]; if (m) await iste(x, 'powerbi_etkisi', { ...o, oge: `${m.table}[${m.name}]` }); }
  }
  for (const d of ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite']) await iste({ i: 0 }, 'sema_sorgusu', { diyalekt: d });
  for (const v of S) v.kapat(); writeFileSync(cikti, JSON.stringify({ F }));
}

// ---------------------------------------------------------------- karar
const kisa = (x, n = 90) => { x = String(x).replace(/\s+/g, ' '); return x.length > n ? x.slice(0, n - 1) + '…' : x; };
/** Farkları türe toplar, açıklamayla eşler. Açıklama: { tur, neden, en_cok }; tür sonunda * olabilir. */
export function karar({ farklar, girdi, aciklama = [], eskiAciklama = [], enAz = 0, sayi }) {
  const eski = new Set(eskiAciklama.map(x => JSON.stringify(x))), gecerli = aciklama.filter(x => !eski.has(JSON.stringify(x))), tur = new Map(), satir = [], neden = [];
  for (const f of farklar) { if (!tur.has(f.tur)) tur.set(f.tur, new Map()); if (!tur.get(f.tur).has(f.i)) tur.get(f.tur).set(f.i, f); }
  const uyan = (t, x) => (x.tur.endsWith('*') ? x.tur.length > 3 && t.startsWith(x.tur.slice(0, -1)) : t === x.tur), kullanilan = new Set(), L = [...tur].map(([t, m]) => { const a = gecerli.find(x => uyan(t, x) && x.neden?.trim()), n = m.size; if (a) kullanilan.add(a); return { t, n, ornek: [...m.values()], a, tasti: Boolean(a) && !(n <= a.en_cok) }; }).sort((x, y) => y.n - x.n);
  if (!sayi) neden.push('hiç girdi koşmadı'); else if (sayi < enAz) neden.push(`yalnız ${sayi} girdi koştu (en az ${enAz})`);
  const acik = L.filter(x => !x.a || x.tasti), yazili = L.filter(x => x.a && !x.tasti), degisen = new Set(farklar.map(f => f.i)).size;
  if (acik.length) neden.push(`${acik.length} tür davranış değişikliği açıklanmamış`);
  satir.push(neden.length ? `❌ **Fark taraması kırmızı** (${sayi} girdi, ${degisen} girdide fark): ${neden.join('; ')}. Bilerek yapıldıysa \`fark-aciklama.json\`a tür, neden ve \`en_cok\` yazın (\`--taslak\` satırları hazırlar).` : L.length ? `✅ Fark taraması: ${sayi} girdinin ${degisen} tanesinde davranış değişti, hepsi açıklanmış.` : `✅ Fark taraması: ${sayi} girdide davranış aynı.`);
  for (const x of acik.slice(0, 12)) { satir.push(`- **${x.t}**: ${x.n} girdide değişti${x.tasti ? ` (açıklamada en çok ${x.a.en_cok ?? 'yazılmamış'})` : ''}`); }
  if (acik.length > 12) satir.push(`- … ve ${acik.length - 12} tür daha`);
  for (const o of acik.flatMap(x => x.ornek.slice(0, 2).map(y => [x, y])).slice(0, 5)) { const g = girdi[o[1].i]; satir.push(`  - \`${kisa(g.sql ?? (g.dosyalar ?? []).map(f => f.name).join(', '), 110).replace(/`/g, "'")}\` (${g.lehce}${g.turev ? ', ' + g.turev : ''}) ${o[0].t}: eski ${kisa(o[1].eski)} → **yeni ${kisa(o[1].yeni)}**`); }
  for (const x of yazili.slice(0, 40)) satir.push(`- ⚠️ DAVRANIŞ DEĞİŞTİ, ${x.t}: ${x.n} girdi. ${kisa(x.a.neden, 160)}`);
  const bos = gecerli.filter(x => !kullanilan.has(x)); if (bos.length) satir.push(`- Karşılığı olmayan açıklama, silin: ${bos.map(x => x.tur).join(', ')}`);
  return { kirmizi: neden.length > 0, metin: satir.join('\n') + '\n', turler: L };
}

/** Girdiler: birim testlerin çekirdeğe verdiği her şey, altın sorular ve hepsinin türevleri. */
async function topla(kok, gecici) {
  const d = join(gecici, 'topla'); mkdirSync(d); const kanca = pathToFileURL(join(BURASI, 'fark-topla.mjs')).href, testler = readdirSync(join(kok, 'tests')).filter(x => x.endsWith('.test.mjs')).map(x => join(kok, 'tests', x));
  await new Promise(r => spawn(process.execPath, ['--import', pathToFileURL(join(kok, 'tests', '_ortak.mjs')).href, '--test', ...testler], { cwd: join(kok, 'mcp'), stdio: 'ignore', env: { ...process.env, ALTIN_TOPLA: d, NODE_OPTIONS: `--import ${kanca}` } }).on('close', r));
  const var_ = new Set(), G = { sql: [], proje: [], fark: [] };
  const ekle = x => { const k = JSON.stringify(x); if (!var_.has(k)) { var_.add(k); G[x.tur].push(x); } };
  for (const f of readdirSync(d).sort()) for (const l of readFileSync(join(d, f), 'utf8').split('\n')) if (l) ekle(JSON.parse(l));
  const testten = G.sql.length + G.proje.length + G.fark.length;
  for (const s of JSON.parse(readFileSync(join(BURASI, 'altin.json'), 'utf8')).sorular) { const g = s.girdi, o = { lehce: g.lehce || 'auto', sema: g.sema ?? '' }; if (s.tur === 'sql' && !g.tekrar && !g.uzat) ekle({ tur: 'sql', sql: g.sql, ...o }); else if (s.tur === 'fark') ekle({ tur: 'fark', eski: g.eski, sql: g.sql, ...o }); else if (g.dosyalar) ekle({ tur: 'proje', dosyalar: Object.entries(g.dosyalar).map(([name, sql]) => ({ name, sql })), ...o, ayar: g.dosyalar['.sorgu-haritasi.json'] ?? null }); else if (g.arg?.sql) ekle({ tur: 'sql', sql: g.arg.sql, lehce: g.arg.diyalekt ?? 'auto', sema: g.arg.sema ?? '' }); }
  for (const l of Object.values(G)) l.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)); // testlerin koşma sırası sonucu değiştirmez
  return { testten, girdi: [...turevler(G.sql), ...G.proje, ...G.fark] };
}
async function ana(a) {
  const basla = Date.now(), gecici = mkdtempSync(join(tmpdir(), 'fark-')), oku = f => (f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []), yeni = resolve(a.yeni), eski = resolve(a.eski), kac = Number(a.parca ?? 2);
  const kos = arg => new Promise(r => { let h = ''; const p = spawn(process.execPath, [BU, ...arg], { stdio: ['ignore', 'ignore', 'pipe'], timeout: Number(a.saniye ?? 170) * 1000 }); p.stderr.on('data', d => { h += d; }); p.on('close', k => r(k === 0 ? null : (h.split('\n').find(s => /Error/.test(s)) ?? (k === null ? 'süre doldu' : 'çöktü')).slice(0, 200))); });
  let r;
  try {
    const { girdi, testten } = a.girdiler ? { girdi: oku(a.girdiler), testten: 0 } : await topla(yeni, gecici), gd = join(gecici, 'girdi.json'), t1 = Date.now(); writeFileSync(gd, JSON.stringify(girdi)); if (a.yaz) writeFileSync(a.yaz, JSON.stringify(girdi));
    let hata = await Promise.all(Array.from({ length: kac }, (_, i) => kos(['--isci', gd, join(gecici, i + '.json'), eski, yeni, String(i), String(kac)]))); hata = hata.filter(Boolean);
    const P = hata.length ? [] : Array.from({ length: kac }, (_, i) => JSON.parse(readFileSync(join(gecici, i + '.json'), 'utf8'))), farklar = P.flatMap(p => p.F), t2 = Date.now();
    if (!hata.length && !a.hizli) { writeFileSync(join(gecici, 'ayni.json'), JSON.stringify(P.flatMap(p => p.ayniler).sort((x, y) => x - y))); const h = await kos(['--disari', gd, join(gecici, 'd.json'), eski, yeni, join(gecici, 'ayni.json'), gecici]); if (h) hata.push('rapor katmanı: ' + h); else farklar.push(...JSON.parse(readFileSync(join(gecici, 'd.json'), 'utf8')).F); }
    r = karar({ farklar, girdi, aciklama: oku(a.aciklama), eskiAciklama: oku(a['eski-aciklama']), enAz: Number(a['en-az'] ?? 0), sayi: P.reduce((n, p) => n + p.sayi, 0) });
    if (hata.length) { r.kirmizi = true; r.metin = `❌ **Fark taraması koşmadı**: ${hata.join('; ')}\n`; }
    if (a.taslak) writeFileSync(a.taslak, JSON.stringify(r.turler.map(x => ({ tur: x.t, neden: x.a?.neden ?? '', en_cok: x.n })), null, 1) + '\n'); if (a.dokum) writeFileSync(a.dokum, JSON.stringify(farklar.map(f => ({ ...f, girdi: girdi[f.i] })), null, 1));
    r.metin += `  _Testlerden ${testten} girdi, türevlerle ${girdi.length}. Toplama ${Math.round((t1 - basla) / 1000)}, karşılaştırma ${Math.round((t2 - t1) / 1000)}, rapor ve sunucu ${Math.round((Date.now() - t2) / 1000)} sn._\n`;
  } finally { rmSync(gecici, { recursive: true, force: true }); }
  process.stdout.write(r.metin); if (a.ozet) appendFileSync(a.ozet, r.metin); return r.kirmizi ? 1 : 0;
}

const [ilk, ...kalan] = process.argv.slice(2);
if (ilk === '--isci') await isci(...kalan.slice(0, 4), Number(kalan[4]), Number(kalan[5]));
else if (ilk === '--disari') { await disari(kalan[0], kalan[1], [kalan[2], kalan[3]], JSON.parse(readFileSync(kalan[4], 'utf8')), kalan[5]); process.exit(0); }
else if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await ana(Object.fromEntries(process.argv.slice(2).reduce((l, x, i, b) => (x.startsWith('--') ? [...l, [x.slice(2), b[i + 1]?.startsWith('--') || b[i + 1] === undefined ? '1' : b[i + 1]]] : l), [])));
