// T-SQL ikinci grup, 19 kural: her birinin yakaladığı ve sustuğu yazım. Eşikler 913 gerçek dosyada gereksiz söyleyen yazımlarla ayarlandı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { findingText, RULE_LABELS } from '../web/js/i18n.js';
const YENI = new Set('isnullTruncate scalarManyRows assignManyRows dateLanguage tranNoCatch tranNoCommit ifNoBegin sqlInjection hardPassword countExists cursorLeak rowcountLeft selfCompare fetchMismatch ageByYear oldTypes floatMoney ansiNullsOff unicodeLiteral'.split(' '));
const bul = (sql, dialect = 'tsql') => run(sql, { dialect }).findings.filter(f => YENI.has(f.rule));
const ORNEK = [['isnullTruncate:high',"DECLARE @k char(3);\nSELECT ISNULL(@k, 'Bilinmiyor') AS k"],['',"DECLARE @k char(30);\nSELECT ISNULL(@k, 'Bilinmiyor') AS k"],
['scalarManyRows:mid',"SELECT s.id, (SELECT m.ad FROM dbo.musteri m) AS ad FROM dbo.satis s"],['',"SELECT s.id, (SELECT m.ad FROM dbo.musteri m WHERE m.id = s.mid) AS ad, (SELECT MAX(x.g) FROM dbo.g x) AS g FROM dbo.satis s"],['',"SELECT s.id FROM dbo.satis s WHERE s.mid IN (SELECT m.id FROM dbo.musteri m)"],
['assignManyRows:mid',"DECLARE @x int;\nSELECT @x = m.id FROM dbo.musteri m"],['',"DECLARE @x int, @l nvarchar(max) = N'';\nSELECT @x = m.id FROM dbo.musteri m WHERE m.kod = 5;\nSELECT @x = MAX(m.id) FROM dbo.musteri m;\nSELECT @l = @l + m.ad FROM dbo.musteri m;\nSELECT TOP (1) @x = m.id FROM dbo.musteri m ORDER BY m.id"],
['dateLanguage:mid',"SELECT s.id FROM dbo.satis s WHERE s.tarih >= '01/02/2026'"],['',"SELECT s.id FROM dbo.satis s WHERE s.tarih >= '20260201' AND s.kod = '01-02-2026' AND s.t = CONVERT(date, '01.02.2026', 104)"],
['tranNoCatch:mid',"BEGIN TRANSACTION;\nUPDATE dbo.a SET x = 1 WHERE id = 1;\nUPDATE dbo.b SET x = 1 WHERE id = 1;\nCOMMIT;"],['',"SET XACT_ABORT ON;\nBEGIN TRANSACTION;\nUPDATE dbo.a SET x = 1 WHERE id = 1;\nUPDATE dbo.b SET x = 1 WHERE id = 1;\nCOMMIT;"],
['tranNoCommit:mid',"BEGIN TRAN;\nUPDATE dbo.a SET x = 1 WHERE id = 1;"],
['ifNoBegin:mid',"IF @n > 0\n  UPDATE dbo.a SET x = 1 WHERE id = 1;\n  DELETE FROM dbo.b WHERE id = 1;\nSELECT 1 AS a"],['',"IF @n > 0\nBEGIN\n  UPDATE dbo.a SET x = 1 WHERE id = 1;\n  DELETE FROM dbo.b WHERE id = 1;\nEND\nIF @n = 1\n  UPDATE dbo.a\n  SET x = 1 WHERE id = 1;\nELSE\n  INSERT INTO dbo.b (a)\n  SELECT 1;"],
['sqlInjection:mid',"CREATE PROCEDURE dbo.ara @ad nvarchar(50) AS\nBEGIN\n  DECLARE @sql nvarchar(max);\n  SET @sql = N'SELECT id FROM dbo.m WHERE ad = ''' + @ad + '''';\n  EXEC (@sql);\nEND"],['',"CREATE PROCEDURE dbo.ara @ad nvarchar(50) AS\nBEGIN\n  DECLARE @sql nvarchar(max) = N'SELECT id FROM dbo.m WHERE ad = @p';\n  EXEC sp_executesql @sql, N'@p nvarchar(50)', @p = @ad;\nEND"],['sqlInjection:mid',"CREATE PROC dbo.ara (@t sysname) AS\nEXEC ('SELECT COUNT(*) FROM ' + @t)"],
['hardPassword:mid',"CREATE LOGIN rapor WITH PASSWORD = 'Kx7!depo2026'"],['',"CREATE LOGIN rapor WITH PASSWORD = '<parola>'"],
['countExists:info',"IF (SELECT COUNT(*) FROM dbo.a WHERE x = 1) > 0 PRINT 'var'"],['',"IF (SELECT COUNT(*) FROM dbo.a WHERE x = 1) > 5 PRINT 'var'"],
['cursorLeak:mid',"DECLARE c CURSOR FOR SELECT id FROM dbo.a;\nOPEN c;\nFETCH NEXT FROM c INTO @i;\nCLOSE c;"],['',"DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT id FROM dbo.a;\nOPEN c;\nFETCH NEXT FROM c INTO @i;"],
['rowcountLeft:mid',"SET ROWCOUNT 100;\nDELETE FROM dbo.a WHERE x = 1;"],['',"SET ROWCOUNT 100;\nDELETE FROM dbo.a WHERE x = 1;\nSET ROWCOUNT 0;"],
['selfCompare:high',"SELECT a.x FROM dbo.a a JOIN dbo.b b ON b.id = a.id WHERE a.kod = a.kod"],['',"SELECT a.x FROM dbo.a a JOIN dbo.b b ON b.id = a.id WHERE a.kod = a.kod2 AND a.y = a.y + 1"],
['fetchMismatch:high',"DECLARE c CURSOR LOCAL FOR SELECT id, ISNULL(ad, '') FROM dbo.a;\nOPEN c;\nFETCH NEXT FROM c INTO @i;"],['',"DECLARE c CURSOR LOCAL FOR SELECT id, ISNULL(ad, '') FROM dbo.a;\nOPEN c;\nFETCH NEXT FROM c INTO @i, @ad;"],
['ageByYear:mid',"SELECT DATEDIFF(YEAR, p.dogum_tarihi, GETDATE()) AS yas FROM dbo.p p"],['',"SELECT DATEDIFF(YEAR, p.giris, GETDATE()) AS y FROM dbo.p p"],
['oldTypes:info',"CREATE TABLE dbo.n (id int NOT NULL, aciklama ntext NULL)"],['',"CREATE TABLE dbo.n (id int NOT NULL, [text] nvarchar(max) NULL)"],
['floatMoney:mid',"CREATE TABLE dbo.f (id int NOT NULL, tutar float NOT NULL)"],['',"CREATE TABLE dbo.f (id int NOT NULL, tutar decimal(18, 2) NOT NULL, agirlik float NULL)"],
['ansiNullsOff:mid',"SET ANSI_NULLS OFF;\nSELECT 1 AS a"],['unicodeLiteral:info',"SELECT s.id FROM dbo.satis s WHERE s.sehir = 'Москва'"],['',"SELECT s.id FROM dbo.satis s WHERE s.sehir = N'Москва' AND s.b = 'Eskişehir'"]];
for (const [bek, sql] of ORNEK) test(`T-SQL 2: ${bek || 'susar'} · ${sql.slice(0, 60).replace(/\n/g, ' ')}`, () => assert.equal(bul(sql).map(f => f.rule + ':' + f.sev).join(), bek));

