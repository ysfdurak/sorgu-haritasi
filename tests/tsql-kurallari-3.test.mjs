// T-SQL üçüncü ve dördüncü grup, 16 kural ve "gereksiz uyarı" düzeltmeleri (31 Aralık 2026). Kurallar yaygın bir denetim aracının yayımladığı
// listeyle, susma örnekleri 110 gerçek SQL Server dosyasında boşuna çıkan uyarılarla karşılaştırılarak seçildi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { YAVAS, dizinler } from './dizinli.mjs';
import { run } from '../web/js/core.js';
import { findingText, RULE_LABELS } from '../web/js/i18n.js';
const YENI = 'procCall cursorState addNotNull isNumeric removedSyntax deprecatedSyntax unusedDecl noCheck rollbackNoBegin xpCmdshell triggerResult noKey insertOrder constFunc cursorOptions settingOff scalarManyRows'.split(' ');
const hepsi = sql => run(sql, { dialect: 'tsql' }).findings, yeni = sql => hepsi(sql).filter(f => YENI.includes(f.rule)).map(f => f.rule + (f.params.kind ? '.' + f.params.kind : '') + ':' + f.sev).join();
const P = "CREATE PROCEDURE dbo.usp_Siparis @id int, @kod varchar(10) = NULL, @adet int = NULL OUTPUT\nWITH EXECUTE AS OWNER\nAS\nBEGIN\n  SELECT @adet = COUNT(*) FROM dbo.siparis s WHERE s.id = @id AND s.kod = @kod;\nEND\nGO\n";
const Y = g => `CREATE PROCEDURE dbo.usp_y AS\nBEGIN\n  SET NOCOUNT ON;\n  ${g}\nEND`;
const C = "DECLARE @i int; DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT s.id FROM dbo.siparis s; ";
const SATIR = 'CREATE TABLE dbo.satir (id int NOT NULL PRIMARY KEY, sid int NOT NULL, adet int, ad varchar(9));\nGO\n';
const ORNEK = [
  ['procCall.unknown:high', P + 'EXEC dbo.usp_Siparis @id = 1, @yok = 2;'], ['procCall.order:high', P + "EXEC dbo.usp_Siparis @id = 1, 'x';"],
  ['procCall.many:high', P + "EXEC usp_Siparis 1, 'x', 3, 4;"], ['procCall.missing:high', P + "EXEC [dbo].[usp_Siparis] @kod = 'x';"],
  ['procCall.type:high', P + "EXEC dbo.usp_Siparis 'abc', 'x';"], ['procCall.notOutput:high', P + 'DECLARE @a int = 1;\nEXEC dbo.usp_Siparis @id = @a OUTPUT;'],
  ['procCall.output:mid', P + 'DECLARE @a int;\nEXEC dbo.usp_Siparis @id = 1, @adet = @a;\nSELECT @a AS adet;'],
  ['', P + "DECLARE @a int, @r int;\nEXEC @r = dbo.usp_Siparis 1, 'x', @a OUTPUT;\nSELECT @a AS a, @r AS r;"], ['', P + "EXEC dbo.usp_Siparis '12', @kod = NULL\nSELECT 1 AS a"],
  ['', P + "INSERT INTO dbo.t (a) EXEC dbo.usp_Siparis -1\nEXEC baska.usp_Siparis\nEXEC srv.db.dbo.usp_Siparis"], ['', P + 'EXEC dbo.usp_Siparis\n  @id = 1, -- ad: müşteri\n  @kod = N\'x\'\nGO\nSELECT 1 AS a'],
  ['', 'CREATE TYPE dbo.liste AS TABLE (id int);\nGO\nCREATE PROC dbo.t @l dbo.liste READONLY AS SELECT l.id FROM @l l;\nGO\nEXEC dbo.t;'],
  ['', 'CREATE PROC dbo.t AS SELECT 1 AS a;\nGO\nALTER PROC dbo.t @x int AS SELECT @x AS a;\nGO\nEXEC dbo.t 5;'],
  ['cursorState.undeclared:high', Y('OPEN zz;')], ['cursorState.closed:high', Y(C + 'FETCH NEXT FROM c INTO @i; CLOSE c; DEALLOCATE c;')],
  ['cursorState.readonly:high', Y(C + 'OPEN c; FETCH NEXT FROM c INTO @i; UPDATE dbo.siparis SET x = 1 WHERE CURRENT OF c; CLOSE c;')],
  ['cursorState.star:mid', Y(C.replace('s.id', '*') + 'OPEN c; FETCH NEXT FROM c INTO @i; CLOSE c;')],
  ['', Y(C + 'OPEN c; FETCH NEXT FROM c INTO @i; WHILE @@FETCH_STATUS = 0 BEGIN PRINT @i; FETCH NEXT FROM c INTO @i; END; CLOSE c; DEALLOCATE c;')],
  ['', Y("OPEN SYMMETRIC KEY k DECRYPTION BY CERTIFICATE s; SELECT s.id FROM dbo.siparis s ORDER BY s.id OFFSET 0 ROWS FETCH NEXT 5 ROWS ONLY; CLOSE SYMMETRIC KEY k;")],
  ['', 'OPEN c;\nFETCH NEXT FROM c;\nCLOSE c;'], ['', Y("EXEC (N'DECLARE c CURSOR GLOBAL FOR SELECT 1'); OPEN c; CLOSE c;")],
  ['addNotNull:mid', 'ALTER TABLE dbo.siparis ADD onay bit NOT NULL;'], ['addNotNull:mid', 'ALTER TABLE dbo.siparis ADD a int NULL, b decimal(18, 2) NOT NULL'],
  ['', 'ALTER TABLE dbo.siparis ADD onay bit NOT NULL CONSTRAINT df DEFAULT (0), surum rowversion NOT NULL, no int IDENTITY(1, 1) NOT NULL;\nALTER TABLE dbo.siparis ADD CONSTRAINT ck CHECK (a IS NOT NULL);\nALTER TABLE dbo.siparis ALTER COLUMN a int NOT NULL;'],
  ['', 'CREATE TABLE dbo.yeni (a int PRIMARY KEY);\nALTER TABLE dbo.yeni ADD b int NOT NULL;'], ['', 'ALTER TABLE #t ADD b int NOT NULL;'],
  ['isNumeric:mid', 'SELECT s.id FROM dbo.siparis s WHERE ISNUMERIC(s.kod) = 1'],
  ['removedSyntax.eq*:high', 'SELECT s.id FROM dbo.siparis s, dbo.musteri m WHERE s.mid *= m.id'], ['', 'DECLARE @x int = 2;\nSET @x *= 3;\nUPDATE s SET s.a *= s.b FROM dbo.siparis s WHERE s.id = @x;'],
  ['removedSyntax.password:high', "BACKUP DATABASE satis TO DISK = 'c:\\s.bak' WITH PASSWORD = 'Kx7!depo'".replace('Kx7!depo', 'parola')], ['deprecatedSyntax:info', 'DROP INDEX siparis.ix;'], ['', 'DROP INDEX ix ON dbo.siparis;'],
  ['deprecatedSyntax:info', "IF EXISTS (SELECT name FROM sysobjects WHERE name = 'a') PRINT 'a';"], ['', "SELECT o.name FROM sys.objects o;"], ['deprecatedSyntax:info', "EXEC sp_addrolemember 'db_owner', 'a';"],
  ['unusedDecl.var:info', 'DECLARE @a int, @b int = 2;\nSELECT @a AS x;'], ['unusedDecl.param:info', 'CREATE PROCEDURE dbo.q @yil int, @ay int AS\nBEGIN\n  SELECT s.id, s.tutar, s.ay FROM dbo.siparis s WHERE s.yil = @yil;\nEND'],
  ['', "DECLARE @a int = 1;\nEXEC sp_executesql N'SELECT @a', N'@a int', @a;"], ['', "DECLARE @t table (id int);\nINSERT INTO @t (id) VALUES (1);"],
  ['noCheck:mid', 'ALTER TABLE dbo.satir WITH NOCHECK ADD CONSTRAINT fk FOREIGN KEY (sid) REFERENCES dbo.siparis (id);'],
  ['', 'ALTER TABLE dbo.satir WITH NOCHECK ADD CONSTRAINT fk FOREIGN KEY (sid) REFERENCES dbo.siparis (id);\nALTER TABLE dbo.satir CHECK CONSTRAINT fk;\nALTER TABLE dbo.satir WITH CHECK CHECK CONSTRAINT fk;'], ['', 'ALTER TABLE dbo.satir WITH NOCHECK ADD CONSTRAINT pk PRIMARY KEY (id);'],
  ['rollbackNoBegin:mid', Y('UPDATE dbo.siparis SET x = 1 WHERE id = 1; ROLLBACK TRANSACTION;')], ['', Y('IF @@TRANCOUNT > 0 ROLLBACK;')], ['', Y('SAVE TRAN s1; UPDATE dbo.siparis SET x = 1 WHERE id = 1; ROLLBACK TRAN s1;')],
  ['xpCmdshell:mid', "EXEC master..xp_cmdshell 'dir';"], ['', "EXEC sp_configure 'xp_cmdshell', 0;"],
  ['noKey:info', 'CREATE TABLE dbo.urun (id int NOT NULL, ad varchar(20));'], ['', 'CREATE TABLE dbo.urun (id int NOT NULL);\nALTER TABLE dbo.urun ADD CONSTRAINT pk PRIMARY KEY (id);'], ['', 'CREATE TABLE dbo.urun (id int NOT NULL);\nCREATE CLUSTERED INDEX ix ON dbo.urun (id);'],
  ['', 'CREATE TABLE #t (id int);\nINSERT INTO #t (id) VALUES (1);\nSELECT t.id FROM #t t;\nCREATE TABLE stg.urun (id int);\nCREATE TABLE dbo.UrunLog (id int);\nCREATE TABLE dbo.d (id int) WITH (DISTRIBUTION = HASH(id));'],
  ['insertOrder:info', 'INSERT INTO dbo.yedek (id) SELECT s.id FROM dbo.siparis s ORDER BY s.id;'], ['', 'INSERT INTO dbo.yedek (id) SELECT TOP (5) s.id FROM dbo.siparis s ORDER BY s.id;'], ['', 'CREATE TABLE dbo.sira (no int IDENTITY(1, 1) PRIMARY KEY, id int);\nINSERT INTO dbo.sira (id) SELECT s.id FROM dbo.siparis s ORDER BY s.id;'],
  ['constFunc:info', 'CREATE FUNCTION dbo.pi2() RETURNS decimal(9, 4) AS\nBEGIN\n  RETURN 3.1416;\nEND'], ['', 'CREATE FUNCTION dbo.f() RETURNS int AS\nBEGIN\n  RETURN 5 + (SELECT COUNT(*) FROM dbo.siparis);\nEND'],
  ['cursorOptions:info', 'DECLARE c CURSOR FOR SELECT s.id FROM dbo.siparis s;\nOPEN c;\nDEALLOCATE c;'], ['', 'DECLARE c CURSOR FOR SELECT s.id FROM dbo.siparis s;\nOPEN c;\nUPDATE dbo.siparis SET x = 1 WHERE CURRENT OF c;\nDEALLOCATE c;'], ['', 'DECLARE c CURSOR STATIC FOR SELECT s.id FROM dbo.siparis s;\nOPEN c;\nDEALLOCATE c;'],
  ['settingOff:info', 'SET ANSI_PADDING OFF;\nGO\nCREATE VIEW dbo.v AS SELECT s.id FROM dbo.siparis s;'], ['settingOff.inside:info', Y('SET QUOTED_IDENTIFIER ON;')], ['', 'CREATE VIEW dbo.v AS SELECT s.id FROM dbo.siparis s;\nGO\nSET ANSI_PADDING OFF;'], ['', 'ALTER DATABASE d SET ANSI_PADDING OFF;\nGO\nCREATE VIEW dbo.v AS SELECT s.id FROM dbo.siparis s;'],
  ['procCall.varType:mid', P + "DECLARE @a varchar(10) = '5';\nEXEC dbo.usp_Siparis @id = @a;"], ['', P + 'DECLARE @a int = 5;\nSELECT CAST(@a AS varchar(10)) AS b;\nEXEC dbo.usp_Siparis @id = @a;'],
  ['unusedDecl.temp:info', 'CREATE TABLE #g (id int);\nINSERT INTO #g (id) VALUES (1);\nDROP TABLE #g;'], ['', 'CREATE TABLE #g (id int);\nINSERT INTO #g (id) VALUES (1);\nEXEC dbo.oku;'],
  ['triggerResult.print:info', "CREATE TRIGGER dbo.tr ON dbo.siparis AFTER INSERT AS\nBEGIN\n  PRINT 'a';\nEND"], ['', "CREATE TRIGGER tr ON DATABASE FOR DROP_TABLE AS\nBEGIN\n  PRINT 'a';\nEND"],
  ['deprecatedSyntax:info', 'CREATE PROCEDURE dbo.eski;1 AS SELECT 1 AS a;'], ['deprecatedSyntax:info', 'SELECT f.name FROM ::fn_helpcollations() f;'],
  ['scalarManyRows:mid', SATIR + 'SELECT o.id, (SELECT l.adet FROM dbo.satir l WHERE l.sid = o.id) AS a FROM dbo.siparis o;'], ['', SATIR + 'SELECT o.id, (SELECT l.adet FROM dbo.satir l WHERE l.id = o.lid) AS a, (SELECT MAX(l.adet) FROM dbo.satir l WHERE l.sid = o.id) AS b FROM dbo.siparis o;'],
  ['', SATIR + "SELECT o.id, STUFF((SELECT ',' + l.ad FROM dbo.satir l WHERE l.sid = o.id FOR XML PATH('')), 1, 1, '') AS a FROM dbo.siparis o WHERE o.x IN (SELECT l.adet FROM dbo.satir l WHERE l.sid = o.id);"],
  ['triggerResult:mid', 'CREATE TRIGGER dbo.tr ON dbo.siparis AFTER INSERT AS\nBEGIN\n  SELECT i.id FROM inserted i;\nEND'],
  ['', 'CREATE TRIGGER dbo.tr ON dbo.siparis AFTER INSERT AS\nBEGIN\n  DECLARE @n int;\n  SELECT @n = COUNT(*) FROM inserted;\n  IF EXISTS (SELECT 1 FROM inserted) AND @n > 0\n    INSERT INTO dbo.kayit (id) SELECT i.id FROM inserted i;\nEND'],
];
for (const [bek, sql] of ORNEK) test(`T-SQL 3: ${bek || 'susar'} · ${sql.slice(-70).replace(/\s+/g, ' ')}`, () => assert.equal(yeni(sql), bek));

