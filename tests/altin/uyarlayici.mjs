// "Bir soruyu koştur" uyarlayıcısı: bu projeye özgü tek JavaScript parçası; karşılaştırma ve karar yaris.mjs'te.
// yukle(kök) → sürüm · kostur(sürüm, soru) → { gorunum: { ad: sonuç }, uyari } ya da { hata }.
// Görünümler: ekranın kullandığı hesap, MCP sunucusunun yazdığı metin (gerçek süreç), proje taraması, komut satırının JSON'u (gerçek süreç),
// Excel ve Markdown raporu (Türkçe, İngilizce). Uyarlayıcı yalnız okur ve biçimi eşitler (küçük harf, tırnaksız ad); sonucu düzeltmez.
// Yayındaki sürümde henüz olmayan işlev `?.` ile çağrılır; yoksa o sürüm bütün soruyu koşamaz.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { bolumler, tekBicim, arindir } from './anlam.mjs';

const kucuk = x => String(x ?? '').toLowerCase().normalize('NFC').replace(/i̇/g, 'i').replace(/[`"[\]]/g, '').replace(/\s+/g, ' ').trim();
const tekil = l => [...new Set(l)].sort();
const bosluk = x => x.toLowerCase().normalize('NFC').split(/\s+/).filter(Boolean).join(' ');
/** Yazılı çıktının bölümü, başlığıyla: { maddeler, tablo, yazi }. Metin yalnız anlam.mjs'ten geçerek okunur. */
const bolum = (B, bas) => B.find(b => bas.test(b.baslik)) ?? { baslik: '', maddeler: [], tablo: [], kod: '', yazi: '' };
const DUZEYLI = /^(Yüksek|Orta|Bilgi|High|Medium|Info|Note) (?:\d+\. ifade |statement \d+ )?(?:satır|line) (\d+)(?!\d)/;
const bulguYeri = B => B.flatMap(b => b.maddeler).map(x => DUZEYLI.exec(x)).filter(Boolean).map(m => `satır ${m[2]} ${DUZEY[m[1].toLowerCase()]}`).sort();
const kokenOku = (B, no) => Object.fromEntries(bolum(B, /^(Çıktı sütunları|Output columns)/).maddeler.map(x => /^(.+?) \([^()]*\) ← (.*)$/.exec(x)).filter(Boolean).map(m => [`${no}.${kucuk(m[1])}`, kaynaklar(m[2])]));
// Kaynakların kullanıcının dilindeki karşılığı → tek ad. Bulgu düzeyi raporlarda sözcükle yazılır.
const DUZEY = { yüksek: 'high', orta: 'mid', bilgi: 'info', high: 'high', medium: 'mid', info: 'info', note: 'info' };

export async function yukle(kok) {
  const al = yol => import(pathToFileURL(join(kok, 'web', 'js', yol)).href);
  const [core, score, project, xlsx, i18n, pbiusage, readers, docgen, config] = await Promise.all(['core.js', 'score.js', 'project.js', 'xlsx.js', 'i18n.js', 'pbiusage.js', 'readers.js', 'docgen.js', 'config.js'].map(al));
  await pbiusage.ortakYukle?.();
  const v = { kok, core, score, project, xlsx, i18n, readers, docgen, config, komut: new Map(), gecici: mkdtempSync(join(tmpdir(), 'altin-')) };
  process.on('exit', () => { v.kapat?.(); rmSync(v.gecici, { recursive: true, force: true }); });
  // Komut satırı soru başına değil lehçe başına bir kez açılır; bunun için yarış sürecinin soru dosyası (dördüncü seçenek) baştan okunur
  if (process.argv[2] === '--isci') await hazirla(v, JSON.parse(readFileSync(process.argv[5], 'utf8')).sorular);
  return v;
}

/** Ad kullanılan kaynaklar: CTE ve alt sorgu değil, gerçek tablolar. */
function hesap(v, g) {
  const r = v.core.run(g.sql, { dialect: g.lehce, schema: g.sema ?? '', ...(g.ayar ? { config: v.config.parseConfig(JSON.stringify(g.ayar)) } : {}) }), dugum = [...r.nodes.values()];
  const ad = (...k) => tekil(dugum.filter(n => k.includes(n.kind) && !(n.kind === 'table' && n.fromStmt != null)).map(n => kucuk(n.name)));
  // Birleşim: haritadaki bağın türü, bağlanan kaynak ve koşulu. FROM ile gelen ilk kaynak ve WHERE'deki alt sorgu birleşim değildir.
  const birlesim = r.edges.flatMap(e => e.labels.map((l, i) => [l, e, i])).filter(([l]) => /JOIN/.test(l)).map(([l, e]) => {
    const n = r.nodes.get(e.from), kosul = e.conds.map(kucuk);
    return { l, ad: n.kind === 'derived' ? `(${kucuk(n.name)})` : kucuk(n.name), kosul };
  });
  const koken = {}, sutunlar = [];
  let sira = 0;
  for (const s of r.statements) {
    if (!s.result) continue;
    sira++;
    for (const o of v.core.outputsOf(r, s.index)) { koken[`${sira}.${kucuk(o.name)}`] = tekil(o.sources.filter(x => !x.rows && x.column).map(x => `${kucuk(x.table)}.${kucuk(x.column)}`)).join(', '); sutunlar.push(kucuk(o.name)); }
  }
  const okunamayan = r.issues.some(i => v.score.COUNTED_ISSUES.has(i.code) && !['unresolved', 'unknownAlias'].includes(i.code));
  const ozet = dil => Number((dil === 'tr' ? /(\d+) sütun/ : /(\d+) columns?/).exec(v.docgen.summaryText(r, 0, dil))?.[1]);
  return { r, okunamayan, sonuc: { sutun_sayisi: ozet('tr') === ozet('en') ? ozet('tr') : `Türkçe ${ozet('tr')}, İngilizce ${ozet('en')}`, oneri: Object.fromEntries(r.findings.filter(f => f.params.fix).map(f => [f.rule, bosluk(f.params.fix.to)])), kontrol: Object.fromEntries(r.findings.filter(f => f.params.check).map(f => [f.rule, bosluk(f.params.check)])), ...yapi(v, r), cozulemeyen: tekil(r.issues.filter(i => ['unresolved', 'unknownAlias'].includes(i.code)).map(i => kucuk(i.text))), hedef_cumlede: cumledeHedef(v, r), ozet_tablo: Number(/(\d+) (?:tablodan|tables?)/.exec(ozet('tr') === undefined ? '' : v.docgen.summaryText(r, 0, 'tr'))?.[1] ?? NaN) || 0, temiz: temizCumle(v.docgen.riskText(r, null, 'tr'), v.docgen.riskText(r, null, 'en')), okunan: ad('table'), yazilan: ad('target', 'view'), cte: ad('cte'), birlesim: birlesimYaz(birlesim), koken, sutunlar: tekil(sutunlar), bulgu: r.findings.map(f => `${f.rule} satır ${f.line} ${f.sev}`).sort(),
    puan: v.score.fileScore(r), okunamayan, ifade: r.stats.filter(s => s.mappable).length } };
}

/** Aynı kaynağa iki kez bağlanan bağda koşullar yan yana gelir; her koşul kendi birleşimiyle yazılır. */
/** Ekranın gösterdiği öteki alanlar: ifadeler, sütun türü, koşulda kullanım, açıklama, güvenli öneri, susturulan bulgu. */
function yapi(v, r) {
  const turu = {}, sayilan = {}, st = r.stats[0]; let n = 0;
  for (const s of r.statements) if (s.result) { n++; for (const o of v.core.outputsOf(r, s.index)) { turu[`${n}.${kucuk(o.name)}`] = o.kind; sayilan[`${n}.${kucuk(o.name)}`] = tekil(o.sources.filter(x => x.rows).map(x => kucuk(x.table))).join(', '); } }
  const ad = k => { const c = r.cols.get(k), d = c && r.nodes.get(c.node); return c ? `${kucuk(d?.name)}.${kucuk(c.name)}` : '?'; };
  return { lehce: r.dialect, sutun_turu: turu, satir_sayimi: sayilan, ifade_turu: r.statements.map(s => s.kind), ifade_satiri: r.statements.map(s => s.line), sayac: st ? `${st.tables} tablo, ${st.ctes} CTE, ${st.subs} alt sorgu` : '', kosulda: tekil(r.condUses.flatMap(u => (u.keys ?? [u.key]).map(k => `${u.role} ${ad(k)}`))),
    aciklamalar: Object.fromEntries(Object.entries(r.descriptions ?? {}).map(([k, x]) => [kucuk(k), x.text])), guvenli: Object.fromEntries(r.findings.filter(f => f.params.fix).map(f => [f.rule, Boolean(f.params.fix.safe)])), susturulan: (r.suppressed ?? []).length, oneri_sayisi: r.findings.filter(f => f.params.fix).length };
}
/** Yazan ifadenin iki dildeki özet cümlesi hedef tabloyu adıyla söylüyor mu (takma adla değil). */
function cumledeHedef(v, r) {
  const l = r.statements.flatMap((s, i) => { const h = kucuk(s.target ?? ''); return h ? ['tr', 'en'].map(d => { const c = kucuk(v.docgen.summaryText(r, i, d)); return [h, c]; }) : []; });
  return tekil(l.map(([h, c]) => (` ${c} `.replace(/[.,;:]? /g, ' ').includes(` ${h} `) ? h : 'yok: ' + c.slice(0, 60))));
}
const YOK_TR = /risk (çıkmadı|bulunmadı|yok)/i, YOK_EN = /\b(no|not any) (rule-based )?(risks?|findings?)/i;
/** "Risk yok" cümlesi: iki dil aynı şeyi söylemeli. */
function temizCumle(tr, en) { const a = YOK_TR.test(tr) && !/okunan kısımda/i.test(tr), b = YOK_EN.test(en) && !/part that was read/i.test(en); return a === b ? a : `Türkçe ${a}, İngilizce ${b}`; }
/** Bulgunun açıklaması (başlık, neden, öneri) iddiayı söylüyor, tersini söylemiyor ve girdide istenen adları anıyor mu (soz.json). */
const SOZ = JSON.parse(readFileSync(new URL('./soz.json', import.meta.url), 'utf8'));
function aciklama(v, r, dil, adlar = {}) {
  const o = {};
  for (const f of r.findings) {
    const x = v.i18n.findingText(f, dil), m = `${x.title}\n${x.why}\n${x.fix}`, k = SOZ[f.rule]; if (!k) continue;
    const [var_, yok] = dil === 'tr' ? k : k.slice(2), neden = k[4][dil === 'tr' ? 0 : 1], eksik = (new RegExp(neden, 'i').test(x.why) ? [] : ['neden: ' + neden]).concat(var_.filter(y => !new RegExp(y, 'i').test(m))).concat((adlar[f.rule] ?? []).filter(y => !m.toLowerCase().includes(y))), ters = yok.filter(y => new RegExp(y, 'i').test(m));
    if (o[f.rule] === undefined || o[f.rule] === 'uygun') o[f.rule] = eksik.length ? 'söylemiyor: ' + eksik[0] : ters.length ? 'tersini söylüyor: ' + ters[0] : 'uygun';
  }
  return o;
}

function birlesimYaz(l) {
  l = l.map(x => ({ ...x, l: x.l.replace(/^\d+\. dal (· )?/, '') })); // UNION kolunun numarası sorulmaz: tür, tablo ve koşul sorulur
  const gorulen = new Map();
  return l.map(({ l: tur, ad, kosul }) => { const i = gorulen.get(ad) ?? 0; gorulen.set(ad, i + 1); return `${tur} ${ad}${kosul[i] ? ` ON ${kosul[i]}` : ''}`; }).sort();
}

/** "okunan_icerir" ve "okunan_sayisi": tam liste tartışmalıysa yalnız kesin olan sorulur. */
function ekAlan(sonuc, soru) {
  const b = soru.beklenen;
  if (b.okunan_icerir && sonuc.okunan) sonuc.okunan_icerir = b.okunan_icerir.filter(x => sonuc.okunan.includes(x));
  if (b.bulgu_icerir && sonuc.bulgu) sonuc.bulgu_icerir = b.bulgu_icerir.filter(x => sonuc.bulgu.some(y => y.startsWith(x + ' ')));
  if (b.bulgu_yok && sonuc.bulgu) sonuc.bulgu_yok = b.bulgu_yok.filter(x => !sonuc.bulgu.some(y => y.startsWith(x + ' ')));
  if (sonuc.okunan) sonuc.okunan_sayisi = sonuc.okunan.length;
  return sonuc;
}

// ---------------------------------------------------------------- MCP: sunucu ayrı süreçte bir kez açılır
export function mcpAc(v) {
  const c = spawn(process.execPath, [join(v.kok, 'mcp', 'server.mjs'), v.gecici], { stdio: ['pipe', 'pipe', 'ignore'] }), bekleyen = new Map();
  let tampon = '', no = 0;
  c.stdout.on('data', d => { tampon += d; for (let i; (i = tampon.indexOf('\n')) >= 0;) { const m = JSON.parse(tampon.slice(0, i)); tampon = tampon.slice(i + 1); bekleyen.get(m.id)?.(m); bekleyen.delete(m.id); } });
  c.on('exit', () => { for (const f of bekleyen.values()) f({ error: { message: 'MCP sunucusu kapandı' } }); bekleyen.clear(); });
  // Sunucu yalnız cevap beklenirken süreci açık tutar; iş bitince yarış süreci kendiliğinden kapanır
  const tut = acik => { for (const x of [c, c.stdin, c.stdout]) x[acik ? 'ref' : 'unref']?.(); };
  const iste = (method, params) => new Promise(r => { const id = ++no; tut(true); bekleyen.set(id, x => { if (!bekleyen.size || (bekleyen.size === 1 && bekleyen.has(id))) tut(false); r(x); }); c.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  v.kapat = () => c.kill();
  return iste('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'altin', version: '1' } }).then(() => {
    c.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    return async (name, args) => { const m = await iste('tools/call', { name, arguments: args }); return { metin: (m.result?.content ?? []).map(x => x.text).join('\n'), hata: Boolean(m.error || m.result?.isError) }; };
  });
}

const kaynaklar = x => /^(Kaynak sütunu yok|No source column)/.test(x) ? '' : tekil(x.split(', ').map(y => y.replace(/ (\[[^\]]*\]|\((tahmini|inferred)\))$/, '')).filter(y => /\./.test(y) && !/(satır sayımı|row count)\)$/.test(y)).map(kucuk)).join(', ');
/** Sorgu belgesi (Markdown): kaynak tablolar, köken tablosu, bulgular ve önerilen yazım. */
function sorguBelgesi(v, r, dil) {
  const B = bolumler(v.docgen.docMarkdown(r, dil)), satir = b => bolum(B, b).tablo.slice(1);
  return { ...(r.statements.length === 1 && r.statements[0].result ? { koken: Object.fromEntries(satir(/^(Çıktı sütunları|Output columns)/).map(h => [`1.${kucuk(h[0])}`, kaynaklar(h[3])])), okunan: tekil(satir(/^(Kaynak tablolar|Source tables)/).map(h => kucuk(h[0]))) } : {}), bulgu_yeri: bulguYeri(B) };
}

async function mcp(v, soru, r) {
  const g = soru.girdi, ortak = { sql: g.sql, diyalekt: g.lehce, ...(g.sema ? { sema: g.sema } : {}) }, cag = await (v.mcp ??= mcpAc(v));
  const koken = {}, birlesim = [], yazilan = [], cte = [];
  let sira = 0;
  for (const s of r.statements) {
    if (!s.result) continue;
    sira++;
    const B = bolumler((await cag('sorgu_haritasi', { ...ortak, ifade: s.index + 1 })).metin);
    for (const x of bolum(B, /^Harita$/).maddeler) {
      const m = /^(.+?) \(([^(),]+), satır \d+\)(?: ← ([^]*))?$/.exec(x); if (!m) continue;
      if (/^(hedef|view|görünüm)$/.test(m[2])) yazilan.push(kucuk(m[1]));
      if (m[2] === 'CTE') cte.push(kucuk(m[1]));
      for (const x of (m[3] ?? '').matchAll(/(?:^|; )((?:(?!; |\[).)+?) \[([^\]]*JOIN[^:\]]*)(?:: ((?:[^\]]|\](?!; |$))*))?\]/gs)) { const tur = x[2].split(', ').filter(t => /JOIN/.test(t)), kosul = (x[3] ?? '').split(' / ').map(kucuk); for (let i = 0; i < tur.length; i++) birlesim.push({ l: tur[i], ad: kucuk(x[1]), kosul: kosul.filter(Boolean) }); }
    }
    Object.assign(koken, kokenOku(B, sira));
  }
  const R = bolumler((await cag('riskleri_listele', { ...ortak, dil: 'tr' })).metin), risk = R.map(b => [b.yazi, ...b.maddeler].join(' ')).join(' ');
  const puan = /Kalite puanı (\d+)\/100/.exec(risk), temiz = /kural tabanlı bir risk bulunmadı|risk (çıkmadı|yok)\./i.test(risk) && !/okunan kısımda/i.test(risk);
  // Tek sütunun kökeni ayrı araçtır; İngilizce yanıt aynı sayıları vermeli
  const son = Object.keys(koken).at(-1), tek = {};
  if (sira === 1 && son && son !== '1.*') { const { metin } = await cag('sutun_kokeni', { ...ortak, sutun: son.slice(2) }); tek[son] = kaynaklar(/(?:^| )Kaynağı: (.*?)(?= Açıklama: |$)/.exec(bolumler(metin).map(b => b.yazi).find(y => /(^| )Kaynağı: /.test(y)) ?? '')?.[1] ?? ''); }
  v.mcpEn = { koken: {}, bulgu_yeri: bulguYeri(bolumler((await cag('riskleri_listele', { ...ortak, dil: 'en' })).metin)) };
  if (sira === 1) v.mcpEn.koken = kokenOku(bolumler((await cag('sorgu_haritasi', { ...ortak, dil: 'en' })).metin), 1);
  v.mcpTek = { koken: tek };
  return { ...(sira ? { koken, yazilan: tekil(yazilan), cte: tekil(cte), birlesim: birlesimYaz(birlesim) } : {}), bulgu_yeri: bulguYeri(R), temiz, ...(puan ? { puan: Number(puan[1]) } : {}) };
}

// ---------------------------------------------------------------- proje taraması, Excel, Markdown
const dosyaAdi = soru => (soru.girdi.dosya ?? 'sorgu.sql');
function projeSonuc(P, sablonlu) {
  const f = P.files.find(x => !x.error && x.reads) ?? P.files[0];
  return { ...(sablonlu ? {} : { yazilan: tekil(f.writes.map(w => kucuk(w.name))) }), okunan: tekil(f.reads.map(w => kucuk(w.name))), bulgu: f.findings.map(x => `${x.rule} satır ${x.line} ${x.sev}`).sort(), puan: f.score, okunamayan_sayisi: f.issues };
}
/** Yazdığımız .xlsx sıkıştırmasız ZIP'tir: sayfa adı → satırlar (hücre metinleri). */
export function excelOku(b) {
  const d = Buffer.from(b), dosya = {}; let i = 0;
  while (d.readUInt32LE(i) === 0x04034b50) { const n = d.readUInt16LE(i + 26), e = d.readUInt16LE(i + 28), boy = d.readUInt32LE(i + 18), bas = i + 30 + n + e; dosya[d.toString('utf8', i + 30, i + 30 + n)] = d.toString('utf8', bas, bas + boy); i = bas + boy; }
  const coz = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const adlar = [...dosya['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].map(m => coz(m[1]));
  return Object.fromEntries(adlar.map((ad, k) => [ad, [...dosya[`xl/worksheets/sheet${k + 1}.xml`].matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(m => {
    const satir = []; for (const c of m[1].matchAll(/<c r="([A-Z]+)\d+"[^>]*>(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)<\/c>/gs)) satir[[...c[1]].reduce((a, h) => a * 26 + h.charCodeAt(0) - 64, 0) - 1] = c[2] !== undefined ? Number(c[2]) : coz(c[3]); return satir; })]));
}
const EXCEL = { tr: ['Dosyalar', 'Bulgular', 'Puan', 'Yazdığı tablolar', 'Okuduğu tablolar', 'Okunamayan', 'Satır', 'Önem', 'Kural', 'Önerilen yazım'], en: ['Files', 'Findings', 'Score', 'Writes', 'Reads', 'Unreadable', 'Line', 'Severity', 'Rule', 'Suggested rewrite'] };
/** Sütunlar başlık adıyla bulunur; bulunamayan sütun "sütun yok" okunur ve yanlış sayılır. */
function excel(v, P, dil, sablonlu) {
  const s = excelOku(v.xlsx.projectXlsx(P, dil, r => v.i18n.ruleLabel(r, dil), f => v.i18n.findingText(f, dil).title)), [D, B, PU, YA, OK, OY, SA, ON, KU, ON_YAZIM] = EXCEL[dil];
  const oku = (sayfa, satir, ad) => { const i = (s[sayfa]?.[0] ?? []).indexOf(ad); return i < 0 ? 'sütun yok' : satir?.[i]; }, d1 = s[D]?.[1], ayir = x => x === undefined ? [] : tekil(String(x).split(', ').map(kucuk));
  const oneri = Object.fromEntries((s[B] ?? []).slice(1).map(x => [v.kural[dil].get(oku(B, x, KU)), oku(B, x, ON_YAZIM)]).filter(x => x[1]).map(([k, y]) => [k, bosluk(y)]));
  return { oneri, okunan: ayir(oku(D, d1, OK)), ...(sablonlu ? {} : { yazilan: ayir(oku(D, d1, YA)) }), puan: oku(D, d1, PU) ?? null, okunamayan_sayisi: oku(D, d1, OY), bulgu: (s[B] ?? []).slice(1).map(x => `${v.kural[dil].get(oku(B, x, KU)) ?? oku(B, x, KU)} satır ${oku(B, x, SA)} ${DUZEY[oku(B, x, ON)] ?? oku(B, x, ON)}`).sort() };
}
function belge(v, P, dil, sablonlu) {
  const h = bolum(bolumler(v.project.projectMarkdown(P, dil, r => v.i18n.ruleLabel(r, dil))), /^(Dosyalar|Files) \(/).tablo[1] ?? [];
  const say = n => Number(h[n]);
  return { puan: h[1] === '—' ? null : say(1), bulgu_sayisi: `yüksek ${say(2)}, orta ${say(3)}, bilgi ${say(4)}`, okunamayan_sayisi: say(5), ...(sablonlu ? {} : { yazilan: tekil((h[6] ?? '').split(', ').map(kucuk).filter(Boolean)) }) };
}
function kuralAdlari(v) {
  const kaynak = readFileSync(join(v.kok, 'web', 'js', 'i18n.js'), 'utf8'), kod = tekil([...['rules.js', 'goc.js', 'logic.js', 'kosul-null.js'].map(f => { try { return readFileSync(join(v.kok, 'web', 'js', f), 'utf8'); } catch { return ''; } /* goc.js 0.14.0'da geldi */ }).join('\n').matchAll(/\b(?:add|push)\('(\w+)'/g)].map(m => m[1]).concat([...kaynak.matchAll(/"(pbi\w+)":/g)].map(m => m[1])));
  return Object.fromEntries(['tr', 'en'].map(dil => [dil, new Map(kod.map(k => [v.i18n.ruleLabel(k, dil), k]))]));
}

// ---------------------------------------------------------------- komut satırı: lehçe başına bir süreç
// Yalnız şemasız, CREATE TABLE içermeyen sorular: aynı klasördeki tablo tanımı öteki dosyaların kurallarını etkiler (projede istenen davranış).
export async function hazirla(v, sorular) {
  v.kural = kuralAdlari(v);
  const isler = new Map();
  for (const s of sorular) if (s.tur === 'sql' && !s.girdi.sema && !s.girdi.tekrar && !s.girdi.ayar && !s.girdi.uzat && !/\bCREATE\s[^;]*\bTABLE\b|\{\{|\{%/i.test(s.girdi.sql)) isler.set(s.girdi.lehce, [...(isler.get(s.girdi.lehce) ?? []), s]);
  for (const s of sorular) if (s.girdi.dosyalar) for (const [ad, metin] of Object.entries(s.girdi.dosyalar)) { const y = join(v.gecici, s.id, ad); mkdirSync(dirname(y), { recursive: true }); writeFileSync(y, metin); }
  // Komut satırı soruları: eşik, çıkış kodu, seçenekler (dördü birden koşar)
  const kuyruk = sorular.filter(s => s.tur === 'komutsor'); v.komutSor = new Map();
  await Promise.all([1, 2, 3, 4].map(async () => { for (let s; (s = kuyruk.shift());) v.komutSor.set(s.id, await new Promise(bitti => {
    const k = join(v.gecici, s.id), p = spawn(process.execPath, [join(v.kok, 'mcp', 'cli.mjs'), k, ...s.girdi.arg.map(x => x.replace('{k}', k))], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GITHUB_ACTIONS: '', ...(s.girdi.ortam ?? {}) } }); let c = '';
    p.stdout.on('data', d => { c += d; }); p.on('close', kod => bitti({ komut: { cikis_kodu: kod, bak: bak(s, c), ...(s.girdi.olmali ? { dosya: olmali(s.girdi.olmali, k) ? 'uygun' : 'yanlış' } : {}) } }));
  })); }));
  await Promise.all([...isler].map(([lehce, l]) => new Promise(bitti => {
    const k = join(v.gecici, 'komut-' + lehce), c = k + '.json'; mkdirSync(k);
    for (const s of l) writeFileSync(join(k, s.id + '.sql'), s.girdi.sql);
    const p = spawn(process.execPath, [join(v.kok, 'mcp', 'cli.mjs'), k, '--diyalekt', lehce, '--json', c, '--esik', 'yok'], { stdio: 'ignore' });
    p.on('exit', () => {
      if (existsSync(c)) { const j = JSON.parse(readFileSync(c, 'utf8')); for (const s of l) v.komut.set(s.id, { bulgu: j.findings.filter(f => f.file === s.id + '.sql').map(f => `${f.rule} satır ${f.line} ${f.sev}`).sort() }); }
      else for (const s of l) v.komut.set(s.id, { bulgu: ['komut satırı sonuç yazmadı'] });
      bitti();
    });
  })));
}

export async function kostur(v, soru) {
  let g = soru.girdi;
  const ozel = { bi: powerbi, klasor, fark: surumFarki, duzelt: oneri, mcp: mcpHata, mcpsor: mcpSor, komutsor: async (v, s) => v.komutSor.get(s.id) }[soru.tur];
  if (ozel) { try { const g_ = await ozel(v, soru); return g_.hata ? g_ : { gorunum: g_, uyari: false }; } catch (e) { return { hata: `çöktü: ${e.message}` }; } }
  if (g.tekrar) { try { v.core.run(g.sql.repeat(g.tekrar), { dialect: g.lehce }); return { gorunum: {}, uyari: false }; } catch (e) { return { hata: e.code === 'tooLarge' ? 'red' : `çöktü: ${e.message}` }; } }
  if (g.uzat) g = { ...g, sql: g.sql.replace('/*UZAT*/', g.uzat.parca.repeat(g.uzat.kez)) };
  try {
    const { r, sonuc, okunamayan } = hesap(v, g), sablonlu = /\{\{|\{%/.test(g.sql), P = v.project.runProject([{ name: 'sorgu.sql', sql: g.sql }], { dialect: g.lehce, schema: g.sema ?? '', config: g.ayar ? JSON.stringify(g.ayar) : null });
    const gorunum = { hesap: sonuc, 'açıklama TR': { metin: aciklama(v, r, 'tr', g.ad) }, 'açıklama EN': { metin: aciklama(v, r, 'en', g.ad) }, ...(g.dar === 'tek' ? {} : g.dar ? { proje: projeSonuc(P, sablonlu) } : { 'belgesi TR': sorguBelgesi(v, r, 'tr'), 'belgesi EN': sorguBelgesi(v, r, 'en'), ...(g.ayar || g.uzat || process.env.ALTIN_HIZLI ? {} : { mcp: await mcp(v, soru, r), 'mcp EN': v.mcpEn, 'mcp sütun': v.mcpTek }), proje: projeSonuc(P, sablonlu), 'excel TR': excel(v, P, 'tr', sablonlu), 'excel EN': excel(v, P, 'en', sablonlu), 'belge TR': belge(v, P, 'tr', sablonlu), 'belge EN': belge(v, P, 'en', sablonlu) }) };
    if (v.komut.has(soru.id)) gorunum.komut = v.komut.get(soru.id);
    for (const s of Object.values(gorunum)) ekAlan(s, soru);
    return { gorunum, uyari: okunamayan };
  } catch (e) { return { hata: `çöktü: ${e.message}` }; }
}

// ---------------------------------------------------------------- Power BI, klasör, sürüm farkı, öneri
/** Dosyalar komut satırının ve MCP'nin kullandığı okuyucudan geçer. */
async function projeKur(v, g) {
  const d = [];
  for (const [ad, metin] of Object.entries(g.dosyalar)) { const f = await v.readers.readProjectFile(ad, Buffer.from(metin)); if (f) d.push(f); }
  return v.project.runProject(d, { dialect: g.lehce, schema: '' });
}
/** Komut satırı gerçek süreçte: rapor dosyaları ve ekrana yazdığı satırlar. */
function komutKos(v, soru) {
  const k = join(v.gecici, soru.id), md = join(v.gecici, soru.id + '.md'), r = spawnSync(process.execPath, [join(v.kok, 'mcp', 'cli.mjs'), k, '--diyalekt', soru.girdi.lehce, '--md', md, '--esik', 'yok'], { encoding: 'utf8' });
  return { yazi: r.stdout, md: existsSync(md) ? readFileSync(md, 'utf8') : '' };
}
/** Maddesiz yazı, bölüm başına bir satır. */
const yazi = m => bolumler(m).map(b => b.yazi).join('\n'), KULLANILMAYAN = /Kullanılmayan ölçüler: ((?:[^[\]]+\[[^\]]*\](?:, )?)+)/;
const alanlar = l => l.map(u => `${u.table}[${u.name}]`).sort(), listele = x => (x ? x.split(', ').sort() : []);

async function powerbi(v, soru) {
  const g = soru.girdi, P = await projeKur(v, g), m = P.powerbi[0], cag = await (v.mcp ??= mcpAc(v)), klasoru = join(v.gecici, soru.id), gorunum = {};
  const etki = g.sutun ? v.project.impactOf(P, g.sutun)?.powerbi?.[0] : null;
  gorunum.proje = { kullanilmayan_olcu: alanlar(m.unusedMeasures), kullanilmayan_sutun: alanlar(m.unusedColumns), kullanilmayan_sayisi: `${m.unusedMeasures.length} ölçü, ${m.unusedColumns.length} sütun`, hesaplanamadi: Boolean(m.noUsage || m.usageUnknown || m.unreadParts?.length),
    sutun_kaynagi: Object.fromEntries(m.columns.map(c => [`${c.table}[${c.name}]`, c.sql.join(', ')])), model_bulgu: m.findings.map(f => f.rule).sort(), okunan: tekil(P.tables.filter(t => t.readers.length).map(t => t.name)),
    ...(g.sutun ? { etkilenen_olcu: tekil(etki?.measures ?? []), etkilenen_sayfa: tekil(etki?.pages ?? []) } : {}) };
  const metin = yazi((await cag('powerbi_etkisi', { klasor: klasoru, diyalekt: g.lehce })).metin), kul = /kullanılmayan: (\d+) ölçü, (\d+) sütun/.exec(metin);
  gorunum.mcp = { kullanilmayan_olcu: listele(KULLANILMAYAN.exec(metin)?.[1]), ...(kul ? { kullanilmayan_sayisi: `${kul[1]} ölçü, ${kul[2]} sütun` } : {}), hesaplanamadi: /okunamadı|hesaplanamadı/.test(metin) };
  if (g.sutun) {
    const t = yazi((await cag('tablo_etkisi', { klasor: klasoru, diyalekt: g.lehce, tablo: g.sutun })).metin);
    gorunum.mcp.etkilenen_olcu = listele(/(?:^| )\d+ ölçü: (.*?)(?= \d+ görsel: | Bu alanı|$)/m.exec(t)?.[1]); gorunum.mcp.etkilenen_sayfa = tekil([...(/(?:^| )\d+ görsel: (.*)$/m.exec(t)?.[1] ?? '').matchAll(/(?:^|; )([^(;]+) \(/g)].map(x => x[1]));
  }
  for (const [dil, ad, hayir, olcu] of [['tr', 'excel TR', 'hayır', 'ölçü'], ['en', 'excel EN', 'no', 'measure']]) {
    const s = excelOku(v.xlsx.projectXlsx(P, dil, r => v.i18n.ruleLabel(r, dil), f => v.i18n.findingText(f, dil).title)), [bas, ...satir] = s['Power BI'], y = Object.fromEntries(bas.map((x, i) => [x, i])), K = y[dil === 'tr' ? 'Kullanılıyor mu' : 'Used'], T = y[dil === 'tr' ? 'Tür' : 'Type'], TB = y[dil === 'tr' ? 'Tablo' : 'Table'], A = y[dil === 'tr' ? 'Ad' : 'Name'], D = y[dil === 'tr' ? 'DAX / kaynak' : 'DAX / source'];
    const bos = f => satir.filter(x => f(x[T]) && x[K] === hayir).map(x => `${x[TB]}[${x[A]}]`).sort();
    gorunum[ad] = { kullanilmayan_olcu: bos(t => t === olcu), kullanilmayan_sutun: bos(t => t !== olcu), hesaplanamadi: (l => l.every(Boolean) ? l.length > 0 : l.some(Boolean) ? 'yalnız bazı satırlarda' : false)(satir.map(x => /hesaplanamadı|could not/.test(x[K] ?? ''))), sutun_kaynagi: Object.fromEntries(satir.filter(x => x[T] !== olcu).map(x => [`${x[TB]}[${x[A]}]`, x[D] ?? ''])),
      model_bulgu: s[EXCEL[dil][1]].slice(1).map(x => v.kural[dil].get(x[3]) ?? x[3]).filter(x => x.startsWith('pbi')).sort() };
  }
  const k = komutKos(v, soru), n = /kullanılmayan (\d+) ölçü, (\d+) sütun/.exec(yazi(k.yazi));
  gorunum.komut = { ...(n ? { kullanilmayan_sayisi: `${n[1]} ölçü, ${n[2]} sütun` } : {}), hesaplanamadi: /hesaplanamadı/.test(k.yazi), kullanilmayan_olcu: listele(KULLANILMAYAN.exec(yazi(k.md))?.[1]) };
  return gorunum;
}

async function klasor(v, soru) {
  const g = soru.girdi, P = await projeKur(v, g), cag = await (v.mcp ??= mcpAc(v)), ortak = { klasor: join(v.gecici, soru.id), diyalekt: g.lehce }, ad = i => P.files[i].name, im = v.project.impactOf(P, g.tablo), co = v.project.impactOf(P, g.sutun);
  const dosya = alan => Object.fromEntries(P.files.map(f => [f.name, tekil((f[alan] ?? []).map(x => kucuk(x.name))).join(', ')]));
  const gorunum = { proje: { dosya_okur: dosya('reads'), dosya_yazar: dosya('writes'), etki: Object.fromEntries(im.chain.map(c => [ad(c.file), c.depth])), turetilen: tekil((co?.derived ?? []).map(x => kucuk(x.col))) } };
  const t = bolumler((await cag('tablo_etkisi', { ...ortak, tablo: g.tablo })).metin), c = bolumler((await cag('tablo_etkisi', { ...ortak, tablo: g.sutun })).metin);
  const etki = {}; for (const x of bolum(t, /^(Doğrudan|Bu tabloyu|Okuyan)/).maddeler) etki[/^(.+?)(?: \(|$)/.exec(x)[1]] = 1; for (const x of bolum(t, /^Dolaylı/).maddeler) { const m = /^(.+?) (\d+)\. halka/.exec(x); if (m) etki[m[1]] = Number(m[2]); else etki[x] = 0; }
  gorunum.mcp = { etki, turetilen: tekil(c.flatMap(b => b.maddeler).map(x => /^(\S+) ← /.exec(x)).filter(Boolean).map(m => kucuk(m[1]))) };
  const m = bolum(bolumler(komutKos(v, soru).md), /^Tablolar: /).tablo.slice(1), okur = {}, yazar = {};
  for (const f of Object.keys(gorunum.proje.dosya_okur)) { okur[f] = []; yazar[f] = []; }
  for (const h of m) { for (const f of h[1].split(', ')) yazar[f]?.push(kucuk(h[0])); for (const f of h[2].split(', ')) okur[f]?.push(kucuk(h[0])); }
  gorunum.komut = { dosya_okur: Object.fromEntries(Object.entries(okur).map(([k, l]) => [k, tekil(l).join(', ')])), dosya_yazar: Object.fromEntries(Object.entries(yazar).map(([k, l]) => [k, tekil(l).join(', ')])) };
  return gorunum;
}

async function surumFarki(v, soru) {
  const hizli = process.env.ALTIN_HIZLI, g = soru.girdi, D = await import(pathToFileURL(join(v.kok, 'web', 'js', 'diff.js')).href), d = D.diffQueries(g.eski, g.sql, { dialect: g.lehce, schema: '' });
  if (hizli) return { hesap: { ayni: d.same, satir_degisir: d.totals.rows > 0, deger_degisir: d.totals.values > 0, degisiklik_sayisi: d.totals.rows + d.totals.values, yeni_bulgu: d.totals.newFindings, giderilen: d.totals.resolved } };
  const cag = await (v.mcp ??= mcpAc(v)), { metin } = await cag('surum_karsilastir', { eski_sql: g.eski, sql: g.sql, diyalekt: g.lehce }), B = bolumler(metin).filter(b => b.maddeler.length), var_ = k => B.some(b => b.baslik === arindir(v.i18n.t('tr', 'df.' + k)));
  return { hesap: { ayni: d.same, satir_degisir: d.totals.rows > 0, deger_degisir: d.totals.values > 0, degisiklik_sayisi: d.totals.rows + d.totals.values, yeni_bulgu: d.totals.newFindings, giderilen: d.totals.resolved }, mcp: { ayni: !B.length, satir_degisir: var_('rows'), deger_degisir: var_('values') } };
}

/** Reddedilmesi gereken MCP çağrısı. bag: klasörün içinde, dışarıyı gösteren ve hedefi olmayan bir bağlantı kurulur. */
async function mcpHata(v, soru) {
  const g = soru.girdi, cag = await (v.mcp ??= mcpAc(v)), disari = v.gecici + '-disari.md';
  if (g.bag) { mkdirSync(join(v.gecici, soru.id), { recursive: true }); symlinkSync(disari, join(v.gecici, soru.id, g.bag)); }
  const r = await cag(g.arac, Object.fromEntries(Object.entries(g.arg).map(([k, x]) => [k, typeof x === 'string' ? x.replace('{klasor}', join(v.gecici, soru.id)) : x]))), kacti = existsSync(disari);
  if (kacti) rmSync(disari);
  return r.hata && !kacti ? { hata: 'red' } : { sonuc: 'reddedilmedi' };
}

/** Desen tek biçime getirilmiş metinde aranır (anlam.mjs → tekBicim). Komut satırında satır başı da anlamlı olabilir (GitHub'ın "::error" satırı): kendi satırlarına da bakılır. */
const bak = (soru, metin) => { const tek = tekBicim(metin) + (soru.tur === 'komutsor' ? '\n' + metin.split('\n').map(arindir).join('\n') : ''); return Object.fromEntries(Object.entries(soru.girdi.desen).map(([ad, d]) => [ad, new RegExp(d, 'm').test(tek)])); };
/** JSON'un içinde, verilen alanları taşıyan bir nesne var mı (alan sırası ve yazılışı önemsiz). */
const tasir = (j, p) => j !== null && typeof j === 'object' && ((!Array.isArray(j) && Object.entries(p).every(([k, x]) => (typeof x === 'string' && x.startsWith('~') ? String(j[k] ?? '').includes(x.slice(1)) : j[k] === x))) || Object.values(j).some(y => tasir(y, p)));
const olmali = (l, k) => Object.entries(l).every(([ad, d]) => {
  const y = join(k, ad); if (!existsSync(y)) return false; const m = readFileSync(y, 'utf8');
  if (ad.endsWith('.json')) { let j; try { j = JSON.parse(m); } catch { return false; } return d.every(({ yok, ...p }) => (yok ? !tasir(j, yok) : tasir(j, p))); }
  return [d].flat().every(x => new RegExp(x, 'm').test(tekBicim(m)));
});
/** MCP aracına soru: yanıtta aranan bilgi var mı, istek reddedildi mi, yazması gereken dosyayı yazdı mı. */
async function mcpSor(v, soru) {
  const g = soru.girdi, k = join(v.gecici, soru.id), cag = await (v.mcp ??= mcpAc(v)), arg = JSON.parse(JSON.stringify(g.arg).replaceAll('{k}', k));
  const r = await cag(g.arac, arg), dosya = g.olmali ? olmali(g.olmali, k) : g.olmamali ? !existsSync(join(k, g.olmamali)) : null;
  return { mcp: { hatali: r.hata, bak: bak(soru, r.metin), ...(dosya === null ? {} : { dosya: dosya ? 'uygun' : 'yanlış' }) } };
}

async function oneri(v, soru) {
  const g = soru.girdi, r = v.core.run(g.sql, { dialect: g.lehce }), f = v.core.applyFixes(g.sql, r.findings, { dialect: g.lehce, schema: '' }), cag = await (v.mcp ??= mcpAc(v)), { metin } = await cag('duzeltilmis_sql', { sql: g.sql, diyalekt: g.lehce });
  const duz = x => x.toLowerCase().normalize('NFC').split(/\s+/).filter(Boolean).join(' ');
  return { hesap: { duzeltilmis: duz(f.sql ?? g.sql) }, mcp: { duzeltilmis: duz(bolumler(metin).map(b => b.kod).find(Boolean) ?? g.sql) } };
}

/** Eski sürümün "--json" çıktısı bugünkü koda "--temel" olarak verilir; dosyalar aynı olduğu için yeni ya da giderilen bulgu çıkmamalıdır. */
export function eskiKayit(v, k) {
  const d = join(v.gecici, 'eski-' + k.id.replace('/', '-')), t = d + '.json'; mkdirSync(d);
  for (const [ad, sql] of Object.entries(k.dosyalar)) writeFileSync(join(d, ad), sql);
  writeFileSync(t, JSON.stringify(k.temel));
  const r = spawnSync(process.execPath, [join(v.kok, 'mcp', 'cli.mjs'), d, '--diyalekt', k.lehce, '--temel', t, '--esik', 'yok'], { encoding: 'utf8' }), m = /Yeni bulgu: (\d+), giderilen: (\d+)/.exec(yazi(r.stdout));
  return m ? { gorunum: { komut: { yeni_bulgu: Number(m[1]), giderilen: Number(m[2]) } }, uyari: false } : { hata: 'temel okunmadı' };
}