test('19 kuralın hepsinin örneği, etiketi ve iki dilde metni var; boş değer sızmıyor', () => {
  const gorulen = new Set();
  for (const [, sql] of ORNEK) for (const f of bul(sql)) { gorulen.add(f.rule); for (const l of ['tr', 'en']) { const t = findingText(f, l); for (const k of ['title', 'why', 'fix']) assert.ok(t[k] && !/undefined|NaN|\[object/.test(t[k]), `${f.rule} ${l} ${k}: ${t[k]}`); assert.ok(RULE_LABELS[l][f.rule]); } }
  assert.deepEqual([...YENI].filter(k => !gorulen.has(k)), []);
});
test('aynı adla yeniden kurulan imleç: sütun sayısı kendi FETCH\'iyle karşılaştırılır', () => {
  assert.deepEqual(bul('DECLARE c CURSOR LOCAL FOR SELECT a, b FROM dbo.t;\nOPEN c;\nFETCH NEXT FROM c INTO @a, @b;\nDEALLOCATE c;\nDECLARE c CURSOR LOCAL FOR SELECT a FROM dbo.t;\nOPEN c;\nFETCH NEXT FROM c INTO @a;'), []);
});
test('QUOTENAME\'den geçen parametre ve çalıştırılmayan ileti metni enjeksiyon sayılmaz', () => {
  assert.deepEqual(bul("CREATE PROCEDURE dbo.p @t sysname AS\nBEGIN\n  SET @t = QUOTENAME(@t);\n  EXEC (N'SELECT 1 AS a FROM ' + @t);\nEND"), []);
  assert.deepEqual(bul("CREATE PROCEDURE dbo.p @t sysname AS\nBEGIN\n  DECLARE @m nvarchar(200) = N'no table from ' + @t, @s nvarchar(max) = N'SELECT 1 AS a';\n  EXEC (@s);\nEND"), []);
});
test('öteki lehçelerde söylenmez', () => { for (const d of ['postgres', 'mysql', 'oracle', 'bigquery']) for (const [k, sql] of ORNEK) if (!k.startsWith('selfCompare')) /* 0.14.0: her lehçede söylenir */ assert.deepEqual(bul(sql, d), [], d + ' ' + sql); });
test('gerçek depolarda çıkan gereksiz uyarılar susar', () => {
  for (const sql of ['SELECT @id = AppId FROM dbo.uygulama WITH (TABLOCKX)\nWHERE ad = @ad', "IF @debug = 1\n  PRINT @sql;\n  EXEC (@sql);", "SELECT f.a FROM dbo.f f WHERE f.tarih BETWEEN '1/1/2005' AND '1/1/2007'", 'SELECT @bas = GETDATE();\nINSERT INTO dbo.x (a) SELECT y.a FROM dbo.y y', 'CREATE TABLE #q (sort_cost float, est_subtree_cost float)', 'IF @n > 0\n  SET @a = 1;\n\n  SET @b = 2;']) assert.deepEqual(bul(sql).map(f => f.rule), [], sql);
});
test('ORDER BY ile atama: ilk değil son satır gelir, metin bunu söyler', () => {
  const [f] = bul('SELECT @id = s.id FROM dbo.magaza s ORDER BY s.sira'); assert.equal(f.rule, 'assignManyRows'); assert.match(findingText(f, 'tr').title, /son satır/); assert.match(findingText(f, 'en').title, /last row/);
});
