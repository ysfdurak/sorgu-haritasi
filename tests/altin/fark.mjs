#!/usr/bin/env node
// Fark taraması: geniş bir girdi kümesi iki sürümde koşar, çıktının TAMAMI karşılaştırılır. Beklenen cevap gerekmez.
//   node tests/altin/fark.mjs --yeni . --eski ../ana [--aciklama fark-aciklama.json] [--eski-aciklama ../ana/…/fark-aciklama.json] [--ozet dosya]
//                             [--en-az 8000] [--parca 2] [--taslak dosya] [--saniye 170] [--dokum dosya]
// Davranış değiştiyse tür tür sayar. Her tür fark-aciklama.json'da { tur, sayi, ozet, neden } olarak yazılı değilse KIRMIZI; yazılıysa yeşil ama özette bir örnekle görünür.
// "sayi" ve "ozet" (değişen girdilerle farkların karması) açıklamayı o farka bağlar: fark sonradan değişirse açıklama düşer. Ana dalda da duran satır sayılmaz.
// Girdi sayısı ana dalın kendi kümesine göre %2'den çok azalırsa KIRMIZI.
// Biçim fark sayılmaz: boşluk, girinti, Markdown çizgisi, liste sırası, JSON alan sırası. Yeni eklenen sütun ve alan özette bilgi olarak yazılır.
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { excelOku, mcpAc } from './uyarlayici.mjs';

