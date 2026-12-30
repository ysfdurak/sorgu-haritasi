// Gerçek iş SQL'inden çıkan bulgular (0.3.0, 2 Aralık 2026). Kaynaklar: Microsoft WideWorldImporters/AdventureWorks,
// PostgreSQL pagila, MySQL sakila, Oracle örnek şemaları, Google bigquery-utils (395 dosya, 7336 ifade).
// Örnekler o dosyalardaki kalıpların kısa yeniden yazımıdır; her biri önce yanlış okunuyor ya da yanlış uyarı veriyordu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';

const HATA = ['unexpected', 'expected', 'unsupported', 'unresolved', 'unknownAlias', 'dynamicSql', 'dollarBody'];
const temiz = (d, sql) => { const r = run(sql, { dialect: d }); assert.deepEqual(r.issues.filter((i) => HATA.includes(i.code)), [], sql.slice(0, 70)); return r; };
const tablolar = (r) => [...new Set([...r.nodes.values()].filter((n) => n.kind === 'table' || n.kind === 'target').map((n) => n.name.toLowerCase()))].sort();

test('T-SQL: SSDT dosyası (BOM), WITH EXECUTE AS, parantezsiz parametre, ALTER TABLE WITH CHECK', () => {
  const r = temiz('tsql', `﻿CREATE PROCEDURE WebApi.SehirSil @SehirId int, @Tarih AS date
WITH EXECUTE AS OWNER
AS BEGIN
  DELETE Application.Cities WHERE CityID = @SehirId;
END;
GO
ALTER TABLE Sales.Orders WITH CHECK ADD CONSTRAINT FK_O_C FOREIGN KEY (CustomerID) REFERENCES Sales.Customers (CustomerID);
GO
CREATE INDEX IX_O ON Sales.Orders (OrderDate)
WITH (DROP_EXISTING = ON);`);
  assert.deepEqual(r.statements.filter((s) => s.kind !== 'other').map((s) => s.kind), ['delete']);
});

test('T-SQL: aynı tabloya art arda UPDATE — ilk UPDATE\'in sütunları tablonun tamamı sayılmaz', () => {
  temiz('tsql', `UPDATE Warehouse.StockItems SET CustomFields = N'{}', ValidFrom = @t;
UPDATE Warehouse.StockItems SET CustomFields = JSON_MODIFY(CustomFields, N'append $.Tags', N'RC') WHERE StockItemName LIKE N'RC %';`);
});

test('T-SQL: tablo değişkeni şeması, sütunsuz INSERT, XML yöntemleri, tam metin arama, geography özelliği, MERGE +=', () => {
  temiz('tsql', `DECLARE @Sokak TABLE (Ad nvarchar(50));
INSERT INTO @Sokak VALUES (N'Lale'), (N'Gül');
DECLARE @s nvarchar(50);
SELECT TOP 1 @s = Ad FROM @Sokak ORDER BY NEWID();`);
  temiz('tsql', `UPDATE p SET Demographics.modify(N'insert <a/> into (/k)[1]') FROM Person.Person p JOIN inserted i ON i.Id = p.Id;
SELECT @veri.value('(/EVENT_INSTANCE/TSQLCommand)[1]', 'nvarchar(max)') AS Komut;`);
  const ft = temiz('tsql', `SELECT si.StockItemID, ft.[RANK] FROM Warehouse.StockItems si
INNER JOIN FREETEXTTABLE(Warehouse.StockItems, SearchDetails, @Aranan, LANGUAGE 1055) AS ft ON ft.[KEY] = si.StockItemID`);
  assert.ok(tablolar(ft).includes('warehouse.stockitems'));
  temiz('tsql', `SELECT c.CityName, c.Location.Lat AS Enlem, c.[Location].Long AS Boylam FROM Application.Cities c`);
  temiz('tsql', `MERGE Warehouse.StockItemHoldings AS h USING #Ayrilan AS a ON h.StockItemID = a.StockItemID
WHEN MATCHED THEN UPDATE SET h.QuantityAllocated += a.Quantity;`);
});

test('T-SQL: sabit DDL içeren dinamik SQL okunur; parçalardan kurulanın bilinmeyen kısmı, hiç bilinmeyen metin bildirilir', () => {
  temiz('tsql', `DECLARE @SQL nvarchar(max) = N'CREATE FULLTEXT INDEX ON Sales.Customers (CustomerName) KEY INDEX PK_C WITH CHANGE_TRACKING AUTO;'; EXECUTE (@SQL);`);
  const r = run(`DECLARE @SQL nvarchar(max) = N'CREATE ROLE ' + QUOTENAME(@Rol) + N';'; EXECUTE (@SQL);`, { dialect: 'tsql' });
  assert.ok(r.issues.some((i) => i.code === 'dynamicBuilt' && i.extra === '@Rol'));
  assert.ok(run(`CREATE PROC p @SQL nvarchar(max) AS EXECUTE (@SQL);`, { dialect: 'tsql' }).issues.some((i) => i.code === 'dynamicSql'));
});

