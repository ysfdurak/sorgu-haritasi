// Kural sayfaları: web/kurallar.html (TR) ve web/rules.html (EN). Her kural kendi bağlantısıyla (#leftToInner): ne olur, uyarı çıkan ve çıkmayan yazım, öneri.
// Örnekler yarış sorularından gelir, metinler uygulamanın kendi metnidir; sayfa elle yazılmaz ki kuralla ayrı düşmesin.
// Kullanım: node tools/kural-sayfasi.mjs          (denetler; fark varsa hata verir, CI kapısı)
//           node tools/kural-sayfasi.mjs --yaz
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../web/js/core.js';
import { findingText, ruleLabel, RULE_LABELS } from '../web/js/i18n.js';
import { EK, EK_GRUP, EK_GRUP_AD } from '../web/js/ek-kural.js';

const KOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Yarış sorularında "Kural +" satırı olmayan kurallar
const EK_ORNEK = {
  nolock: ['tsql', 'SELECT s.id\nFROM satis s WITH (NOLOCK)', 'SELECT s.id\nFROM satis s'],
  alwaysFalse: ['postgres', "SELECT s.id\nFROM satis s\nWHERE s.durum = 'A' AND s.durum = 'B'", "SELECT s.id\nFROM satis s\nWHERE s.durum IN ('A', 'B')"],
  caseUnreachable: ['postgres', "SELECT CASE WHEN s.tutar > 10 THEN 'orta' WHEN s.tutar > 100 THEN 'buyuk' END AS dilim\nFROM satis s", "SELECT CASE WHEN s.tutar > 100 THEN 'buyuk' WHEN s.tutar > 10 THEN 'orta' END AS dilim\nFROM satis s"],
  unionOrder: ['postgres', "SELECT s.sehir, s.tutar FROM satis s\nUNION ALL\nSELECT i.tutar, i.sehir FROM iade i", "SELECT s.sehir, s.tutar FROM satis s\nUNION ALL\nSELECT i.sehir, i.tutar FROM iade i"],
  insertSwap: ['postgres', "INSERT INTO ozet (sehir, kanal)\nSELECT s.kanal, s.sehir\nFROM satis s", "INSERT INTO ozet (sehir, kanal)\nSELECT s.sehir, s.kanal\nFROM satis s"],
  copyPaste: ['postgres', "SELECT SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS ocak,\n       SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS subat\nFROM satis s", "SELECT SUM(CASE WHEN s.ay = 1 THEN s.tutar END) AS ocak,\n       SUM(CASE WHEN s.ay = 2 THEN s.tutar END) AS subat\nFROM satis s"],
  rowNumberUnused: ['postgres', "WITH son AS (\n  SELECT s.musteri_id, s.tutar, ROW_NUMBER() OVER (PARTITION BY s.musteri_id ORDER BY s.tarih DESC, s.id) AS rn\n  FROM satis s)\nSELECT son.musteri_id, son.tutar FROM son", "WITH son AS (\n  SELECT s.musteri_id, s.tutar, ROW_NUMBER() OVER (PARTITION BY s.musteri_id ORDER BY s.tarih DESC, s.id) AS rn\n  FROM satis s)\nSELECT son.musteri_id, son.tutar FROM son WHERE son.rn = 1"],
  rowNumberAll: ['postgres', "SELECT m.ad, x.tutar\nFROM musteri m\nJOIN (SELECT s.musteri_id, s.tutar, ROW_NUMBER() OVER (ORDER BY s.tarih DESC, s.id) AS rn FROM satis s) x\n  ON x.musteri_id = m.id AND x.rn = 1", "SELECT m.ad, x.tutar\nFROM musteri m\nJOIN (SELECT s.musteri_id, s.tutar, ROW_NUMBER() OVER (PARTITION BY s.musteri_id ORDER BY s.tarih DESC, s.id) AS rn FROM satis s) x\n  ON x.musteri_id = m.id AND x.rn = 1"],
  subOuterColumn: ['postgres', "SELECT m.ad FROM musteri m\nWHERE m.id IN (SELECT m.id FROM satis s WHERE s.tutar > 100)", "SELECT m.ad FROM musteri m\nWHERE m.id IN (SELECT s.musteri_id FROM satis s WHERE s.tutar > 100 AND s.musteri_id IS NOT NULL)"],
  likeEquals: ['postgres', "SELECT m.id FROM musteri m WHERE m.ad = 'Ay%'", "SELECT m.id FROM musteri m WHERE m.ad LIKE 'Ay%'"],
  countElse: ['postgres', "SELECT COUNT(CASE WHEN s.durum = 'A' THEN 1 ELSE 0 END) AS acik\nFROM satis s", "SELECT SUM(CASE WHEN s.durum = 'A' THEN 1 ELSE 0 END) AS acik\nFROM satis s"],
  emptyRange: ['postgres', 'SELECT s.id\nFROM satis s\nWHERE s.tutar BETWEEN 100 AND 10', 'SELECT s.id\nFROM satis s\nWHERE s.tutar BETWEEN 10 AND 100'],
  existsUncorrelated: ['postgres', "SELECT m.ad\nFROM musteri m\nWHERE EXISTS (SELECT 1 FROM satis s WHERE s.durum = 'A')", "SELECT m.ad\nFROM musteri m\nWHERE EXISTS (SELECT 1 FROM satis s WHERE s.musteri_id = m.id AND s.durum = 'A')"],
  monthNoYear: ['tsql', 'SELECT MONTH(s.tarih) AS ay, SUM(s.tutar) AS ciro\nFROM satis s\nGROUP BY MONTH(s.tarih)', 'SELECT YEAR(s.tarih) AS yil, MONTH(s.tarih) AS ay, SUM(s.tutar) AS ciro\nFROM satis s\nGROUP BY YEAR(s.tarih), MONTH(s.tarih)'],
  sumDistinct: ['postgres', 'SELECT SUM(DISTINCT s.tutar) AS ciro\nFROM satis s', 'SELECT SUM(s.tutar) AS ciro\nFROM satis s']
};
// Yarış setindeki uyarısız örneğin doğru yazımı göstermediği kurallar: düzelmiş hâli elle yazıldı (uyarı çıkmadığı üretirken denetlenir)
const IYI = {
  eqNull: 'SELECT s.id\nFROM satis s\nWHERE s.durum IS NULL',
  groupByMissing: 'SELECT s.durum, s.bolge, SUM(s.tutar) AS t\nFROM satis s\nGROUP BY s.durum, s.bolge',
  notInNull: 'SELECT s.id\nFROM satis s\nWHERE s.durum NOT IN (1) AND s.durum IS NOT NULL',
  avgInt: 'SELECT AVG(1.0 * s.adet) AS o\nFROM satis s',
  betweenDate: "SELECT s.id\nFROM satis s\nWHERE s.kayit_zamani >= '2026-01-01' AND s.kayit_zamani < '2026-02-01'",
  divZero: 'SELECT s.tutar / NULLIF(s.fiyat - s.indirim, 0) AS o\nFROM satis s',
  implicitConv: "SELECT s.id\nFROM satis s\nWHERE s.kod = '12345'",
  formatSlow: "SELECT s.id\nFROM satis s\nWHERE s.tarih >= '20260101' AND s.tarih < '20260201'",
  nonSargable: "SELECT s.id\nFROM satis s\nWHERE s.tarih >= '20260101' AND s.tarih < '20270101'",
  joinFunc: 'SELECT s.id, m.ad\nFROM satis s\nJOIN musteri m ON m.kod = s.kod',
  ifNoBegin: 'IF @n > 0\nBEGIN\n  UPDATE stok SET x = 1 WHERE id = 1;\n  DELETE FROM satis WHERE id = 1;\nEND',
  countExists: 'SELECT s.id\nFROM satis s\nWHERE EXISTS (SELECT 1 FROM musteri m WHERE m.id = s.mid)',
  countColumn: 'SELECT s.durum, COUNT(*) AS n\nFROM satis s\nGROUP BY s.durum',
  unusedJoin: 'SELECT s.id, m.ad\nFROM satis s\nLEFT JOIN musteri m ON m.id = s.musteri_id',
  unusedCte: 'WITH q AS (\n  SELECT m.id FROM musteri m\n)\nSELECT s.id\nFROM satis s\nJOIN q ON q.id = s.musteri_id',
  ambiguousCol: 'SELECT s.id, s.tutar\nFROM satis s\nJOIN musteri m ON m.id = s.musteri_id AND m.aktif = 1',
  unicodeLiteral: "SELECT s.id\nFROM satis s\nWHERE s.sehir = N'Москва'",
  ageByYear: "SELECT DATEDIFF(YEAR, m.dogum_tarihi, GETDATE())\n  - CASE WHEN DATEADD(YEAR, DATEDIFF(YEAR, m.dogum_tarihi, GETDATE()), m.dogum_tarihi) > GETDATE() THEN 1 ELSE 0 END AS yas\nFROM musteri m",
  sqlInjection: "CREATE PROCEDURE p @ad nvarchar(50) AS\nBEGIN\n  EXEC sp_executesql N'SELECT id FROM musteri WHERE ad = @ad', N'@ad nvarchar(50)', @ad = @ad;\nEND",
  typeNoLength: "DECLARE @a varchar(50) = 'Istanbul'\nSELECT @a AS a",
  intDivision: 'SELECT s.durum, 1.0 * COUNT(s.id) / COUNT(*) AS o\nFROM satis s\nGROUP BY s.durum'
};
// İngilizce sayfada örnek adları da İngilizce
const EN = { satis: 'sales', ad: 'name', musteri: 'customer', musteri_id: 'customer_id', tutar: 'amount', bolge: 'region', bolge_id: 'region_id', kod: 'code', aktif: 'active', durum: 'status', soyad: 'surname', tam: 'full_name', aciklama: 'note', tarih: 'sale_date', adet: 'quantity', kalem: 'item', satis_id: 'sale_id', fiyat: 'price', indirim: 'discount', zaman: 'sold_at', an: 'ts', kayit_zamani: 'created_at', gun: 'order_date', tur: 'kind', sira: 'rn', son: 'last_value', ilk: 'first_value', arsiv: 'archive', hedef: 'target', kaynak: 'source', Istanbul: 'London', kur: 'rate', stok: 'stock', miktar: 'qty', Bilinmiyor: 'Unknown', rapor: 'report', depo2026: 'depot2026', eski_kod: 'old_code', dogum_tarihi: 'birth_date', yas: 'age', siparis: 'orders', yedek: 'backup', onay: 'approved', kayit: 'record', sehir: 'city', 'Eskişehir': 'York', Kayit: 'Record', yok: 'missing', satis_oku: 'read_sales', depo: 'depot', gecmis: 'history', ix_satis_gun: 'ix_sales_order_date', ciro: 'revenue', son_alti_ayda_en_az_iki_kez_alisveris_yapmis_musterilerin_toplam_tutari: 'total_amount_of_customers_who_bought_at_least_twice_in_last_half_year', son_alti_ayda_alisveris_yapan_musterilerin_toplam_tutari: 'total_amount_of_customers_who_bought_in_last_half_year', sp_satis: 'sp_sales', usp_satis: 'usp_sales', orta: 'medium', buyuk: 'large', dilim: 'band', acik: 'open_count', ay: 'month_no', yil: 'year_no', YOK: 'NONE', EGE: 'EAST', ort: 'avg_amount', puan: 'score', say: 'cnt', toplam: 'total', pay: 'share', oran: 'ratio', sayi: 'num', isim: 'name', liste: 'list', urun: 'product', urun_id: 'product_id' };
const cevir = (s, lang) => lang === 'en' ? s.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, w => EN[w] || w) : s;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const DIYALEKT = { tsql: 'SQL Server', postgres: 'PostgreSQL', mysql: 'MySQL', oracle: 'Oracle', bigquery: 'BigQuery', snowflake: 'Snowflake', databricks: 'Databricks', sqlite: 'SQLite' };
const ONEM = { high: 0, mid: 1, info: 2 };