const BU = fileURLToPath(import.meta.url), BURASI = dirname(BU);
const tekil = l => [...new Set(l)].sort(), ad = x => String(x ?? '').normalize('NFC');
/** Satırı biçimden arındırır: Markdown imleri, boşluk ve bir satırdaki listenin sırası önemsizdir; süre ve tarih her koşuda değişir. */
const duzle = x => ad(x).replace(/\b[\d.,]+ ms\b/g, '').replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z\b/g, '').replace(/[*_`#>|]+/g, ' ').replace(/^[\s\-:]+$/, '').split(/[,;·]\s|\s[·←→]\s/).map(y => y.replace(/\s+/g, ' ').trim()).filter(Boolean).sort().join(' ¦ ');
/** Satırın yalnız sözcükleri: satır başı imi ve Markdown çizgisi dışında her şey, yazıldığı sırayla. */
const sozcuk = x => ad(x).replace(/\b[\d.,]+ ms\b/g, '').replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z\b/g, '').replace(/[*_`#>|]+/g, ' ').replace(/^[\s\-:]+$/, '').replace(/^\s*-\s/, '').split(/\s+/).filter(Boolean).join(' ');
/** Sıralı satırlar; "ham": aynı satırlar metindeki sırasıyla (satır bölme fark sayılmasın diye). */
export const satirlar = m => { const ham = String(m).split('\n').map(x => [duzle(x), sozcuk(x)]).filter(x => x[0]); return Object.assign(ham.map(x => x[0]).sort(), { ham }); };
const ozet = x => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 12);
/** Kısaltılmış ("…") metin, uzunluğu değişse de aynı başlıyorsa aynıdır. */
const ayni = (a, b) => { if (a === b) return true; if (typeof a !== 'string' || typeof b !== 'string' || !(a.includes('…') || b.includes('…'))) return false; const p = [a, b].map(x => x.split('…')[0]).sort((x, y) => x.length - y.length); return p[0].length > 20 && p[1].startsWith(p[0]); };
export const fark = (a, b) => { const y = [...b], e = []; for (const x of a) { const i = y.findIndex(z => ayni(x, z)); if (i < 0) e.push(x); else y.splice(i, 1); }
  // Kalan satırların sözcükleri aynı sırayla aynıysa yalnız satırlar başka yerden bölünmüştür
  if (e.length && y.length && a.ham && b.ham) { const kalan = (l, ham) => { const k = [...l], c = []; for (const [d, h] of ham) { const i = k.indexOf(d); if (i >= 0) { k.splice(i, 1); c.push(h); } } return k.length ? null : c.join(' '); }, p = kalan(e, a.ham), q = kalan(y, b.ham); if (p !== null && p === q) return [[], []]; }
  return [e, y]; };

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
  const [A, B] = s.map(y => y.c), ek = (tur, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur, eski: e.slice(0, 3).join(' ; ') || 'yok', yeni: y.slice(0, 3).join(' ; ') || 'yok', h: ozet([e, y]) }); };
  for (const k of Object.keys(A)) if (!['bulgu', 'bildirim'].includes(k)) ek(k, A[k], B[k]);
  const kural = tekil([...A.bulgu, ...B.bulgu].map(f => f.kural));
  for (const k of kural) {
    const [a, b] = [A, B].map(z => z.bulgu.filter(f => f.kural === k)), yaz = l => l.map(f => `satır ${f.satir} ${f.dz}`).join(', ') || 'yok';
    if (a.length !== b.length) { F.push({ tur: `bulgu ${b.length > a.length ? '+' : '−'} ${k}`, eski: yaz(a), yeni: yaz(b) }); continue; }
    ek(`bulgu düzeyi ${k}`, a.map(f => f.dz), b.map(f => f.dz)); ek(`bulgu satırı ${k}`, a.map(f => `ifade ${f.ifade} satır ${f.satir} ${f.dugum}`), b.map(f => `ifade ${f.ifade} satır ${f.satir} ${f.dugum}`));
    ek(`öneri ${k}`, a.map(f => `${f.f.params.fix?.to} ${f.f.params.fix?.safe}`), b.map(f => `${f.f.params.fix?.to} ${f.f.params.fix?.safe}`)); ek(`kontrol sorgusu ${k}`, a.map(f => String(f.f.params.check)), b.map(f => String(f.f.params.check)));
    for (const d of ['tr', 'en']) ek(`bulgu metni ${d.toUpperCase()} ${k}`, ...[[V[0], a], [V[1], b]].map(([v, l]) => l.map(f => { const m = v.i18n.findingText(f.f, d); return [m.title, m.why, m.fix].join(' | '); })));
  }
  for (const k of tekil([...A.bildirim, ...B.bildirim].map(i => i.kod))) { const [a, b] = [A, B].map(z => z.bildirim.filter(i => i.kod === k).map(i => `satır ${i.satir} ${i.metin}`)), [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur: `bildirim ${b.length > a.length ? '+' : b.length < a.length ? '−' : '≠'} ${k}`, eski: e.slice(0, 2).join(' ; ') || 'yok', yeni: y.slice(0, 2).join(' ; ') || 'yok', h: ozet([e, y]) }); }
  if (!F.length) { const [a, b] = V.map((v, i) => { try { return metinler(v, x, s[i].r); } catch (e) { return { hata: [String(e.message)] }; } }); for (const k of tekil([...Object.keys(a), ...Object.keys(b)])) if (a[k] && b[k]) ek(k, a[k], b[k]); else ek('hata', a.hata ?? [], b.hata ?? []); }
  return F;
}
/** Kullanıcının hiçbir ekranda, raporda ya da araç yanıtında görmediği alanlar. Buraya yazılmayan her alan karşılaştırılır; görünen bir alan eklenmez. */
export const GORUNMEZ = {
  ms: 'süre, her koşuda değişir', analyzeMs: 'süre', date: 'koşu zamanı',
  s: 'metindeki başlangıç konumu; satır numarası ayrı alanda karşılaştırılır', end: 'metindeki bitiş konumu', at: 'metindeki konum', src: 'metindeki konum', i: 'dizideki sıra',
  id: 'iç kimlik (f0)', node: 'iç kimlik (s0:table:2)', nodes: 'iç kimlik listesi',
  res: 'çözümleme ağacı; insanca karşılığı asil() ile karşılaştırılır', old: 'sürüm farkında eski sorgunun çözümleme ağacı; asil() ile karşılaştırılır', new: 'yeni sorgunun çözümleme ağacı; asil() ile karşılaştırılır'
};
/** Sonuç nesnesi → "yol=değer" satırları. Görünmeyen alan dışarıda; döngü ve çok derin dal kesilir. */
export function temizle(p, on = '', yol = []) {
  if (p === null || typeof p !== 'object') return typeof p === 'function' ? [] : [`${on}=${ad(p)}`];
  if (yol.includes(p) || yol.length > 9) return [`${on}=…`];
  const y2 = [...yol, p]; if (p instanceof Map) p = Object.fromEntries(p); else if (p instanceof Set) p = [...p];
  if (Array.isArray(p)) return p.map(y => `${on}[${temizle(y, '', y2).sort().join('&')}]`);
  return Object.entries(p).filter(([k]) => !(k in GORUNMEZ)).flatMap(([k, y]) => temizle(y, on ? `${on}.${k}` : k, y2));
}
/** Klasör sonucu: dosyalar, tablolar, metrikler, Power BI, etki; aynıysa Markdown ve Excel hücreleri. */
function projeKiyasla(V, x, ince = true) {
  const F = [], P = V.map(v => { try { return v.project.runProject(x.dosyalar.map(f => ({ ...f })), { dialect: x.lehce, schema: x.sema, config: x.ayar }); } catch (e) { return { hata: String(e.message).slice(0, 80) }; } });
  const ek = (tur, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ tur, eski: e.slice(0, 2).join(' ; ').slice(0, 300) || 'yok', yeni: y.slice(0, 2).join(' ; ').slice(0, 300) || 'yok', h: ozet([e, y]) }); };
  if (P[0].hata || P[1].hata) { if (P[0].hata !== P[1].hata) F.push({ tur: 'klasör hatası', eski: P[0].hata ?? 'sonuç', yeni: P[1].hata ?? 'sonuç' }); return F; }
  if (ince) {
    const ortak = Object.keys(P[0]).filter(k => k in P[1] && !(k in GORUNMEZ)); for (const k of ortak) ek('klasör: ' + k, temizle(P[0][k]), temizle(P[1][k]));
    for (const t of P[0].tables.slice(0, 12)) ek('klasör: tablo etkisi', ...P.map((p, i) => temizle(V[i].project.impactOf(p, t.name))));
    ek('klasör: değişen dosya etkisi', ...P.map((p, i) => satirlar(['tr', 'en'].map(d => V[i].project.changeImpactMarkdown(p, V[i].project.changeImpact(p, p.files.slice(0, 3).map(f => f.name)), d)).join('\n'))));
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
  const [e, y] = fark(temizle(D[0]), temizle(D[1])); if (e.length || y.length) F.push({ tur: 'sürüm farkı', eski: e.slice(0, 2).join(' ; ').slice(0, 200) || 'yok', yeni: y.slice(0, 2).join(' ; ').slice(0, 200) || 'yok', h: ozet([e, y]) });
  else if (!D[0].hata) for (const d of ['tr', 'en']) { const [a, b] = fark(...D.map((z, i) => [V[i].i18n.diffSummary(z, d), ...z.statements.flatMap(s => s.changes.map(c => V[i].i18n.diffText(c, d)))])); if (a.length || b.length) F.push({ tur: 'sürüm farkı metni ' + d.toUpperCase(), eski: a[0] ?? 'yok', yeni: b[0] ?? 'yok', h: ozet([a, b]) }); }
  for (const sql of [x.eski, x.sql]) for (const f of kiyasla(V, { ...x, sql, turev: 'sürüm çifti' })) F.push(f);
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
  const G = JSON.parse(readFileSync(girdi, 'utf8')), F = [], sec = ayniler.map(i => ({ i, ...G[i] })), ek = (tur, i, a, b) => { const [e, y] = fark(a, b); if (e.length || y.length) F.push({ i, tur, eski: (e[0] ?? 'yok').slice(0, 300), yeni: (y[0] ?? 'yok').slice(0, 300), h: ozet([e, y]) }); };
  const yer = m => String(m).replaceAll(gecici, '').replace(/\bo[01](?=-\w+\.)/g, 'o'); // geçici klasörün adı her koşuda değişir
  const kume = {}; for (const x of sec) if (!/\bCREATE\s[^;]*\bTABLE\b/i.test(x.sql)) (kume[x.lehce] ??= []).push(x);
  const V = [await yukle(kokler[0]), await yukle(kokler[1])]; let n = 0;
  for (const l of Object.values(kume)) for (let j = 0; j < l.length; j += 400) { const p = l.slice(j, j + 400); n++; for (const f of projeKiyasla(V, { dosyalar: p.map(x => ({ name: `s${ozet(x.sql)}.sql`, sql: x.sql })), lehce: p[0].lehce, sema: '', ayar: null })) F.push({ i: p[0].i, ...f }); }
  // Komut satırı: aynı klasör, iki dil, dört eşik; JSON ayrıştırılır, Markdown ve Excel okunur
  const dal = Object.entries(kume).filter(([d]) => d !== 'auto').map(([d, l], k) => [d, l.filter((_, z) => z % Math.ceil(l.length / 60) === 0), ['yok', 'yuksek', 'orta', 'bilgi'][k % 4], k % 2 ? 'en' : 'tr']);
  // Dalların yarısı eski bir temelle koşar: eğilim satırı, yeni ve giderilen bulgu sayısı da görülsün
  const temel = join(gecici, 'temel.json'); writeFileSync(temel, JSON.stringify({ date: '2026-01-01T00:00:00.000Z', totals: { high: 3, mid: 1, info: 2 }, score: 41, findings: [{ key: 'zq.sql|yok|{}', file: 'zq.sql', line: 1, sev: 'high', rule: 'yok', title: 'zq' }] }));
  await Promise.all(dal.map(async ([d, l, esik, dil], k0) => {
    const k = join(gecici, 'k-' + d); mkdirSync(k, { recursive: true }); for (const x of l) writeFileSync(join(k, `s${ozet(x.sql)}.sql`), x.sql);
    const c = await Promise.all(kokler.map((kok, s) => new Promise(r => { const o = join(gecici, `o${s}-${d}`); let c = ''; const p = spawn(process.execPath, [join(kok, 'mcp', 'cli.mjs'), k, '--diyalekt', d, '--esik', esik, '--dil', dil, '--json', o + '.json', '--md', o + '.md', '--xlsx', o + '.xlsx', ...([1, 2].includes(k0 % 4) ? ['--temel', temel] : [])], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GITHUB_ACTIONS: '', NODE_OPTIONS: '' } }); p.stdout.on('data', y => { c += y; }); p.on('close', kod => r({ kod, c, o })); })));
    const i = l[0].i; ek('komut satırı: çıkış kodu', i, [`${c[0].kod}`], [`${c[1].kod}`]); ek('komut satırı: ekran', i, ...c.map(x => satirlar(yer(x.c))));
    const J = c.map(x => { try { const j = JSON.parse(readFileSync(x.o + '.json', 'utf8')); delete j.date; return j; } catch { return { yok: true }; } }); for (const a of Object.keys(J[0])) if (a !== 'findings') ek(`komut satırı: JSON ${a}`, i, temizle(J[0][a]), temizle(J[1][a])); ek('komut satırı: JSON findings', i, ...J.map(j => temizle(j.findings)));
    ek('komut satırı: Markdown', i, ...c.map(x => (existsSync(x.o + '.md') ? satirlar(readFileSync(x.o + '.md', 'utf8')) : ['yok']))); const E = c.map(x => (existsSync(x.o + '.xlsx') ? excelOku(readFileSync(x.o + '.xlsx')) : {})); excelFark((t, a, b) => ek('komut satırı: ' + t, i, a, b), dil.toUpperCase(), ...E);
  }));
  // MCP: iki sunucuya aynı çağrılar; parametreler girdiden girdiye değişir
  const S = kokler.map((kok, s) => { const g = join(gecici, 'mcp'); mkdirSync(g, { recursive: true }); return { kok, gecici: g, s }; }), cag = await Promise.all(S.map(v => mcpAc(v)));
  const iste = async (x, arac, arg) => { const c = await Promise.all(cag.map(f => f(arac, arg))); ek(`MCP ${arac}: hata`, x.i, ...c.map(y => [`${y.hata}`])); ek(`MCP ${arac}`, x.i, ...c.map(y => satirlar(yer(y.metin)))); };
  for (const [z, x] of sec.filter((_, k) => k % Math.max(1, Math.floor(sec.length / 330)) === 0).entries()) {
    const o = { sql: x.sql, ...(x.lehce === 'auto' ? {} : { diyalekt: x.lehce }), ...(z % 3 === 1 ? { dil: 'en' } : {}) }; let r; try { r = V[0].core.run(x.sql, { dialect: x.lehce }); } catch { continue; }
    await iste(x, 'sorgu_haritasi', o); await iste(x, 'riskleri_listele', { ...o, ...(z % 4 ? { en_az: ['high', 'mid', 'info'][z % 4 - 1] } : {}), ...(z % 5 === 0 ? { ifade: 1 } : {}) });
    const kay = [...r.nodes.values()].filter(t => t.kind === 'table').flatMap(t => t.order.map(k => `${t.name}.${r.cols.get(k).name}`))[z % 3]; if (kay) await iste(x, 'sutun_kokeni', { ...o, sutun: kay, yon: 'asagi' });
    const st = r.statements.find(s => s.result), son = st && V[0].core.outputsOf(r, st.index)[0]?.name; if (son && z % 2) await iste(x, 'sutun_kokeni', { ...o, sutun: son }); if (r.findings.some(f => f.params.fix)) await iste(x, 'duzeltilmis_sql', o);
    if (z % 6 === 0) await iste(x, 'surum_karsilastir', { ...o, eski_sql: x.sql.replace(/=/, '<>') });
  }
  const pr = G.map((x, i) => ({ i, ...x })).filter(x => x.tur === 'proje').slice(0, 60);
  for (const [z, x] of pr.entries()) {
    const k = join(gecici, 'mcp', 'p' + ozet(x.dosyalar)); try { for (const f of x.dosyalar) { const y = join(k, f.name.replace(/[^\w./ ığüşöçİĞÜŞÖÇ-]/g, '_')); if (/\.(pbix|pbit)$/i.test(y)) continue; mkdirSync(dirname(y), { recursive: true }); writeFileSync(y, f.sql); } if (x.ayar) writeFileSync(join(k, '.sorgu-haritasi.json'), typeof x.ayar === 'string' ? x.ayar : JSON.stringify(x.ayar)); } catch { continue; }
    if (!existsSync(k)) continue; const o = { klasor: k, ...(x.lehce === 'auto' ? {} : { diyalekt: x.lehce }), ...(z % 2 ? { dil: 'en' } : {}) }; let p; try { p = V[0].project.runProject(x.dosyalar, { dialect: x.lehce, schema: x.sema }); } catch { continue; }
    await iste(x, 'proje_tara', { ...o, ...(z % 3 ? {} : { degisen: [x.dosyalar[0].name] }) }); if (p.tables[0]) await iste(x, 'tablo_etkisi', { ...o, tablo: p.tables[z % p.tables.length].name }); if (p.powerbi.length) { await iste(x, 'powerbi_etkisi', o); const m = p.powerbi[0].measures[0]; if (m) await iste(x, 'powerbi_etkisi', { ...o, oge: `${m.table}[${m.name}]` }); }
  }
  for (const d of ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'snowflake', 'databricks', 'sqlite']) await iste({ i: 0 }, 'sema_sorgusu', { diyalekt: d });
  for (const v of S) v.kapat(); writeFileSync(cikti, JSON.stringify({ F }));
}