test('BigQuery: sondaki virgül, IGNORE NULLS ORDER BY, ANY_VALUE HAVING MAX, DECLARE ve işlev parametresi', () => {
  temiz('bigquery', `DECLARE gun_sayisi INT64 DEFAULT 30;
CREATE TEMP FUNCTION en_yuksek(asamalar ANY TYPE) AS ((SELECT MAX(a.slot_ms) FROM UNNEST(asamalar) a));
SELECT
  project_id,
  ANY_VALUE(job_url HAVING MAX duration_ms) AS en_uzun_is,
  ARRAY_AGG(table_name IGNORE NULLS ORDER BY table_name LIMIT 5) AS tablolar,
  SUM(total_slot_ms) AS slot,
FROM \`region-us\`.INFORMATION_SCHEMA.JOBS
WHERE creation_time > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL gun_sayisi DAY)
GROUP BY project_id`);
  const bozuk = run('SELECT a FROM FROM `p.d.t`', { dialect: 'bigquery' });
  assert.ok(bozuk.issues.some((i) => i.code === 'unexpected'), 'yinelenen FROM gerçek hatadır, bildirilir');
});

test('MySQL / PostgreSQL / Oracle: karakter kümesi öneki, tetikleyici NEW/OLD, yordam değişkeni, OPERATOR(), adlı bağımsız değişken, LISTAGG ON OVERFLOW', () => {
  temiz('mysql', `SELECT cu.customer_id, CONCAT(cu.first_name, _utf8' ', cu.last_name) AS ad, IF(cu.active, _utf8mb4'aktif', _utf8'') AS durum FROM customer cu`);
  temiz('mysql', `CREATE TRIGGER upd_film AFTER UPDATE ON film FOR EACH ROW BEGIN
  UPDATE film_text SET title = new.title WHERE film_id = old.film_id;
END`);
  temiz('mysql', `CREATE PROCEDURE rewards_report(IN min_purchases INT) BEGIN
  DECLARE last_month_start, last_month_end DATE;
  SELECT customer_id FROM payment p WHERE DATE(p.payment_date) BETWEEN last_month_start AND last_month_end GROUP BY customer_id HAVING COUNT(*) > min_purchases;
END`);
  temiz('postgres', `SELECT ((EXTRACT(YEAR FROM d) + 1) OPERATOR(pg_catalog.||) '-01-01')::date AS yil_sonu FROM takvim`);
  temiz('postgres', `SELECT partman.create_parent(p_parent_table := 'public.payment', p_control := 'payment_date', p_interval => '1 month')`);
  temiz('oracle', `SELECT o.order_id, LISTAGG(p.product_name, ', ' ON OVERFLOW TRUNCATE '...' WITH COUNT) WITHIN GROUP (ORDER BY p.product_name) AS urunler
FROM orders o JOIN order_items i ON i.order_id = o.order_id JOIN products p ON p.product_id = i.product_id GROUP BY o.order_id`);
});

// 2 Aralık 2026: SQL erişimi olmadan uçtan uca deneme. Depo raporu yordamı (tests/ornek-depo-rapor-yordami.sql):
// INSERT … EXEC sp_executesql @sabitMetin önceden "bilinmeyen yordam" sayılıyor, #Sevk'in kaynağı kayboluyordu.
import fs from 'node:fs';
test('Depo rapor yordamı: INSERT … EXEC sp_executesql sabit metni okunur, gerçek riskler bulunur, CAST AS date yanlış alarm vermez', () => {
  const sql = fs.readFileSync(new URL('./ornek-depo-rapor-yordami.sql', import.meta.url), 'utf8');
  const r = run(sql, { dialect: 'tsql' });
  const sevk = r.statements.find((s) => s.kind === 'insert' && s.target === '#Sevk');
  assert.ok(sevk && sevk.dynamic, '#Sevk dinamik SQL metninden dolduruluyor');
  assert.ok(tablolar(r).includes('depo.sevkiyat'), 'dinamik metindeki tablo haritada');
  const kurallar = r.findings.map((f) => f.rule);
  assert.ok(kurallar.includes('mergeDeleteBySource'), 'MERGE kaynakta olmayan günleri de silebilir');
  assert.ok(kurallar.includes('leftToInner'), 'WHERE m.Aktif = 1 LEFT JOIN\'i INNER\'a çevirir');
  assert.ok(!kurallar.includes('nonSargable'), 'CAST(x AS date) = @Tarih SQL Server\'da dizin kullanabilir');
  assert.equal(r.issues.filter((i) => i.code === 'dynamicBuilt').length, 1, 'aya göre değişen arşiv tablosunun yalnız adı bilinmez');
  assert.equal(r.issues.filter((i) => i.code === 'dynamicSql').length, 0);
  // Microsoft Learn'deki iki sp_executesql kalıbı: doğrudan sabit metin ve önce SET ile doldurulan değişken
  temiz('tsql', `EXECUTE sp_executesql N'SELECT * FROM HumanResources.Employee WHERE BusinessEntityID = @level', N'@level tinyint', @level = 109;`);
  const set = temiz('tsql', `DECLARE @S nvarchar(500); SET @S = N'SELECT JobTitle FROM HumanResources.Employee WHERE BusinessEntityID = @Id'; EXECUTE sp_executesql @S, N'@Id int', @Id = 197;`);
  assert.ok(tablolar(set).includes('humanresources.employee'));
});
