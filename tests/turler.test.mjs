// 0.4.0: şemadan sütun türü, NULL olabilirlik ve anahtar. Türe dayanan kurallar şema yokken susar;
// şema verilince belirsiz "bilgi" notları kesinleşir ya da kalkar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';

const SEMA = `CREATE TABLE dbo.Satis (SatisId int IDENTITY(1,1) NOT NULL PRIMARY KEY, MusteriId int NOT NULL, Kod varchar(20) NOT NULL,
  Adet int NOT NULL, Tutar decimal(12,2) NULL, Tarih datetime2 NOT NULL, Iade bit NOT NULL);
CREATE TABLE dbo.Musteri (MusteriId int NOT NULL, Ad nvarchar(50) NOT NULL, IkinciAd nvarchar(50) NULL, Soyad nvarchar(50) NOT NULL,
  Tel varchar(20) NULL, VergiNo varchar(11) NULL, CONSTRAINT PK_M PRIMARY KEY (MusteriId));`;
const kurallar = (q, schema = SEMA, d = 'tsql') => run(q, { dialect: d, schema }).findings.map((f) => `${f.rule}:${f.sev}`);

test('türe dayanan 3 kural: bulmalı / bulmamalı', () => {
  const ornek = [
    ['SELECT AVG(Adet) AS OrtAdet FROM dbo.Satis', 'avgInt:mid'],
    ['SELECT AVG(Tutar) AS Ort FROM dbo.Satis', null],
    ['SELECT SatisId FROM dbo.Satis WHERE Kod = 12345', 'implicitConv:mid'],
    ["SELECT SatisId FROM dbo.Satis WHERE Kod = N'ABC'", 'implicitConv:mid'],
    ["SELECT SatisId FROM dbo.Satis WHERE Kod = 'ABC'", null],
    ['SELECT s.SatisId FROM dbo.Satis s JOIN dbo.Musteri m ON m.VergiNo = s.MusteriId', 'implicitConv:mid'],
    ['SELECT SatisId, ROW_NUMBER() OVER (PARTITION BY MusteriId ORDER BY Tarih DESC) rn FROM dbo.Satis', 'rowNumberTie:info'],
    ['SELECT SatisId, ROW_NUMBER() OVER (PARTITION BY MusteriId ORDER BY Tarih DESC, SatisId DESC) rn FROM dbo.Satis', null],
  ];
  for (const [q, beklenen] of ornek) {
    const f = kurallar(q).filter((x) => /avgInt|implicitConv|rowNumberTie/.test(x));
    if (beklenen) assert.ok(f.includes(beklenen), `${q} → ${f}`); else assert.deepEqual(f, [], q);
  }
  // şema yokken hiçbiri çıkmaz (tahmin edilmez)
  assert.deepEqual(kurallar('SELECT AVG(Adet) FROM dbo.Satis WHERE Kod = 12345', '').filter((x) => /avgInt|implicitConv/.test(x)), []);
});

// Beklenenler: SQL Server AVG(int) → int (belge). SQLite ve PostgreSQL çalıştırılarak denendi: 2, 3, 3 → 2,667. MySQL DECIMAL, Databricks DOUBLE,
// Snowflake ve Oracle belge örneğinde kesirli sonuç. BigQuery doğrulanmadı; orada uyarı eskiden de yoktu, davranış değişmedi.
test('AVG(tamsayı) uyarısı SQL Server\'da çıkar, SQLite\'ta çıkmaz; tamsayı bölme uyarısı kendi lehçelerinde durur', () => {
  const sema = 'CREATE TABLE siparis (id INTEGER NOT NULL, adet INTEGER NOT NULL, musteri INTEGER NOT NULL)';
  const cikar = (d, q, kural) => kurallar(q, sema, d).includes(kural);
  const LEHCE = ['tsql', 'postgres', 'mysql', 'oracle', 'bigquery', 'sqlite', 'snowflake', 'databricks'];
  for (const q of ['SELECT AVG(adet) AS ort FROM siparis', 'SELECT musteri, AVG(s.adet) AS ort FROM siparis s GROUP BY musteri', 'SELECT musteri FROM siparis GROUP BY musteri HAVING AVG(adet) > 2'])
    assert.deepEqual(LEHCE.filter((d) => cikar(d, q, 'avgInt:mid')), ['tsql'], q);
  for (const q of ['SELECT SUM(adet) / COUNT(*) AS oran FROM siparis', 'SELECT adet / musteri AS oran FROM siparis'])
    assert.deepEqual(LEHCE.filter((d) => cikar(d, q, 'intDivision:mid')), ['tsql', 'postgres', 'sqlite'], q);
  const f = run('SELECT AVG(adet) AS ort FROM siparis', { dialect: 'tsql', schema: sema }).findings.find((x) => x.rule === 'avgInt');
  for (const dil of ['tr', 'en']) assert.doesNotMatch(JSON.stringify(findingText(f, dil)), /SQLite/, 'metin de yanlış lehçeyi anmaz: ' + dil);
});

test('şema belirsiz notları kesinleştirir: NOT NULL susar, NULL olabilen orta riske çıkar', () => {
  assert.ok(!kurallar("SELECT Ad + ' ' + Soyad AS Tam FROM dbo.Musteri").some((x) => x.startsWith('nullConcat')));
  assert.ok(kurallar("SELECT Ad + ' ' + IkinciAd + ' ' + Soyad AS Tam FROM dbo.Musteri").includes('nullConcat:mid'));
  assert.ok(kurallar("SELECT Ad + ' ' + IkinciAd AS Tam FROM dbo.Musteri", '').includes('nullConcat:info'), 'şemasız: bilgi');
  assert.ok(kurallar('SELECT COUNT(Tel) AS TelSayisi FROM dbo.Musteri').includes('countColumn:mid'));
  assert.ok(!kurallar('SELECT COUNT(Ad) AS Sayi FROM dbo.Musteri').some((x) => x.startsWith('countColumn')));
  assert.ok(kurallar('SELECT SUM(Iade) / COUNT(*) AS IadeOrani FROM dbo.Satis').includes('intDivision:mid'), 'bit sütun: kesin');
  assert.ok(!kurallar('SELECT SUM(Tutar) / COUNT(*) AS Ort FROM dbo.Satis').some((x) => x.startsWith('intDivision')), 'decimal: bölme doğru');
});

test('INFORMATION_SCHEMA.COLUMNS çıktısı türleri de taşır; metinler iki dilde var', () => {
  const IS = 'TABLE_SCHEMA\tTABLE_NAME\tCOLUMN_NAME\tDATA_TYPE\tIS_NULLABLE\ndbo\tMusteri\tAd\tnvarchar\tNO\ndbo\tMusteri\tIkinciAd\tnvarchar\tYES\ndbo\tMusteri\tVergiNo\tvarchar\tYES';
  const r = run("SELECT Ad + ' ' + IkinciAd AS T FROM dbo.Musteri WHERE VergiNo = 123", { dialect: 'tsql', schema: IS });
  const k = r.findings.map((f) => `${f.rule}:${f.sev}`);
  assert.ok(k.includes('nullConcat:mid') && k.includes('implicitConv:mid'), k.join());
  for (const f of r.findings) for (const l of ['tr', 'en']) { const t = findingText(f, l); assert.ok(t.title && t.why && t.fix); }
});