// ---------------------------------------------------------------- karar
const kisa = (x, n = 90) => { x = String(x).replace(/\s+/g, ' '); return x.length > n ? x.slice(0, n - 1) + '…' : x; };
const ONCE = [/^hata|^klasör hatası/, /^bulgu [+−]/, /^(tablolar|köken|birleşim|ifadeler|bulgu (düzeyi|satırı)|öneri|bildirim [+−≠])/, /^(?!.*(metni|cümlesi|belgesi|raporu|Excel))/], onem = t => { const i = ONCE.findIndex(r => r.test(t)); return i < 0 ? ONCE.length : i; };
const anahtar = g => (g ? ozet([g.tur, g.lehce, g.sema, g.eski, g.sql, g.dosyalar, g.ayar]) : '');
/** Farkları türe toplar, açıklamayla eşler. Açıklama: { tur, sayi, ozet, neden }. kume: { ana, pr } ana dalın ve PR'ın girdi sayıları (tür tür); degisen: değişen denetim dosyaları. */
export function karar({ farklar, girdi, aciklama = [], eskiAciklama = [], enAz = 0, sayi, kume = null, degisen: dosya = [], uyari = [] }) {
  const eski = new Set(eskiAciklama.map(x => JSON.stringify(x))), gecerli = aciklama.filter(x => !eski.has(JSON.stringify(x))), tur = new Map(), satir = [], neden = [];
  for (const f of farklar) { if (!tur.has(f.tur)) tur.set(f.tur, []); tur.get(f.tur).push(f); }
  const kisaSql = f => { const g = girdi[f.i] ?? {}; return (g.turev ? 1e6 : 0) + String(g.sql ?? '').length; };
  const L = [...tur].map(([t, l]) => {
    const n = new Set(l.map(f => f.i)).size, oz = ozet(l.map(f => anahtar(girdi[f.i]) + (f.h ?? ozet([f.eski, f.yeni]))).sort()), a = gecerli.find(x => x.tur === t), sorun = !a ? 'açıklanmamış' : (String(a.neden ?? '').match(/[\p{L}\p{N}]{2,}/gu) ?? []).length < 3 ? 'neden en az üç sözcük olmalı' : a.sayi !== n ? `açıklama yazıldığında ${a.sayi ?? 'sayısız'} girdiydi` : a.ozet !== oz ? 'sayı aynı ama farkın içeriği açıklamadan sonra değişti' : '';
    return { t, n, oz, a, sorun, ornek: [...l].sort((x, y) => kisaSql(x) - kisaSql(y)) };
  }).sort((x, y) => onem(x.t) - onem(y.t) || y.n - x.n);
  if (!sayi) neden.push('hiç girdi koşmadı'); else if (sayi < enAz) neden.push(`yalnız ${sayi} girdi koştu (en az ${enAz})`);
  if (kume) for (const k of Object.keys(kume.ana)) if ((kume.pr[k] ?? 0) < kume.ana[k] * 0.98) neden.push(`GİRDİ AZALDI, ${k}: ana dalda ${kume.ana[k]}, bu PR'da ${kume.pr[k] ?? 0}`);
  neden.push(...uyari);
  const acik = L.filter(x => x.sorun), yazili = L.filter(x => !x.sorun), degisen = new Set(farklar.map(f => f.i)).size;
  if (acik.length) neden.push(`${acik.length} tür davranış değişikliği açıklanmamış`);
  satir.push(neden.length ? `❌ **Fark taraması kırmızı** (${sayi} girdi, ${degisen} girdide fark): ${neden.join('; ')}.${acik.length ? ' Bilerek yapıldıysa taslağı (`--taslak`; işin eki) alın, örneklere bakıp her türün nedenini yazın.' : ''}` : L.length ? `✅ Fark taraması: ${sayi} girdinin ${degisen} tanesinde davranış değişti, hepsi açıklanmış.` : `✅ Fark taraması: ${sayi} girdide davranış aynı.`);
  if (dosya.length) satir.push('', `## ⚠️ DENETİMİN KENDİSİ DEĞİŞTİ: ${dosya.join(', ')}`, `Girdi kümesini ya da karşılaştırmayı bu dosyalar belirler; okuyan bakmalı.${kume ? ` Girdi: ${Object.keys(kume.ana).map(k => `${k} ${kume.ana[k]} → ${kume.pr[k] ?? 0}`).join(', ')}.` : ''}`, '');
  const ornek = (x, f) => { const g = girdi[f.i] ?? {}; return `  - \`${kisa(g.sql ?? (g.dosyalar ?? []).map(y => y.name).join(', '), 110).replace(/`/g, "'")}\` (${g.lehce}${g.turev ? ', ' + g.turev : ''}): eski ${kisa(f.eski)} → **yeni ${kisa(f.yeni)}**`; };
  acik.forEach((x, i) => { satir.push(`- **${x.t}**: ${x.n} girdide değişti (${x.sorun})`, ...x.ornek.slice(0, i < 5 ? 2 : 1).map(f => ornek(x, f))); });
  for (const x of yazili) satir.push(`- ⚠️ DAVRANIŞ DEĞİŞTİ, ${x.t}: ${x.n} girdi. ${kisa(x.a.neden, 160)}`, ornek(x, x.ornek[0]));
  const bos = gecerli.filter(x => !tur.has(x.tur)); if (bos.length) satir.push(`- Karşılığı olmayan açıklama, silin: ${bos.map(x => x.tur).join(', ')}`);
  return { kirmizi: neden.length > 0, metin: satir.join('\n') + '\n', turler: L };
}

