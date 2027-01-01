// MCP protokol testi: sunucuyu gerçekten başlatır, dört aracı çağırır; izinli klasör ve üzerine yazma korumaları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { sampleSql } from '../web/js/sample.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(here, '../mcp/package.json'));
const { Client } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/client')).href);
const { StdioClientTransport } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/client/stdio')).href);

test('MCP: harita, köken (iki yön), riskler, belge; korumalar', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sorgu-'));
  const f = path.join(dir, 'depo_performans.sql');
  await writeFile(f, '﻿' + sampleSql('tr'));
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '../mcp/server.mjs'), dir] }));
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { text: r.content[0].text, err: !!r.isError }; };
  try {
    assert.deepEqual((await client.listTools()).tools.map(x => x.name).sort(), ['belge_kaydet', 'duzeltilmis_sql', 'powerbi_etkisi', 'proje_tara', 'riskleri_listele', 'sema_sorgusu', 'sorgu_haritasi', 'surum_karsilastir', 'sutun_kokeni', 'tablo_etkisi', 'zinciri_izle']);
    const m = await call('sorgu_haritasi', { dosya: f });
    assert.match(m.text, /Bu sorgu 6 tablodan 4 CTE üzerinden 8 sütun üretiyor/);
    assert.match(m.text, /hedefler \[LEFT JOIN: hd\.depo_kodu = tp\.depo_kodu/);
    assert.match(m.text, /saatlik_verim \(hesap\) ← wms\.toplama_gorevi \(satır sayımı\), wms\.toplama_gorevi\.baslangic_zamani/);
    const up = await call('sutun_kokeni', { dosya: f, sutun: 'saatlik_verim' });
    assert.match(up.text, /toplama\.calisma_saati \(toplama fonksiyonu\): `SUM\(DATEDIFF/);
    const down = await call('sutun_kokeni', { dosya: f, sutun: 'wms.toplama_gorevi.bitis_zamani', yon: 'asagi' });
    assert.match(down.text, /- gun\n/); assert.match(down.text, /WHERE · toplama/);
    const rk = await call('riskleri_listele', { sql: sampleSql('en'), dil: 'en', en_az: 'high' });
    assert.match(rk.text, /LEFT JOIN is effectively an INNER JOIN: hd \(targets\)/);
    assert.equal((rk.text.match(/^- \*\*/gm) || []).length, 1);
    const hedef = path.join(dir, 'belge.md');
    assert.match((await call('belge_kaydet', { dosya: f, hedef })).text, /Kaydedildi/);
    assert.match(await readFile(hedef, 'utf8'), /## Çıktı sütunları ve kökeni/);
    const again = await call('belge_kaydet', { dosya: f, hedef });
    assert.ok(again.err || /üzerine yazılmaz/.test(again.text));
    const out = await call('sorgu_haritasi', { dosya: path.join(os.tmpdir(), 'baska.sql') });
    assert.ok(out.err);
    // Kanıtsız "değişken" kararı dört yanıtta da söylenir, iki dilde
    const V = { sql: "CREATE PROCEDURE p(durum VARCHAR2) IS BEGIN INSERT INTO h(a) SELECT s.tutar FROM satis s WHERE durum = 'A'; END;\n/", diyalekt: 'oracle' }, not = /durum: sütun sayıldı; emin olmak için şemayı yapıştırın/;
    for (const [ad, ek] of [['sorgu_haritasi', {}], ['sutun_kokeni', { sutun: 'a' }], ['riskleri_listele', {}], ['sutun_kokeni', { sutun: 'satis.durum', yon: 'asagi' }]]) assert.match((await call(ad, { ...V, ...ek })).text, not, ad);
    assert.match((await call('sorgu_haritasi', { ...V, dil: 'en' })).text, /durum: treated as a column; paste the schema to be sure/);
    assert.doesNotMatch((await call('sorgu_haritasi', { ...V, sema: 'CREATE TABLE satis (tutar number, durum varchar2(9));' })).text, not);
    // Proje özeti ve raporu da söyler; tablo tanımı klasöre eklenince söylemez
    const pd = await mkdtemp(path.join(dir, 'proje-')); await writeFile(path.join(pd, 'yordam.sql'), V.sql.replace('(durum VARCHAR2)', '(durum VARCHAR2, p_x NUMBER)').replace("= 'A'", "= 'A' AND s.tur = p_x"));
    const tara = async (ek = {}) => (await call('proje_tara', { klasor: pd, diyalekt: 'oracle', ...ek })).text, ozet = /1 dosyada karar şemasız verildi[^\n]*\n- yordam\.sql: durum \(sütun sayıldı, satır 1\) · p_x \(değişken sayıldı, satır 1\)/;
    assert.match(await tara({ rapor: path.join(pd, 'rapor.md') }), ozet); assert.match(await readFile(path.join(pd, 'rapor.md'), 'utf8'), /## Yordam değişkeni mi, sütun mu[^]*- yordam\.sql: durum \(sütun sayıldı/);
    assert.match(await tara({ dil: 'en' }), /- yordam\.sql: durum \(treated as a column, line 1\) · p_x \(treated as a variable, line 1\)/);
    await writeFile(path.join(pd, 'tablo.sql'), 'CREATE TABLE satis (tutar number, tur number, durum varchar2(9));'); assert.doesNotMatch(await tara(), /Yordam değişkeni mi/);
    const bad = await call('sorgu_haritasi', { dosya: path.join(dir, 'x.exe') });
    assert.ok(bad.err && /\.sql/.test(bad.text));
  } finally { await client.close(); }
});

// 0.4.0: düzeltilmiş SQL, proje taraması, tablo etkisi (gerçek MCP çağrısıyla)
test('MCP: duzeltilmis_sql, proje_tara, tablo_etkisi; rapor üzerine yazılmaz, klasör dışı reddedilir', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sorgu-proje-'));
  const { mkdir } = await import('node:fs/promises');
  await mkdir(path.join(dir, 'tablolar')); await mkdir(path.join(dir, 'yordamlar'));
  await writeFile(path.join(dir, 'tablolar', 'siparis.sql'), 'CREATE TABLE satis.Siparis (SiparisId int NOT NULL PRIMARY KEY, MusteriId int NOT NULL, Tutar decimal(12,2) NULL, Adet int NOT NULL);');
  await writeFile(path.join(dir, 'yordamlar', 'yukle.sql'), "CREATE PROCEDURE etl.usp_Yukle AS INSERT INTO satis.Siparis (SiparisId, MusteriId, Tutar, Adet) SELECT Id, MusteriId, Tutar, Adet FROM stg.Siparis;");
  await writeFile(path.join(dir, 'yordamlar', 'ozet.sql'), "CREATE PROCEDURE rapor.usp_Ozet AS INSERT INTO rapor.MusteriOzet (MusteriId, OrtAdet) SELECT MusteriId, AVG(Adet) FROM satis.Siparis GROUP BY MusteriId;");
  await writeFile(path.join(dir, 'yordamlar', 'pano.sql'), "SELECT m.MusteriId, m.OrtAdet FROM rapor.MusteriOzet m ORDER BY 2 DESC; EXEC rapor.usp_Ozet;");
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '../mcp/server.mjs'), dir] }));
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { text: r.content[0].text, err: !!r.isError }; };
  try {
    const fx = await call('duzeltilmis_sql', { sql: "SELECT ad + ' ' + soyad AS tam, SUM(t) / SUM(a) AS b FROM m WHERE tel = NULL GROUP BY ad, soyad" });
    assert.match(fx.text, /1 öneri uygulandı/); assert.match(fx.text, /NULLIF\(SUM\(a\), 0\)/);
    // Sonucu değiştiren öneriler SQL'e yazılmaz, altında listelenir
    const [sqlMetni, elle] = fx.text.split('```sql')[1].split('```'); assert.match(sqlMetni, /tel = NULL/); assert.match(elle, /Sonucu değiştirebilen 2 öneri topluca uygulanmaz/); assert.match(elle, /`tel = NULL` → `tel IS NULL`/);
    const pr = await call('proje_tara', { klasor: dir });
    assert.match(pr.text, /4 dosya/); assert.match(pr.text, /1 tablo tanımı şema olarak/);
    assert.match(pr.text, /Tamsayı ortalaması: 1/, 'tablo tanımı başka dosyada olsa da AVG(int) bulunur');
    const im = await call('tablo_etkisi', { klasor: dir, tablo: '[satis].[Siparis]' });
    assert.match(im.text, /yukle\.sql.*INSERT/); assert.match(im.text, /Doğrudan okuyan dosyalar \(1\)[\s\S]*ozet\.sql/);
    assert.match(im.text, /Dolaylı etki \(1\)[\s\S]*pano\.sql · 2\. halka · rapor\.musteriozet üzerinden/);
    const rapor = path.join(dir, 'rapor.md');
    assert.match((await call('proje_tara', { klasor: dir, rapor })).text, /Rapor kaydedildi/);
    assert.match(await readFile(rapor, 'utf8'), /## Tablolar: kim yazıyor, kim okuyor/);
    const again = await call('proje_tara', { klasor: dir, rapor });
    assert.ok(again.err || /üzerine yazılmaz/.test(again.text));
    assert.ok((await call('proje_tara', { klasor: os.tmpdir() })).err, 'izinli klasör dışı reddedilir');
    const df = await call('surum_karsilastir', { eski_sql: 'SELECT a.x FROM a LEFT JOIN b ON b.id = a.id', sql: 'SELECT a.x FROM a JOIN b ON b.id = a.id WHERE a.y = 1' });
    assert.match(df.text, /Satır sayısını etkileyebilecek 2 değişiklik/); assert.match(df.text, /Join türü değişti: b \(LEFT → INNER\)/); assert.match(df.text, /Yeni filtre \(WHERE\): a\.y = 1/);
  } finally { await client.close(); }
});

// Yanlış yazılan alan sessizce yok sayılırsa araç başka bir işi yapıp başarılı görünür (MCP turu, 24 Aralık 2026).
test('MCP: her araç tanınmayan alanı reddeder ve geçerli alanları söyler', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, '../mcp/server.mjs'), os.tmpdir()] }));
  try {
    for (const { name } of (await client.listTools()).tools) {
      const r = await client.callTool({ name, arguments: { boyle_bir_alan_yok: 1 } });
      assert.ok(r.isError && /boyle_bir_alan_yok/.test(r.content[0].text) && /Geçerli alanlar/.test(r.content[0].text), name + ': ' + r.content[0].text.slice(0, 200));
    }
  } finally { await client.close(); }
});
