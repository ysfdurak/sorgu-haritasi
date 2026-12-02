// 0.5.0: iş zekâsı çekirdeği — çift sayım, kontrol sorguları, metrik tutarlılığı, sütun düzeyinde proje etkisi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { runProject, impactOf, projectMarkdown } from '../web/js/project.js';

const SEMA = `CREATE TABLE dbo.Siparis (SiparisId int NOT NULL PRIMARY KEY, MusteriId int, Tutar decimal(12,2));
CREATE TABLE dbo.SiparisSatir (SatirId int NOT NULL PRIMARY KEY, SiparisId int NOT NULL, UrunId int, Adet int);
CREATE TABLE dbo.Musteri (MusteriId int NOT NULL PRIMARY KEY, Ad nvarchar(50));`;
const fan = (q, schema = '') => run(q, { dialect: 'tsql', schema }).findings.filter((f) => f.rule === 'fanOut').map((f) => f.sev);

test('çift sayım: başlık tutarı detayla join\'lenip toplanınca', () => {
  const q = 'SELECT s.MusteriId, SUM(s.Tutar) AS Ciro, SUM(ss.Adet) AS Adet FROM dbo.Siparis s JOIN dbo.SiparisSatir ss ON ss.SiparisId = s.SiparisId GROUP BY s.MusteriId';
  assert.deepEqual(fan(q), ['mid'], 'şemasız: ad kalıbıyla');
  assert.deepEqual(fan(q, SEMA), ['high'], 'şemalı: anahtar kapsanmıyor, kesin');
  assert.deepEqual(fan('SELECT m.Ad, SUM(s.Tutar) AS Ciro FROM dbo.Siparis s JOIN dbo.Musteri m ON m.MusteriId = s.MusteriId GROUP BY m.Ad', SEMA), [], 'boyut tablosu anahtarla join: çoğalma yok');
  assert.deepEqual(fan('SELECT m.Ad, SUM(s.Tutar) AS Ciro FROM dbo.Siparis s JOIN dbo.Musteri m ON m.MusteriId = s.MusteriId GROUP BY m.Ad'), [], 'şemasız boyut join');
  assert.deepEqual(fan('SELECT s.MusteriId, SUM(ss.Adet) FROM dbo.Siparis s JOIN dbo.SiparisSatir ss ON ss.SiparisId = s.SiparisId GROUP BY s.MusteriId'), [], 'detayın kendi adedi toplanıyor: doğru');
  assert.deepEqual(fan('SELECT s.MusteriId, MAX(s.Tutar) FROM dbo.Siparis s JOIN dbo.SiparisSatir ss ON ss.SiparisId = s.SiparisId GROUP BY s.MusteriId'), [], 'MAX çoğalmadan etkilenmez');
  const f = run(q, { dialect: 'tsql' }).findings.find((x) => x.rule === 'fanOut');
  assert.match(f.params.check, /GROUP BY ss\.SiparisId\s+HAVING COUNT\(\*\) > 1/);
});

test('kontrol sorguları: üretilir ve aynı diyalektte hatasız okunur', () => {
  const ornek = [
    ['tsql', 'SELECT a.Id, b.X FROM A a LEFT JOIN B b ON b.AId = a.Id WHERE b.Durum = 1', 'leftToInner', /NOT EXISTS \(SELECT 1 FROM B b WHERE b\.AId = a\.Id AND b\.Durum = 1\)/],
    ['tsql', 'SELECT Id FROM M WHERE Id NOT IN (SELECT MusteriId FROM S)', 'notInNull', /WHERE q\.MusteriId IS NULL/],
    ['tsql', 'SELECT b, SUM(t) / SUM(a) AS birim FROM s GROUP BY b', 'divZero', /HAVING SUM\(a\) = 0/],
    ['postgres', "SELECT ad || ' ' || soyad AS tam FROM m WHERE aktif", 'nullConcat', /\(aktif\) AND \(ad IS NULL OR soyad IS NULL\)/],
    ['tsql', 'SELECT COUNT(tel) AS sayi FROM m', 'countColumn', /COUNT\(\*\) AS satir, COUNT\(tel\) AS dolu/],
    ['tsql', "SELECT x FROM S WHERE S.KayitZamani BETWEEN '2026-01-01' AND '2026-01-31'", 'betweenDate', /> '2026-01-31' AND S\.KayitZamani < '2026-02-01'/],
    ['tsql', 'DELETE FROM dbo.Log', 'dmlNoWhere', /COUNT\(\*\) AS etkilenecek_satir FROM dbo\.Log/],
    ['tsql', 'MERGE dbo.M AS h USING (SELECT Id FROM stg.M WHERE Aktif = 1) AS k ON h.Id = k.Id WHEN NOT MATCHED BY SOURCE THEN DELETE;', 'mergeDeleteBySource', /FROM dbo\.M AS h\s+WHERE NOT EXISTS \(SELECT 1 FROM \(SELECT Id FROM stg\.M WHERE Aktif = 1\) AS k WHERE h\.Id = k\.Id\)/],
  ];
  for (const [d, q, kural, re] of ornek) {
    const f = run(q, { dialect: d }).findings.find((x) => x.rule === kural);
    assert.ok(f && f.params.check, `${kural} kontrol sorgusu yok`);
    assert.match(f.params.check, re, kural);
    const c = run(f.params.check, { dialect: d });
    assert.deepEqual(c.issues.filter((i) => ['unexpected', 'expected', 'unsupported'].includes(i.code)), [], `${kural}: ${f.params.check}`);
  }
});