export function kurallar() {
  const H = JSON.parse(readFileSync(path.join(KOK, 'tests/altin/altin.json'), 'utf8')), L = Array.isArray(H) ? H : H.sorular, A = new Map(), E = new Map();
  for (const q of L) { const m = /^Kural (\+|-) (\w+) \((\w+)\)$/.exec(q.konu); if (!m || typeof q.girdi.sql !== 'string') continue; const M = m[1] === '+' ? A : E; if (!M.has(m[2])) M.set(m[2], []); M.get(m[2]).push({ d: m[3], sql: q.girdi.sql, sema: q.girdi.sema || '', temiz: !(q.beklenen.bulgu || []).length }); }
  for (const [k, [d, a, e]] of Object.entries(EK_ORNEK)) { A.set(k, [{ d, sql: a, sema: '' }]); E.set(k, [{ d, sql: e, sema: '', temiz: true }]); }
  const out = [];
  for (const rule of Object.keys(RULE_LABELS.tr)) {
    if (/^pbi/.test(rule)) continue;
    // SSIS adımının adı ile yazdığı tablo: tek sorguda örneği olmaz, yalnız klasör taramasında çıkar
    if (rule === 'stepNameMismatch') { out.push({ rule, sev: 'mid', d: 'SSIS', S: Object.fromEntries(['tr', 'en'].map(l => [l, findingText({ rule, params: l === 'tr' ? { step: 'Satış yükle', named: 'satis', wrote: 'musteri' } : { step: 'Load sales', named: 'sales', wrote: 'customer' } }, l)])) }); continue; }
    const bul = (x, sql, sema) => run(sql, { dialect: x.d, schema: sema }).findings.find(f => f.rule === rule), a = (A.get(rule) || []).filter(x => bul(x, x.sql, x.sema)).sort((p, q) => ONEM[bul(p, p.sql, p.sema).sev] - ONEM[bul(q, q.sql, q.sema).sev])[0]; if (!a) { out.push({ rule }); continue; }
    const kelime = s => new Set(s.toLowerCase().match(/\w+/g)), ka = kelime(a.sql), yakin = s => { const k = kelime(s); let n = 0; for (const w of k) n += ka.has(w) ? 1 : -1; /* uyarısız örnek, uyarılının düzelmiş hâline en yakın olsun */ return n / ka.size; };
    const e = (E.get(rule) || []).filter(x => x.sql !== a.sql && !bul(x, x.sql, x.sema)).sort((p, q) => q.temiz - p.temiz || yakin(q.sql) - yakin(p.sql) || (q.d === a.d) - (p.d === a.d))[0];
    if (IYI[rule] && bul(a, IYI[rule], a.sema)) throw new Error(`${rule}: düzelmiş örnekte uyarı çıkıyor`);
    const iyi = IYI[rule] || (e && e.sql); const S = {}; for (const lang of ['tr', 'en']) { const sql = cevir(a.sql, lang), f = bul(a, sql, cevir(a.sema, lang)); if (!f) throw new Error(`${rule}: ${lang} örneğinde uyarı çıkmıyor`); S[lang] = { ...findingText(f, lang), sql, iyi: iyi ? cevir(iyi, lang) : '' }; }
    out.push({ rule, sev: bul(a, a.sql, a.sema).sev, d: a.d, S });
  }
  return out.sort((a, b) => (ONEM[a.sev] ?? 9) - (ONEM[b.sev] ?? 9));
}

