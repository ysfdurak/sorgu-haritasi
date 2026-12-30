// T-SQL'e özgü altı kural: yakaladığı ve özellikle SUSTUĞU yerler. Susma örnekleri 867 gerçek dosyada çıkan yanlış uyarılardan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText } from '../web/js/i18n.js';
const YENI = ['typeNoLength', 'decimalNoScale', 'rangeFrame', 'atIdentity', 'insertNoColumns', 'triggerOneRow'];
const bul = (sql, schema = '', dialect = 'tsql') => run(sql, { dialect, schema }).findings.filter(f => YENI.includes(f.rule)).map(f => `${f.rule}:${f.sev}:${f.line}`);
const TETIK = g => `CREATE TRIGGER dbo.trg ON dbo.stok AFTER UPDATE AS\nBEGIN\n  DECLARE @id int;\n  ${g}\nEND`;

for (const [ad, sql, bek, sema] of [
  ['uzunluksuz değişken tek karakter tutar', "DECLARE @a varchar = 'Istanbul';\nSELECT @a AS a", ['typeNoLength:high:1']],
  ['yordam parametresi', 'CREATE PROCEDURE dbo.p @ad nvarchar, @n int AS\nSELECT @ad AS ad', ['typeNoLength:high:1']],
  ['CAST metin değişkeni 30\'da keser', 'DECLARE @a nvarchar(200);\nSELECT CAST(@a AS nvarchar) AS a', ['typeNoLength:mid:2']],
  ['CAST sayı değişkeni: 30 yeter', 'DECLARE @a int = 5;\nSELECT CAST(@a AS nvarchar) AS a', []],
  ['CONVERT tarih', 'SELECT CONVERT(varchar, GETDATE(), 120) AS t', []],
  ['CAST içindeki değişken tanım sanılmaz', 'SELECT CAST(@LogLSN AS nvarchar) AS a', []],
  ['uzunluk yazılmış', "DECLARE @a varchar(50) = 'x', @b nvarchar(max);\nSELECT CAST(@b AS nvarchar(max)) AS b", []],
  ['şemada uzun metin', 'SELECT CAST(m.kod AS varchar) AS k FROM dbo.m m', ['typeNoLength:mid:1'], 'CREATE TABLE dbo.m (kod nvarchar(80))'],
  ['şemada sayı', 'SELECT CAST(m.name AS varchar) AS k FROM dbo.m m', [], 'CREATE TABLE dbo.m (name int)'],
  ['ondalıksız tutar', 'SELECT CAST(s.tutar AS decimal) AS t FROM dbo.satis s', ['decimalNoScale:mid:1']],
  ['bölme için decimal: sayı ondalığa çevriliyor', 'SELECT CAST(COUNT(*) AS decimal) / 100 AS t FROM dbo.satis s', []],
  ['ondalıksız değişken', 'DECLARE @kur decimal = 32.45;\nSELECT @kur AS k', ['decimalNoScale:mid:1']],
  ['yürüyen toplam', 'SELECT s.x, SUM(s.t) OVER (ORDER BY s.gun) AS y FROM dbo.satis s', ['rangeFrame:info:1']],
  ['yürüyen toplam, tekil sıra', 'SELECT s.x, SUM(s.t) OVER (ORDER BY s.gun, s.id) AS y FROM dbo.satis s', []],
  ['yürüyen toplam, çerçeve yazılı', 'SELECT s.x, SUM(s.t) OVER (ORDER BY s.gun ROWS UNBOUNDED PRECEDING) AS y FROM dbo.satis s', []],
  ['ORDER BY (SELECT NULL)', 'SELECT s.x, SUM(s.t) OVER (PARTITION BY s.g ORDER BY (SELECT NULL)) AS y FROM dbo.satis s', []],
  ['@@IDENTITY', "INSERT INTO dbo.g (n) VALUES ('x');\nSELECT @@IDENTITY AS id", ['atIdentity:mid:2']],
  ['sütunsuz INSERT', 'INSERT INTO dbo.stok VALUES (1, 2)', ['insertNoColumns:info:1']],
  ['geçici tablo ve değişken', 'INSERT INTO #t VALUES (1);\nINSERT INTO @t VALUES (1)', []],
  ['INSERT … EXEC', 'INSERT INTO dbo.stok EXEC dbo.p', []],
  ['tek satır varsayan tetikleyici', TETIK('SELECT @id = i.id FROM inserted i;'), ['triggerOneRow:mid:4']],
  ['tetikleyicide toplu değer', TETIK('SELECT @id = COUNT(*) FROM inserted;'), []],
  ['tetikleyicide join', TETIK('UPDATE u SET u.d = 1 FROM dbo.urun u JOIN inserted i ON i.id = u.id;'), []],
  ['tetikleyici dışında', 'DECLARE @id int;\nSELECT @id = id FROM inserted', []],
  ['yorumda ve metinde', "-- DECLARE @a varchar\nSELECT 'DECLARE @a varchar; SELECT @@IDENTITY' AS m", []],
]) test(`T-SQL: ${ad}`, () => assert.deepEqual(bul(sql, sema), bek));

test('T-SQL kuralları öteki lehçelerde söylenmez', () => {
  for (const d of ['postgres', 'mysql', 'oracle', 'bigquery', 'sqlite', 'snowflake', 'databricks']) assert.deepEqual(bul('INSERT INTO stok VALUES (1, 2);\nSELECT CAST(ad AS varchar) AS a, SUM(t) OVER (ORDER BY gun) AS y FROM satis', '', d), [], d);
});
test('tetikleyicide inserted/deleted ile join "kullanılmayan" sayılmaz', () => {
  const r = run(TETIK('UPDATE u SET u.d = 1 FROM dbo.urun u JOIN inserted i ON i.id = u.id;'), { dialect: 'tsql' }); assert.ok(!r.findings.some(f => f.rule === 'unusedJoin'));
});
test('altı kuralın TR ve EN metni dolu, boş değer sızmıyor', () => {
  const r = run(`DECLARE @a varchar, @k decimal;\nINSERT INTO dbo.g VALUES (1);\nSELECT @@IDENTITY AS i, SUM(t) OVER (ORDER BY gun) AS y FROM dbo.s;\nGO\n${TETIK('SELECT @id = id FROM deleted;')}`, { dialect: 'tsql' });
  assert.deepEqual([...new Set(r.findings.map(f => f.rule).filter(x => YENI.includes(x)))].sort(), [...YENI].sort());
  for (const f of r.findings) for (const l of ['tr', 'en']) { const t = findingText(f, l); for (const k of ['title', 'why', 'fix']) assert.ok(t[k] && !/undefined|null\b(?=[^A-Z])/.test(t[k]), `${f.rule} ${l} ${k}: ${t[k]}`); }
});