const PROJE = [
  { name: 'tablolar.sql', sql: 'CREATE TABLE satis.Siparis (SiparisId int PRIMARY KEY, MusteriId int, Tutar decimal(12,2), Iade decimal(12,2), Tarih date);' },
  { name: 'ozet.sql', sql: 'INSERT INTO rapor.MusteriOzet (MusteriId, Ciro) SELECT MusteriId, SUM(Tutar) FROM satis.Siparis GROUP BY MusteriId' },
  { name: 'pano.sql', sql: 'SELECT o.MusteriId, o.Ciro FROM rapor.MusteriOzet o' },
  { name: 'aylik.sql', sql: 'SELECT MONTH(Tarih) ay, SUM(Tutar - Iade) AS Ciro FROM satis.Siparis GROUP BY MONTH(Tarih)' },
  { name: 'bolge.sql', sql: 'SELECT b.Bolge, SUM(s.Tutar) AS ciro FROM satis.Siparis s JOIN bolge b ON b.MusteriId = s.MusteriId GROUP BY b.Bolge' },
  { name: 'kanal.sql', sql: 'SELECT SUM(w.Tutar) AS Ciro FROM web.Siparis w' },
];

test('metrik tutarlılığı: aynı ad, farklı formül; kaynak farkı ayrı türde', () => {
  const p = runProject(PROJE, { dialect: 'tsql' });
  const ciro = p.metrics.find((m) => m.norm === 'ciro');
  assert.ok(ciro, 'Ciro farklı tanımlı bulunmalı');
  assert.equal(ciro.type, 'formula');
  assert.deepEqual(ciro.variants.map((v) => v.expr).sort(), ['SUM(Tutar - Iade)', 'SUM(Tutar)', 'SUM(w.Tutar)'].sort());
  assert.equal(p.totals.metricsInconsistent, 1);
  // genel adlar ve satır dönüşümleri metrik sayılmaz
  const p2 = runProject([{ name: 'a.sql', sql: 'SELECT SUM(x) AS agg1, ISNULL(y, 0) AS Tutar FROM t' }, { name: 'b.sql', sql: 'SELECT SUM(z) AS agg1, COALESCE(y, 1) AS Tutar FROM t' }], { dialect: 'tsql' });
  assert.equal(p2.metrics.length, 0);
});

test('sütun düzeyinde etki: okuyanlar, türeyen sütunlar, dolaylı halkalar', () => {
  const p = runProject(PROJE, { dialect: 'tsql' });
  const n = (i) => PROJE[i].name;
  const tutar = impactOf(p, 'satis.siparis.tutar');
  assert.ok(tutar.column);
  assert.deepEqual(tutar.readers.map((r) => n(r.file)).sort(), ['aylik.sql', 'bolge.sql', 'ozet.sql']);
  assert.deepEqual(tutar.derived.map((d) => d.col), ['rapor.musteriozet.ciro']);
  assert.ok(tutar.chain.some((c) => n(c.file) === 'pano.sql' && c.depth === 2));
  const iade = impactOf(p, '[satis].[Siparis].[Iade]');
  assert.deepEqual(iade.readers.map((r) => n(r.file)), ['aylik.sql'], 'yalnız iadeyi okuyan dosya: tablo düzeyinden dar');
  assert.ok(!impactOf(p, 'satis.siparis').column, 'tablo adı verilince tablo düzeyi');
});

test('proje raporunda kaçışlama: dosya ve metrik adlarındaki etiketler çalışmaz', () => {
  const p = runProject([{ name: '<img src=x onerror=alert(1)>.sql', sql: 'SELECT SUM([<script>]) AS [<b>x</b>] FROM t' }, { name: 'b.sql', sql: 'SELECT SUM(y) AS [<b>x</b>] FROM t' }], { dialect: 'tsql' });
  const md = projectMarkdown(p, 'tr');
  assert.ok(!/<(img|script|b)[\s>]/i.test(md), md);
});