const M = {
  tr: { dosya: 'kurallar.html', diger: 'rules.html', digerAd: 'English', uyg: 'Sorgu Haritası', baslik: 'Kurallar', acik: 'Sorgu Haritası SQL kuralları: her uyarının nedeni, uyarı çıkan ve çıkmayan yazım, öneri.', geri: './', giris: n => `${n} kural. Her birinde uyarının nedeni, uyarı çıkan ve çıkmayan birer yazım var. Uyarı "buraya bak" demektir; sorgu çalıştırılmaz, veriye bakılmaz.`, onem: 'Yüksek: sonuç yanlış gelir ya da sorgu hata verir. Orta: sonuç büyük olasılıkla istenen değildir. Bilgi: sonucu değiştirmez; yavaşlık ve okunurluk. Yavaşlık uyarısı, şemada o sütunla başlayan bir dizin varsa orta olur.', ara: 'Kural ara', bos: 'Bu sözcükle kural bulunamadı.', high: 'Yüksek', mid: 'Orta', info: 'Bilgi', kotu: 'Uyarı çıkar', iyi: 'Uyarı çıkmaz', oneri: 'Öneri', ekip: 'Ekip kuralları', ekipAcik: 'Hata değil, ekip alışkanlığıdır; kapalı gelir, puanı etkilemez. Kural ayarlarından grup grup açılır.', kapat: 'Bir kuralı kapatmak ya da önemini değiştirmek için klasörün köküne .sorgu-haritasi.json koyun:', satir: 'Tek satırda susturmak için üstüne yazın:', kapali: 'kapali', yorum: 'sorgu-haritasi: yoksay leftToInner', anahtar: 'kurallar' },
  en: { dosya: 'rules.html', diger: 'kurallar.html', digerAd: 'Türkçe', uyg: 'Query Map', baslik: 'Rules', acik: 'Query Map SQL rules: why each warning appears, code that triggers it, code that does not, and the suggestion.', geri: './?lang=en', giris: n => `${n} rules. Each one shows why it warns, code that triggers it and code that does not. A warning means "look here": the query is never run and your data is never read.`, onem: 'High: the result is wrong or the query fails. Medium: the result is probably not what was meant. Info: the result does not change; speed and readability. A speed warning becomes medium when the schema has an index that starts with that column.', ara: 'Search rules', bos: 'No rule matches this word.', high: 'High', mid: 'Medium', info: 'Info', kotu: 'Triggers the warning', iyi: 'No warning', oneri: 'Suggestion', ekip: 'Team rules', ekipAcik: 'These are team habits, not errors. They are off by default and do not affect the score. Turn them on group by group in the rule settings.', kapat: 'To turn a rule off or change its severity, put a .sorgu-haritasi.json file in the root folder:', satir: 'To silence one line, write this above it:', kapali: 'off', yorum: 'query-map: ignore leftToInner', anahtar: 'rules' }
};
export function sayfa(lang, K = kurallar()) {
  const m = M[lang], dolu = K.filter(k => k.S);
  const kart = k => { const s = k.S[lang]; return `<article class="kural" id="${k.rule}"><header><span class="sev ${k.sev}">${m[k.sev]}</span><h3>${esc(ruleLabel(k.rule, lang))}</h3><a class="kk" href="#${k.rule}"><code>${k.rule}</code></a></header>
<p>${esc(s.why)}</p>
${!s.sql ? '' : `<div class="ikili"><div><h4>${m.kotu} · ${DIYALEKT[k.d]}</h4><pre>${esc(s.sql)}</pre></div>${s.iyi ? `<div><h4>${m.iyi}</h4><pre>${esc(s.iyi)}</pre></div>` : ''}</div>
`}<p class="fix"><b>${m.oneri}:</b> ${esc(s.fix)}</p></article>`; };
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${m.baslik} · ${m.uyg}</title>
<meta name="description" content="${esc(m.acik)}">
<link rel="canonical" href="https://sorgu-haritasi.ysfdurak.com/${m.dosya.replace('.html', '')}">
<link rel="alternate" hreflang="tr" href="https://sorgu-haritasi.ysfdurak.com/kurallar"><link rel="alternate" hreflang="en" href="https://sorgu-haritasi.ysfdurak.com/rules">
<link rel="apple-touch-icon" href="ikon/192.png"><link rel="stylesheet" href="fonts/fonts.css"><link rel="stylesheet" href="app.css"><link rel="stylesheet" href="kurallar.css"></head>
<body><div class="wrap">
<nav class="bar"><a href="${m.geri}">${m.uyg}</a><a href="${m.diger}" hreflang="${lang === 'tr' ? 'en' : 'tr'}" lang="${lang === 'tr' ? 'en' : 'tr'}">${m.digerAd}</a></nav>
<header class="kbas"><h1>${m.baslik}</h1><p>${m.giris(dolu.length)}</p><p class="muted">${m.onem}</p>
<label class="kara"><span>${m.ara}</span><input type="search" id="ara" autocomplete="off"></label><p id="bos" role="status" hidden>${m.bos}</p></header>
<main class="kliste">
${dolu.map(kart).join('\n')}
</main>
<section class="kekip"><h2>${m.ekip}</h2><p>${m.ekipAcik}</p>
${EK_GRUP.map(g => `<details><summary>${esc(EK_GRUP_AD[lang][g])} (${Object.values(EK).filter(v => v[0] === g).length})</summary><ul>${Object.entries(EK).filter(([, v]) => v[0] === g).map(([k]) => `<li id="${k}"><code>${k}</code> ${esc(ruleLabel(k, lang))}</li>`).join('')}</ul></details>`).join('\n')}
<h2>${lang === 'tr' ? 'Kuralı kapatma' : 'Turning a rule off'}</h2><p>${m.kapat}</p><pre>{ "${m.anahtar}": { "leftToInner": "${m.kapali}" } }</pre><p>${m.satir}</p><pre>-- ${m.yorum}</pre></section>
<footer class="bar"><a href="https://github.com/ysfdurak/sorgu-haritasi">GitHub</a><a href="https://ysfdurak.com">ysfdurak.com</a></footer>
</div><script src="js/kurallar.js" type="module"></script></body></html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const K = kurallar(), bos = K.filter(k => !k.S).map(k => k.rule); let hata = 0;
  if (bos.length) { console.error('Örneği olmayan kural: ' + bos.join(', ')); hata = 1; }
  for (const lang of ['tr', 'en']) { const y = path.join(KOK, 'web', M[lang].dosya), yeni = sayfa(lang, K); let eski = ''; try { eski = readFileSync(y, 'utf8'); } catch { /* ilk yazım */ }
    if (process.argv.includes('--yaz')) writeFileSync(y, yeni); else if (eski !== yeni) { console.error(`web/${M[lang].dosya} güncel değil: node tools/kural-sayfasi.mjs --yaz`); hata = 1; } }
  console.log(`${K.length - bos.length} kural sayfası`); process.exitCode = hata;
}