test('16 kuralın ve bütün türlerinin iki dilde metni ve etiketi var; boş değer sızmıyor', () => {
  const gorulen = new Set();
  for (const [, sql] of ORNEK) for (const f of hepsi(sql)) if (YENI.includes(f.rule)) { gorulen.add(f.rule); for (const l of ['tr', 'en']) { const t = findingText(f, l); for (const k of ['title', 'why', 'fix']) assert.ok(t[k] && !/undefined|NaN|\[object/.test(t[k]), `${f.rule} ${l} ${k}: ${t[k]}`); assert.ok(RULE_LABELS[l][f.rule]); } }
  assert.deepEqual([...gorulen].sort(), [...YENI].sort());
});

// Gereksiz uyarılar: solda susması ya da "bilgi"ye inmesi gereken yazım, sağda söylemeye devam etmesi gereken komşusu
const GURULTU = [
  ['nolock', 'SELECT o.name FROM sys.objects o WITH (NOLOCK) JOIN tempdb.sys.tables t WITH (NOLOCK) ON t.name = o.name JOIN #g g WITH (NOLOCK) ON g.name = o.name', '', 'SELECT s.id FROM dbo.siparis s WITH (NOLOCK)', 'mid'],
  ['selectStarInsert', 'SELECT s.id INTO dbo.yedek FROM (SELECT * FROM dbo.siparis) s', '', 'INSERT INTO dbo.yedek SELECT * FROM dbo.siparis', 'mid'],
  ['selectStarInsert', 'CREATE TABLE dbo.f WITH (DISTRIBUTION = ROUND_ROBIN) AS SELECT * FROM ext.f', '', 'INSERT INTO dbo.f (a, b) SELECT * FROM ext.f', 'mid'],
  ['nonSargable', "SELECT p.name FROM sys.procedures p WHERE OBJECTPROPERTY(p.object_id, 'IsProcedure') = 1", '', 'SELECT s.id FROM dbo.siparis s WHERE YEAR(s.tarih) = 2026', 'mid'],
  ['nonSargable', "SELECT s.id FROM dbo.siparis s WHERE RTRIM(s.tur) <> 'A'", '', "SELECT s.id FROM dbo.siparis s WHERE RTRIM(s.tur) = 'A'", 'mid'],
  ['nonSargable', 'SELECT a.id FROM dbo.a a JOIN dbo.b b ON b.id = a.bid WHERE dbo.uzaklik(a.konum, b.konum) < 5', '', 'SELECT a.id FROM dbo.a a JOIN dbo.b b ON b.id = a.bid WHERE dbo.uzaklik(a.konum, 1) < 5', 'info'],
  ['topNoOrder', 'SELECT x.id FROM (SELECT TOP (2147483647) s.id FROM dbo.siparis s) x', '', 'SELECT x.id FROM (SELECT TOP (10) s.id FROM dbo.siparis s) x', 'mid'],
  ['topNoOrder', 'SELECT TOP (1000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n FROM sys.all_objects a CROSS JOIN sys.all_objects b', '', 'SELECT TOP (10) ROW_NUMBER() OVER (ORDER BY s.tarih) AS n, s.id FROM dbo.siparis s', 'mid'],
  ['topNoOrder', 'SELECT TOP 10 * FROM dbo.siparis', 'info', "SELECT TOP 10 * FROM dbo.siparis s WHERE s.durum = 'A'", 'mid'],
  ['topNoOrder', 'WHILE EXISTS (SELECT 1 FROM #is WHERE bitti = 0)\nBEGIN\n  SELECT TOP 1 @ad = [name] FROM #is WHERE bitti = 0;\nEND', '', 'SELECT TOP 1 @ad = m.ad FROM dbo.musteri m WHERE m.bolge = 3', 'mid'],
  ['nonSargable', 'CREATE TRIGGER t ON dbo.a AFTER INSERT AS\nBEGIN\n  INSERT INTO dbo.k (id) SELECT i.id FROM inserted i WHERE ISJSON(i.veri) = 1;\nEND', '', "SELECT a.id FROM dbo.a a WHERE RTRIM(a.veri) = 'A'", 'mid'],
  ['andOrPrecedence', 'SELECT s.id FROM dbo.a s JOIN dbo.b t ON t.id = s.id WHERE s.v <> t.v OR s.v IS NULL AND t.v IS NOT NULL OR s.v IS NOT NULL AND t.v IS NULL', '', "SELECT s.id FROM dbo.a s WHERE s.v = 1 OR s.v = 2 AND s.k = 3", 'mid'],
  ['unusedJoin', 'SELECT s.id FROM dbo.siparis s INNER JOIN #secilen f ON f.id = s.id', 'info', 'SELECT s.id FROM dbo.siparis s LEFT JOIN dbo.kampanya k ON k.sid = s.id', 'info'],
  ['unusedJoin', 'SELECT s.id FROM dbo.siparis s INNER JOIN #secilen f ON f.id = s.id', 'info', 'SELECT s.id FROM dbo.siparis s LEFT JOIN #secilen f ON f.id = s.id', 'info'],
  // 31 Aralık 2026: 328 + 245 gerçek dosyada tek tek okunan uyarılardan
  ['unusedJoin', 'SELECT s.id FROM dbo.siparis s INNER JOIN dbo.kampanya k ON k.sid = s.id', 'info', 'SELECT s.id FROM dbo.siparis s LEFT JOIN dbo.kampanya k ON k.sid = s.id', 'info'],
  ['topNoOrder', 'SELECT TOP (0) * INTO #beklenen FROM #gercek', '', "SELECT TOP (5) s.id FROM dbo.siparis s WHERE s.durum = 'A'", 'mid'],
  ['joinFunc', 'SELECT m.a, t.b FROM dbo.m m JOIN dbo.takvim t ON CAST(m.ts AS DATE) = t.gun', '', 'SELECT m.a, t.b FROM dbo.m m JOIN dbo.t t ON m.kod = UPPER(t.kod)', 'mid'],
  ['joinFunc', 'SELECT o.name, i.b FROM sys.objects o JOIN #liste i ON OBJECT_NAME(o.object_id) = i.ad', 'info', 'SELECT m.a, t.b FROM dbo.m m JOIN dbo.t t ON m.kod = RTRIM(t.kod)', 'mid'],
  ['joinOr', 'SELECT a.id, p.rows FROM dbo.a a JOIN sys.partitions p ON p.object_id = a.o OR p.hobt_id = a.h', 'info', 'SELECT a.id, p.ad FROM dbo.a a JOIN dbo.p p ON p.x = a.x OR p.y = a.y', 'mid'],
  ['nonSargable', "SELECT m.id FROM dbo.musteri m WHERE LOWER(m.ad) LIKE '%can'", '', "SELECT m.id FROM dbo.musteri m WHERE LOWER(m.ad) LIKE 'can%'", 'mid'],
  ['nonSargable', 'SELECT m.id FROM (SELECT x.id, COUNT(*) OVER (PARTITION BY UPPER(x.kod)) AS n FROM dbo.m x WHERE COUNT(*) OVER (PARTITION BY UPPER(x.kod)) > 1) m', '', 'SELECT m.id FROM dbo.m m WHERE UPPER(m.kod) = @k', 'mid'],
  ['dmlNoWhere', 'DELETE FROM ozet.urun;\nGO\nINSERT INTO [ozet].[urun] (id, ad) SELECT u.id, u.ad FROM dbo.urun u;', 'info', 'DELETE FROM ozet.urun;\nGO\nINSERT INTO ozet.urun_yedek (id, ad) SELECT u.id, u.ad FROM dbo.urun u;', 'high'],
  ['dmlNoWhere', 'DELETE FROM ozet.urun;\nINSERT ozet.urun (id) SELECT u.id FROM dbo.urun u;', 'info', 'UPDATE ozet.urun SET fiyat = 0;\nINSERT ozet.urun (id) SELECT u.id FROM dbo.urun u;', 'high'],
  ['avgInt', 'CREATE TABLE dbo.p (s int NOT NULL);\nGO\nSELECT CAST(AVG(p.s) AS INT) AS o FROM dbo.p p', '', 'CREATE TABLE dbo.p (s int NOT NULL);\nGO\nSELECT AVG(p.s) AS o FROM dbo.p p', 'mid'],
  ['countColumn', 'CREATE TABLE dbo.k (n1 int NULL);\nGO\nSELECT COUNT(k.n1) AS s FROM dbo.k k WHERE k.n1 <> 0', '', 'CREATE TABLE dbo.k (n1 int NULL);\nGO\nSELECT COUNT(k.n1) AS s FROM dbo.k k', 'mid'],
  ['intDivision', "DECLARE @a varchar(50) = 'x', @p varchar(5) = 'x';\nSELECT (LEN(@a) - LEN(REPLACE(@a, @p, ''))) / LEN(@p) AS kez", '', 'SELECT s.a, COUNT(s.x) / COUNT(*) AS oran FROM dbo.s s GROUP BY s.a', 'mid'],
  ['selectStarInsert', 'INSERT INTO #son SELECT * FROM #ara', 'info', 'INSERT INTO dbo.son SELECT * FROM dbo.ara', 'mid'],
  ['notInNull', 'SELECT d.ad FROM dbo.d d WHERE d.ad NOT IN (SELECT o.name FROM sys.objects o)', '', 'SELECT d.ad FROM dbo.d d WHERE d.ad NOT IN (SELECT o.ad FROM dbo.o o)', 'mid'],
  ['fanOut', 'SELECT o.name, SUM(c.max_length) AS s FROM sys.objects o JOIN sys.indexes i ON o.object_id = i.object_id JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id GROUP BY o.name', 'info', 'SELECT SUM(e.adet) AS m FROM uretim_emri e JOIN uretim_tamam t ON t.uretim_emri_id = e.uretim_emri_id GROUP BY e.gun', 'mid'],
  ['unusedCte', 'WITH h AS (SELECT 1 AS a), f AS (SELECT TOP (SELECT n FROM #ayar) d.a FROM dbo.d d ORDER BY d.a) SELECT * FROM h UNION ALL SELECT * FROM f', '', 'WITH h AS (SELECT 1 AS a), f AS (SELECT TOP (SELECT n FROM #ayar) d.a FROM dbo.d d ORDER BY d.a) SELECT * FROM f', 'info'],
  ['dmlNoWhere', "UPDATE dbo.film SET ad = LTRIM(RTRIM(ad)), tur = CASE WHEN tur = 'Y' THEN 'Evet' ELSE tur END", 'info', 'UPDATE dbo.film SET fiyat = fiyat * 1.1', 'high'],
  ['dmlNoWhere', 'UPDATE dbo.liste SET secili = 0;\nUPDATE dbo.liste SET secili = 1 WHERE puan > 5;', 'info', 'UPDATE dbo.liste SET secili = 0;\nUPDATE dbo.baska SET secili = 1 WHERE puan > 5;', 'high'],
  ['ansiNullsOff', 'ALTER DATABASE [Depo] SET ANSI_NULLS OFF\nGO', '', 'SET ANSI_NULLS OFF\nGO\nCREATE PROC dbo.a AS SELECT 1 AS x', 'mid'],
  ['nonSargable', 'SELECT m.id FROM dbo.m m WHERE LEN(m.kod) = 1', 'info', "SELECT m.id FROM dbo.m m WHERE LEFT(m.kod, 1) = 'A'", 'mid'],
  ['nonSargable', "SELECT s.id FROM dbo.sysobjects s WHERE OBJECTPROPERTY(s.id, 'IsUserTable') = 1", '', "SELECT m.id FROM dbo.m m WHERE RTRIM(m.tur) = 'A'", 'mid'],
  ['topNoOrder', "INSERT INTO #t SELECT TOP 100000 'sabit' AS a FROM dbo.a a CROSS JOIN dbo.b b", '', "INSERT INTO #t SELECT TOP 100 a.ad FROM dbo.a a WHERE a.tur = 1", 'mid'],
  ['selectStarInsert', 'INSERT INTO dbo.oturum SELECT * FROM OPENJSON(@j) WITH (id int, ad nvarchar(50))', 'info', 'INSERT INTO dbo.oturum SELECT * FROM dbo.oturum_eski', 'mid'],
  ['cartesianJoin', "SELECT t.id, s.id FROM dbo.tez t JOIN dbo.ogrenci s ON s.no = 'SV014' WHERE t.id = 3", 'info', "SELECT t.id, s.id FROM dbo.tez t JOIN dbo.ogrenci s ON s.tur = 'A' WHERE t.yil = 3", 'high'],
  ['formatSlow', "SELECT d.id FROM dbo.d d WHERE d.k = CONVERT(INT, FORMAT(@a, 'yyyyMMdd'))", '', "SELECT d.id FROM dbo.d d WHERE FORMAT(d.gun, 'yyyyMMdd') = '20260101'", 'mid'],
  ['joinFunc', 'SELECT a.x, b.y FROM dbo.a a LEFT JOIN dbo.b b ON UPPER(a.k) = b.k', 'info', 'SELECT a.x, b.y FROM dbo.a a LEFT JOIN dbo.b b ON a.k = UPPER(b.k)', 'mid'],
  ['topNoOrder', 'INSERT dbo.o (a) SELECT TOP (300) 1 + t.n % 2 FROM (SELECT ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n FROM sys.all_columns a CROSS JOIN sys.all_columns b) t', '', 'INSERT dbo.o (a) SELECT TOP (300) t.n FROM (SELECT x.n FROM dbo.x x) t', 'mid'],
  ['selectStarInsert', 'INSERT INTO dbo.t (a, b) SELECT * FROM (SELECT DISTINCT YEAR(x.f) AS a, MONTH(x.f) AS b FROM dbo.x x) q', 'info', 'INSERT INTO dbo.t (a, b) SELECT * FROM (SELECT * FROM dbo.x) q', 'mid'],
  ['nonSargable', 'SELECT o.a FROM dbo.o o JOIN dbo.s s ON s.id = o.sid WHERE ABS(o.v - s.m) > 6', '', 'SELECT o.a FROM dbo.o o WHERE ABS(o.v) = 6', 'info'],
  ['assignManyRows', 'DECLARE @c sysname;\nSELECT @c = cluster_name FROM master.sys.dm_hadr_cluster;', '', 'DECLARE @c sysname;\nSELECT @c = ad FROM dbo.musteri;', 'mid'],
  ['fanOut', 'SELECT ta.ad, SUM(f.gun) AS g FROM fact.Fact_Izinler f JOIN dim.Dim_IzinTuru ta ON f.IzinTuruSK = ta.IzinTuruSK GROUP BY ta.ad', '', 'SELECT SUM(e.adet) AS m FROM uretim_emri e JOIN uretim_tamam t ON t.uretim_emri_id = e.uretim_emri_id GROUP BY e.gun', 'mid'],
  ['ageByYear', 'SELECT CASE WHEN DATEADD(YEAR, DATEDIFF(YEAR, k.birthdate, GETDATE()), k.birthdate) > GETDATE() THEN 1 ELSE 0 END AS e FROM dbo.k k', '', 'SELECT DATEDIFF(YEAR, k.birthdate, GETDATE()) AS yas FROM dbo.k k', 'mid'],
  ['unusedJoin', 'SELECT s.id FROM dbo.siparis s LEFT JOIN #t AS t ON 1 = 1', '', 'SELECT s.id FROM dbo.siparis s LEFT JOIN #t AS t ON t.id = s.id', 'info'],
  ['unusedCte', 'WITH yeni AS (SELECT x.a FROM dbo.x x) SELECT p.s FROM PREDICT(MODEL = @m, DATA = yeni) WITH (s float) AS p', '', 'WITH yeni AS (SELECT x.a FROM dbo.x x) SELECT p.s FROM dbo.p p', 'info'],
  ['dmlNoWhere', 'UPDATE dbo.##ozet SET t = t / 1024', 'info', 'UPDATE dbo.ozet SET t = t / 1024', 'high'],
  ['assignManyRows', 'DECLARE @c nvarchar(max);\nWITH parca(x) AS (SELECT 1)\nSELECT @c = x FROM parca;', '', 'DECLARE @c nvarchar(max);\nSELECT @c = x FROM dbo.parca;', 'mid'],
  ['scalarManyRows', 'DECLARE @j json = (SELECT JSON_ARRAYAGG(u.ad) FROM dbo.urun u);', '', 'DECLARE @j nvarchar(50) = (SELECT u.ad FROM dbo.urun u);', 'mid'],
  ['cartesianComma', 'INSERT INTO dbo.arkadas (a, b) SELECT m.musteri_id, s.sehir_id FROM dbo.musteri m, dbo.sehir s WHERE m.musteri_id IN (5, 8) AND s.sehir_id = 3', 'info', "SELECT m.ad, s.ad FROM dbo.musteri m, dbo.sehir s WHERE m.durum = 'A' AND s.bolge = 3", 'high'],
  ['fanOut', 'SELECT SUM(t.adet * u.maliyet) AS m FROM uretim_tamam t JOIN uretim_emri e ON t.uretim_emri_id = e.uretim_emri_id JOIN urun u ON e.urun_id = u.urun_id GROUP BY t.gun', '', 'SELECT SUM(e.adet) AS m FROM uretim_emri e JOIN uretim_tamam t ON t.uretim_emri_id = e.uretim_emri_id GROUP BY e.gun', 'mid'],
];
for (const [kural, a, sa, b, sb] of GURULTU) test(`gereksiz uyarı · ${kural} · ${a.slice(0, 60)}`, () => {
  const bul = q => [...new Set((YAVAS.test(kural) ? run(q, { dialect: 'tsql', schema: 'CREATE TABLE dbo.zz (a int);\n' + dizinler(q) }).findings : hepsi(q)).filter(f => f.rule === kural).map(f => f.sev))].join();
  assert.equal(bul(a), sa, 'boşuna söylüyor'); assert.equal(bul(b), sb, 'gerçek durumda susuyor');
});
// 31 Aralık 2026: virgüllü SET listesinde tanımsız bir ad yüzünden bütün analiz duruyordu (yayından önce, hiç bakılmamış dosyalarda yakalandı)
test('SET ANSI_PADDING, … ON / OFF: virgüllü liste analizi durdurmaz', () => {
  for (const q of ['SET ANSI_NULLS, QUOTED_IDENTIFIER ON;\nGO\nCREATE PROC dbo.a AS SELECT 1;', 'SET QUOTED_IDENTIFIER, ANSI_PADDING OFF;\nGO\nCREATE TABLE dbo.t (id int PRIMARY KEY);', 'SET CONCAT_NULL_YIELDS_NULL,']) assert.ok(Array.isArray(hepsi(q)));
  assert.ok(hepsi('SET QUOTED_IDENTIFIER, ANSI_PADDING OFF;\nGO\nCREATE TABLE dbo.t (id int PRIMARY KEY);').some(f => f.rule === 'settingOff'));
});
