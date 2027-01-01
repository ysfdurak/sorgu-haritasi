// SSMS menü komutu (0.12.0): Output penceresine yazılan satırlar, dosya okuma, kod sayfası ve haritaya gömülen sorgu
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calistir, kodla, argOku, sayfaYaz, ayarBul } from '../ssms/src/ssms.mjs';
import { cozMetin } from '../web/js/readers.js';

const K = fs.mkdtempSync(path.join(os.tmpdir(), 'ssms ')); process.env.LOCALAPPDATA = path.join(K, 'yerel');
fs.writeFileSync(path.join(K, 'harita-kalip.html'), '<script type="application/json" id="ilkSorgu">/*ILK_SORGU*/</script>');
const SQL = "SELECT s.id, COALESCE(m.ad, N'yok') AS ad\r\nFROM siparis s\r\n  LEFT JOIN müşteri m ON m.id = s.musteri_id\r\nWHERE m.şehir = N'İzmir'\r\nGO\r\nDELETE FROM stok;\r\n";
const kos = (icerik, ek = [], ad = 'rapor 1.sql') => {
  const d = path.join(K, ad); if (icerik !== null) fs.writeFileSync(d, icerik);
  let cikti = [], acilan = null; const kod = calistir([d, '--dil', 'tr', ...ek], { kok: K, yaz: l => { cikti = l; }, ac: h => { acilan = h; } });
  return { kod, metin: cikti.join('\n'), acilan, d };
};