/** Girdiler: birim testlerin çekirdeğe verdiği her şey, altın sorular ve hepsinin türevleri. */
async function topla(kok, gecici, altin = BURASI) {
  const d = mkdtempSync(join(gecici, 'topla-')), { turevler } = await import(pathToFileURL(join(altin, 'fark-turev.mjs')).href), kanca = pathToFileURL(join(altin, 'fark-topla.mjs')).href, testler = readdirSync(join(kok, 'tests')).filter(x => x.endsWith('.test.mjs')).map(x => join(kok, 'tests', x));
  await new Promise(r => spawn(process.execPath, ['--import', pathToFileURL(join(kok, 'tests', '_ortak.mjs')).href, '--test', ...testler], { cwd: join(kok, 'mcp'), stdio: 'ignore', env: { ...process.env, ALTIN_TOPLA: d, NODE_OPTIONS: `--import ${kanca}` } }).on('close', r));
  const var_ = new Set(), G = { sql: [], proje: [], fark: [] };
  const ekle = x => { const k = JSON.stringify(x); if (!var_.has(k)) { var_.add(k); G[x.tur].push(x); } };
  const uyari = []; for (const f of readdirSync(d).filter(f => f.endsWith('.uyari'))) uyari.push(...readFileSync(join(d, f), 'utf8').split('\n').filter(Boolean));
  for (const f of readdirSync(d).filter(f => f.endsWith('.jsonl')).sort()) for (const l of readFileSync(join(d, f), 'utf8').split('\n')) if (l) ekle(JSON.parse(l));
  const testten = G.sql.length + G.proje.length + G.fark.length;
  for (const s of JSON.parse(readFileSync(join(altin, 'altin.json'), 'utf8')).sorular) { const g = s.girdi, o = { lehce: g.lehce || 'auto', sema: g.sema ?? '' }; if (s.tur === 'sql' && !g.tekrar && !g.uzat) ekle({ tur: 'sql', sql: g.sql, ...o }); else if (s.tur === 'fark') ekle({ tur: 'fark', eski: g.eski, sql: g.sql, ...o }); else if (g.dosyalar) ekle({ tur: 'proje', dosyalar: Object.entries(g.dosyalar).map(([name, sql]) => ({ name, sql })), ...o, ayar: g.dosyalar['.sorgu-haritasi.json'] ?? null }); else if (g.arg?.sql) ekle({ tur: 'sql', sql: g.arg.sql, lehce: g.arg.diyalekt ?? 'auto', sema: g.arg.sema ?? '' }); }
  for (const l of Object.values(G)) l.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)); // testlerin koşma sırası sonucu değiştirmez
  const T = turevler(G.sql); return { testten, uyari: tekil(uyari), sayilar: { testlerden: testten, sorgu: T.length, klasör: G.proje.length, 'sürüm çifti': G.fark.length }, girdi: [...T, ...G.proje, ...G.fark] };
}
async function ana(a) {
  const basla = Date.now(), gecici = mkdtempSync(join(tmpdir(), 'fark-')), oku = f => (f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []), yeni = resolve(a.yeni), eski = resolve(a.eski), kac = Number(a.parca ?? 2);
  const kos = arg => new Promise(r => { let h = ''; const p = spawn(process.execPath, [BU, ...arg], { stdio: ['ignore', 'ignore', 'pipe'], timeout: Number(a.saniye ?? 170) * 1000 }); p.stderr.on('data', d => { h += d; }); p.on('close', k => r(k === 0 ? null : (h.split('\n').find(s => /Error/.test(s)) ?? (k === null ? 'süre doldu' : 'çöktü')).slice(0, 200))); });
  let r;
  try {
    const anaAltin = join(eski, 'tests', 'altin'), anaVar = existsSync(join(anaAltin, 'fark-turev.mjs'));
    const [{ girdi, testten, uyari = [], sayilar }, ana_] = a.girdiler ? [{ girdi: oku(a.girdiler), testten: 0 }] : await Promise.all([topla(yeni, gecici), topla(eski, gecici, anaVar ? anaAltin : BURASI)]);
    const oku2 = f => (existsSync(f) ? readFileSync(f, 'utf8') : ''), degisen = a.girdiler || !anaVar ? [] : ['altin.json', 'fark-topla.mjs', 'fark-turev.mjs', 'fark.mjs', 'uyarlayici.mjs'].filter(f => oku2(join(anaAltin, f)) !== oku2(join(yeni, 'tests', 'altin', f))), gd = join(gecici, 'girdi.json'), t1 = Date.now(); writeFileSync(gd, JSON.stringify(girdi)); if (a.yaz) writeFileSync(a.yaz, JSON.stringify(girdi));
    let hata = await Promise.all(Array.from({ length: kac }, (_, i) => kos(['--isci', gd, join(gecici, i + '.json'), eski, yeni, String(i), String(kac)]))); hata = hata.filter(Boolean);
    const P = hata.length ? [] : Array.from({ length: kac }, (_, i) => JSON.parse(readFileSync(join(gecici, i + '.json'), 'utf8'))), farklar = P.flatMap(p => p.F), t2 = Date.now();
    if (!hata.length && !a.hizli) { writeFileSync(join(gecici, 'ayni.json'), JSON.stringify(P.flatMap(p => p.ayniler).sort((x, y) => x - y))); const h = await kos(['--disari', gd, join(gecici, 'd.json'), eski, yeni, join(gecici, 'ayni.json'), gecici]); if (h) hata.push('rapor katmanı: ' + h); else farklar.push(...JSON.parse(readFileSync(join(gecici, 'd.json'), 'utf8')).F); }
    r = karar({ farklar, girdi, aciklama: oku(a.aciklama), eskiAciklama: oku(a['eski-aciklama']), enAz: Number(a['en-az'] ?? 0), sayi: P.reduce((n, p) => n + p.sayi, 0), kume: ana_ ? { ana: ana_.sayilar, pr: sayilar } : null, degisen, uyari });
    if (hata.length) { r.kirmizi = true; r.metin = `❌ **Fark taraması koşmadı**: ${hata.join('; ')}\n`; }
    // Bağı kopan açıklamanın nedeni boş gelir, eskisi yanında durur: farka bakılıp yeniden yazılır
    if (a.taslak) writeFileSync(a.taslak, JSON.stringify(r.turler.map(x => ({ tur: x.t, sayi: x.n, ozet: x.oz, neden: x.sorun ? '' : x.a.neden, ...(x.sorun && x.a?.neden ? { eski_neden: x.a.neden } : {}) })), null, 1) + '\n'); if (a.dokum) writeFileSync(a.dokum, JSON.stringify(farklar.map(f => ({ ...f, girdi: girdi[f.i] })), null, 1));
    r.metin += `  _Testlerden ${testten} girdi, türevlerle ${girdi.length}. Toplama ${Math.round((t1 - basla) / 1000)}, karşılaştırma ${Math.round((t2 - t1) / 1000)}, rapor ve sunucu ${Math.round((Date.now() - t2) / 1000)} sn._\n`;
  } finally { rmSync(gecici, { recursive: true, force: true }); }
  process.stdout.write(r.metin); if (a.ozet) appendFileSync(a.ozet, r.metin); return r.kirmizi ? 1 : 0;
}

const [ilk, ...kalan] = process.argv.slice(2);
if (ilk === '--isci') await isci(...kalan.slice(0, 4), Number(kalan[4]), Number(kalan[5]));
else if (ilk === '--disari') { await disari(kalan[0], kalan[1], [kalan[2], kalan[3]], JSON.parse(readFileSync(kalan[4], 'utf8')), kalan[5]); process.exit(0); }
else if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await ana(Object.fromEntries(process.argv.slice(2).reduce((l, x, i, b) => (x.startsWith('--') ? [...l, [x.slice(2), b[i + 1]?.startsWith('--') || b[i + 1] === undefined ? '1' : b[i + 1]]] : l), [])));