test('bulgu satırı dosya(satır,sütun): biçiminde, önemliden başlayarak; harita açılır', () => {
  const r = kos(SQL, ['--harita', 'evet']);
  assert.equal(r.kod, 0);
  assert.ok(r.metin.includes(`${r.d}(4,1): warning leftToInner: [Yüksek]`), r.metin);
  assert.ok(r.metin.includes(`${r.d}(6,1): warning dmlNoWhere: [Yüksek]`), r.metin);
  assert.ok(r.metin.includes('2 yüksek, 0 orta'));
  const g = JSON.parse(/id="ilkSorgu">([\s\S]*)<\/script>/.exec(fs.readFileSync(r.acilan, 'utf8'))[1]);
  assert.deepEqual([g.sql, g.dil, g.diyalekt, g.dosya], [SQL, 'tr', 'tsql', 'rapor 1.sql']);
});
test("SSMS'in kaydettiği dört biçim aynı okunur: UTF-8, UTF-8 imzalı, Unicode (UTF-16), Windows-1254", () => {
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(SQL, 'utf16le')]);
  const be = Buffer.from(u16); be.swap16();
  const w1254 = Buffer.from([...SQL].map(h => ({ 'ş': 0xFE, 'İ': 0xDD, 'ü': 0xFC }[h] ?? h.charCodeAt(0))));
  for (const b of [Buffer.from(SQL), Buffer.from('\ufeff' + SQL), u16, be, Buffer.from(SQL, 'utf16le'), w1254]) assert.equal(cozMetin(b), SQL);
});
test('kaydedilmemiş, boş ya da olmayan dosyada ne yapılacağı yazılır, harita açılmaz', () => {
  for (const r of [kos(''), kos('  \r\n'), kos(null, [], 'yok.sql')]) { assert.equal(r.kod, 2); assert.match(r.metin, /Ctrl\+S/); assert.equal(r.acilan, null); }
  let c; assert.equal(calistir(['', '--dil', 'en'], { kok: K, yaz: l => { c = l; }, ac() {} }), 2); assert.match(c.join(), /Save the query/);
});
test('okunamayan parça söylenir, temiz denmez', () => {
  const r = kos('SELECT a FROM t WHERE (a = ;\r\n'); assert.match(r.metin, /okunamadı/); assert.doesNotMatch(r.metin, /bulunmadı/);
  assert.match(kos('SELECT t.a FROM dbo.t AS t;').metin, /risk kalıbı bulunmadı/);
});
test('tarayıcı yalnız istenince açılır; şema ve ekip ayarı kullanılır', () => {
  assert.equal(kos(SQL).acilan, null); assert.equal(kos(SQL, ['--map', 'no']).acilan, null); assert.ok(kos(SQL, ['--map', 'yes']).acilan);
  fs.mkdirSync(path.join(K, 'yerel', 'QueryMap'), { recursive: true });
  const s = path.join(K, 'yerel', 'QueryMap', 'sema.csv'); fs.writeFileSync(s, 'TABLE_SCHEMA;TABLE_NAME;COLUMN_NAME;DATA_TYPE;IS_NULLABLE\r\ndbo;siparis;id;int;NO\r\n');
  assert.match(kos(SQL).metin, /Şema: 1 tablo \(sema\.csv\)/); fs.rmSync(s);
  const a = path.join(K, '.sorgu-haritasi.json'); fs.writeFileSync(a, '{"kurallar":{"dmlNoWhere":"kapali"}}');
  assert.doesNotMatch(kos(SQL).metin, /dmlNoWhere/); assert.equal(ayarBul(path.join(K, 'x.sql')), a); fs.rmSync(a);
});
test('sorgudaki </script> ve özel satır ayıraçları sayfayı bozmaz', () => {
  const v = { sql: "SELECT '</script><img src=x onerror=alert(1)>$&\u2028'" }, h = sayfaYaz('<script>/*ILK_SORGU*/</script>', v);
  assert.equal(h.match(/<\/script>/g).length, 1); assert.deepEqual(JSON.parse(h.slice(8, -9)), v);
});
test('Türkçe harfler 857 ve 1254 kod sayfasında doğru, 437 sayfasında sade harfle yazılır', () => {
  const m = 'İşğüöçı ŞĞ · 1 → 2';
  assert.deepEqual([...kodla('İşığ', 857)], [0x98, 0x9F, 0x8D, 0xA7]); assert.deepEqual([...kodla('İşığ', 1254)], [0xDD, 0xFE, 0xFD, 0xF0]);
  assert.equal(kodla(m, 437).toString('latin1'), 'Isguoci SG - 1 -> 2'); assert.equal(kodla(m, 65001).toString('utf8'), m);
});
test('en önemli bulgu ve özet çıktının sonunda, açıklama satırları kısa', () => {
  const l = kos(SQL).metin.split('\n'), son = l.findIndex(x => x.startsWith('Özet:'));
  assert.ok(son > l.findIndex(x => x.includes('leftToInner')) && son >= l.length - 3); assert.match(l[son + 1], /kaydı okundu/); assert.ok(l.filter(x => x.startsWith('    ')).every(x => x.length <= 145));
  assert.equal(kodla('şı', 1200).toString('utf16le'), 'şı');
});
test('tırnaksız $(ItemPath) boşlukta bölünse de yol birleşir', () => { assert.deepEqual(argOku(['C:\\Ra', 'por.sql', '--dil', 'tr']), { o: { dil: 'tr' }, dosya: 'C:\\Ra por.sql' }); });
test('kurulum sayfasının CSP özeti sayfadaki betikle aynı (betik değişince özet de değişmeli)', () => {
  // KURULUM.html 'unsafe-inline' yerine betiğin sha256 özetine izin verir. Betik değişip özet kalırsa tarayıcı betiği
  // çalıştırmaz: dil düğmesi ve Kopyala ölür. Yeni özet: bu testin hata iletisinde.
  const h = fs.readFileSync(new URL('../ssms/paket/KURULUM.html', import.meta.url), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(h)[1];
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  // Betikler düzenli ifadeyle değil indexOf ile ayrılır (CodeQL "bad HTML filtering regexp"); büyük harfli etiket de sayılır
  const kucuk = h.toLowerCase(), betikler = [];
  for (let i = kucuk.indexOf('<script'); i >= 0; i = kucuk.indexOf('<script', i + 1)) {
    const bas = kucuk.indexOf('>', i) + 1, son = kucuk.indexOf('</script', bas);
    betikler.push(`'sha256-${crypto.createHash('sha256').update(h.slice(bas, son < 0 ? h.length : son), 'utf8').digest('base64')}'`);
  }
  assert.equal(betikler.length, 1, 'satır içi betik sayısı değişti; her biri için CSP özeti gerekir');
  const izin = (/script-src ([^;]+)/.exec(csp) || [, ''])[1].trim().split(/\s+/).filter(s => s.startsWith("'sha256-"));
  assert.deepEqual(izin, betikler, `CSP script-src şu olmalı: ${betikler.join(' ')}`);
});
