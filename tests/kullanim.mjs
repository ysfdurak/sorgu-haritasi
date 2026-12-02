// Gerçek kullanımda sık görülen 65 yapı (0.3.0 kullanım taraması, 2 Aralık 2026).
// Her satır: diyalekt, ad, sorgu, beklenen ifade özeti (tür:tTabloSayısı cÇıktıSütunu). Ayrıştırma hatası ve çözülemeyen sütun beklenmez.
export const KULLANIM = [
 {
  "d": "tsql",
  "ad": "crossapplytop",
  "sql": "SELECT m.Id, s.Tarih, s.Tutar FROM dbo.Musteri m CROSS APPLY (SELECT TOP 1 x.Tarih, x.Tutar FROM dbo.Satis x WHERE x.MusteriId = m.Id ORDER BY x.Tarih DESC) s",
  "ozet": "select:t2c3"
 },
 {
  "d": "tsql",
  "ad": "outerapplytvf",
  "sql": "SELECT m.Id, f.Puan FROM dbo.Musteri m OUTER APPLY dbo.fnPuan(m.Id) f",
  "ozet": "select:t1c2"
 },
 {
  "d": "tsql",
  "ad": "stringagg",
  "sql": "SELECT d.Ad, STRING_AGG(u.Kod, ',') WITHIN GROUP (ORDER BY u.Kod) AS Kodlar FROM dbo.Depo d JOIN dbo.Urun u ON u.DepoId = d.Id GROUP BY d.Ad",
  "ozet": "select:t2c2"
 },
 {
  "d": "tsql",
  "ad": "windowframe",
  "sql": "SELECT Tarih, Tutar, SUM(Tutar) OVER (ORDER BY Tarih ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS Yedi, LAG(Tutar,1,0) OVER (PARTITION BY Bolge ORDER BY Tarih) AS Onceki FROM dbo.GunlukSatis",
  "ozet": "select:t1c4"
 },
 {
  "d": "tsql",
  "ad": "selectintotemp",
  "sql": "SELECT s.MusteriId, SUM(s.Tutar) AS Toplam INTO #t FROM dbo.Satis s GROUP BY s.MusteriId; SELECT m.Ad, t.Toplam FROM #t t JOIN dbo.Musteri m ON m.Id = t.MusteriId ORDER BY t.Toplam DESC",
  "ozet": "select_into:t1c2 select:t2c2"
 },
 {
  "d": "tsql",
  "ad": "openjson",
  "sql": "SELECT j.Id, j.Ad FROM dbo.Gelen g CROSS APPLY OPENJSON(g.Govde) WITH (Id int '$.id', Ad nvarchar(50) '$.ad') j",
  "ozet": "select:t1c2"
 },
 {
  "d": "tsql",
  "ad": "recursivecte",
  "sql": "WITH Agac AS (SELECT Id, UstId, Ad, 0 AS Seviye FROM dbo.Kategori WHERE UstId IS NULL UNION ALL SELECT k.Id, k.UstId, k.Ad, a.Seviye + 1 FROM dbo.Kategori k JOIN Agac a ON a.Id = k.UstId) SELECT Id, Ad, Seviye FROM Agac OPTION (MAXRECURSION 100)",
  "ozet": "select:t1c3"
 },
 {
  "d": "tsql",
  "ad": "groupingsets",
  "sql": "SELECT Bolge, Urun, SUM(Adet) AS Adet, GROUPING(Bolge) AS gb FROM dbo.Satis GROUP BY GROUPING SETS ((Bolge, Urun), (Bolge), ())",
  "ozet": "select:t1c4"
 },
 {
  "d": "tsql",
  "ad": "offsetfetch",
  "sql": "SELECT Id, Ad FROM dbo.Urun ORDER BY Ad OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY",
  "ozet": "select:t1c2"
 },
 {
  "d": "tsql",
  "ad": "nolock",
  "sql": "SELECT s.Id FROM dbo.Satis s WITH (NOLOCK) INNER JOIN dbo.Musteri m WITH (NOLOCK, INDEX(IX_M)) ON m.Id = s.MusteriId",
  "ozet": "select:t2c1"
 },
 {
  "d": "tsql",
  "ad": "procparams",
  "sql": "CREATE OR ALTER PROCEDURE dbo.spOzet @Bas date, @Bit date, @Toplam money OUTPUT AS BEGIN SET NOCOUNT ON; SELECT @Toplam = SUM(Tutar) FROM dbo.Satis WHERE Tarih BETWEEN @Bas AND @Bit; SELECT Bolge, SUM(Tutar) AS Tutar FROM dbo.Satis WHERE Tarih BETWEEN @Bas AND @Bit GROUP BY Bolge; END",
  "ozet": "other:t0c0 other:t0c0 select:t1c0 select:t1c2"
 },
 {
  "d": "tsql",
  "ad": "ddlmix",
  "sql": "TRUNCATE TABLE stg.Satis; ALTER TABLE dbo.Satis ADD Kanal varchar(10) NULL; CREATE NONCLUSTERED INDEX IX_S ON dbo.Satis (Tarih) INCLUDE (Tutar); INSERT INTO stg.Satis SELECT * FROM ext.Satis",
  "ozet": "other:t0c0 other:t0c0 other:t0c0 insert:t1c1"
 },
 {
  "d": "tsql",
  "ad": "mergeaction",
  "sql": "MERGE dbo.Stok AS h USING stg.Stok AS k ON h.Kod = k.Kod WHEN MATCHED THEN UPDATE SET h.Adet = k.Adet WHEN NOT MATCHED THEN INSERT (Kod, Adet) VALUES (k.Kod, k.Adet) OUTPUT $action, inserted.Kod INTO dbo.StokLog (Islem, Kod);",
  "ozet": "merge:t2c3"
 },
 {
  "d": "tsql",
  "ad": "updatecte",
  "sql": "WITH x AS (SELECT Durum FROM dbo.Siparis WHERE Tarih < '2026-01-01') UPDATE x SET Durum = 'ARSIV'",
  "ozet": "update:t1c1"
 },
 {
  "d": "tsql",
  "ad": "deletetop",
  "sql": "DELETE TOP (1000) FROM dbo.Log WHERE Tarih < DATEADD(day, -90, GETDATE())",
  "ozet": "delete:t1c0"
 },
 {
  "d": "tsql",
  "ad": "forjson",
  "sql": "SELECT m.Id, m.Ad, (SELECT s.Tarih, s.Tutar FROM dbo.Satis s WHERE s.MusteriId = m.Id FOR JSON PATH) AS Satislar FROM dbo.Musteri m FOR JSON PATH, ROOT('musteriler')",
  "ozet": "select:t2c3"
 },
 {
  "d": "tsql",
  "ad": "ctas_synapse",
  "sql": "CREATE TABLE dbo.Ozet WITH (DISTRIBUTION = HASH(MusteriId), CLUSTERED COLUMNSTORE INDEX) AS SELECT MusteriId, SUM(Tutar) AS Tutar FROM dbo.Satis GROUP BY MusteriId",
  "ozet": "ctas:t1c2"
 },
 {
  "d": "tsql",
  "ad": "iifcase",
  "sql": "SELECT Id, IIF(Tutar > 100, 'B', 'K') AS Sinif, TRY_CAST(Kod AS int) AS KodNo, FORMAT(Tarih, 'yyyy-MM') AS Ay, EOMONTH(Tarih) AS AySonu FROM dbo.Satis",
  "ozet": "select:t1c5"
 },
 {
  "d": "tsql",
  "ad": "vieworder",
  "sql": "CREATE VIEW dbo.vSon AS SELECT TOP 100 PERCENT s.Id, s.Tarih FROM dbo.Satis s ORDER BY s.Tarih DESC",
  "ozet": "view:t1c2"
 },
 {
  "d": "tsql",
  "ad": "exists_notin",
  "sql": "SELECT m.Id FROM dbo.Musteri m WHERE m.Id NOT IN (SELECT s.MusteriId FROM dbo.Satis s) AND NOT EXISTS (SELECT 1 FROM dbo.Iade i WHERE i.MusteriId = m.Id)",
  "ozet": "select:t3c1"
 },
 {
  "d": "tsql",
  "ad": "datefunc",
  "sql": "SELECT DATEPART(week, s.Tarih) AS Hafta, DATEDIFF(day, s.Siparis, s.Teslim) AS Gun, CONVERT(varchar(10), s.Tarih, 104) AS T FROM dbo.Sevk s WHERE s.Tarih >= DATEFROMPARTS(2026,1,1)",
  "ozet": "select:t1c3"
 },
 {
  "d": "tsql",
  "ad": "tvp",
  "sql": "CREATE PROCEDURE dbo.spYukle @Satirlar dbo.SatirTip READONLY AS INSERT INTO dbo.Satis (Id, Tutar) SELECT Id, Tutar FROM @Satirlar",
  "ozet": "other:t0c0 insert:t1c2"
 },
 {
  "d": "tsql",
  "ad": "statichint",
  "sql": "SELECT * FROM dbo.Satis TABLESAMPLE (10 PERCENT)",
  "ozet": "select:t1c1"
 },
 {
  "d": "tsql",
  "ad": "updatefromagg",
  "sql": "UPDATE m SET m.Toplam = x.T FROM dbo.Musteri m JOIN (SELECT MusteriId, SUM(Tutar) T FROM dbo.Satis GROUP BY MusteriId) x ON x.MusteriId = m.Id",
  "ozet": "update:t2c1"
 },
 {
  "d": "tsql",
  "ad": "txnlog",
  "sql": "SET XACT_ABORT ON; BEGIN TRANSACTION; DELETE FROM dbo.A WHERE Id = 1; IF @@ROWCOUNT = 0 BEGIN ROLLBACK; RETURN; END; COMMIT TRANSACTION;",
  "ozet": "other:t0c0 delete:t1c0 other:t0c0 other:t0c0 other:t0c0"
 },
 {
  "d": "postgres",
  "ad": "lateral",
  "sql": "SELECT m.id, s.tarih FROM musteri m CROSS JOIN LATERAL (SELECT tarih FROM satis x WHERE x.musteri_id = m.id ORDER BY tarih DESC LIMIT 1) s",
  "ozet": "select:t2c2"
 },
 {
  "d": "postgres",
  "ad": "distincton",
  "sql": "SELECT DISTINCT ON (musteri_id) musteri_id, tarih, tutar FROM satis ORDER BY musteri_id, tarih DESC",
  "ozet": "select:t1c3"
 },
 {
  "d": "postgres",
  "ad": "jsonops",
  "sql": "SELECT o.veri->>'ad' AS ad, (o.veri->'adres'->>'il')::text AS il, o.veri #>> '{a,b}' AS ab FROM olay o WHERE o.veri ? 'ad' AND o.veri @> '{\"tip\":\"x\"}'",
  "ozet": "select:t1c3"
 },
 {
  "d": "postgres",
  "ad": "ilike",
  "sql": "SELECT * FROM urun WHERE ad ILIKE '%kalem%' AND kod ~ '^[A-Z]{2}' AND etiketler && ARRAY['ofis']",
  "ozet": "select:t1c1"
 },
 {
  "d": "postgres",
  "ad": "matview",
  "sql": "CREATE MATERIALIZED VIEW mv_aylik AS SELECT date_trunc('month', tarih) AS ay, sum(tutar) AS tutar FROM satis GROUP BY 1; REFRESH MATERIALIZED VIEW CONCURRENTLY mv_aylik",
  "ozet": "view:t1c2 other:t0c0"
 },
 {
  "d": "postgres",
  "ad": "namedwindow",
  "sql": "SELECT tarih, tutar, avg(tutar) OVER w AS ort, rank() OVER w AS sira FROM satis WINDOW w AS (PARTITION BY bolge ORDER BY tarih)",
  "ozet": "select:t1c4"
 },
 {
  "d": "postgres",
  "ad": "unnestord",
  "sql": "SELECT s.id, u.urun, u.n FROM siparis s, unnest(s.urunler) WITH ORDINALITY AS u(urun, n)",
  "ozet": "select:t1c3"
 },
 {
  "d": "postgres",
  "ad": "percentile",
  "sql": "SELECT bolge, percentile_cont(0.5) WITHIN GROUP (ORDER BY tutar) AS medyan FROM satis GROUP BY bolge",
  "ozet": "select:t1c2"
 },
 {
  "d": "postgres",
  "ad": "updatefrom",
  "sql": "UPDATE musteri m SET toplam = x.t FROM (SELECT musteri_id, sum(tutar) t FROM satis GROUP BY musteri_id) x WHERE x.musteri_id = m.id",
  "ozet": "update:t2c1"
 },
 {
  "d": "postgres",
  "ad": "copy",
  "sql": "COPY (SELECT id, ad FROM musteri WHERE aktif) TO STDOUT WITH CSV HEADER",
  "ozet": "select:t1c2"
 },
 {
  "d": "postgres",
  "ad": "castarray",
  "sql": "SELECT id, tutar::numeric(10,2), etiketler[1] AS ilk, CAST(tarih AS date) FROM satis WHERE tarih >= current_date - 7",
  "ozet": "select:t1c4"
 },
 {
  "d": "postgres",
  "ad": "insertreturning",
  "sql": "INSERT INTO siparis (musteri_id, tutar) VALUES (1, 10) RETURNING id",
  "ozet": "insert:t0c2"
 },
 {
  "d": "postgres",
  "ad": "tablefunc",
  "sql": "SELECT * FROM jsonb_to_recordset((SELECT veri FROM ham LIMIT 1)) AS x(id int, ad text)",
  "ozet": "select:t1c4"
 },
 {
  "d": "mysql",
  "ad": "groupconcat",
  "sql": "SELECT d.ad, GROUP_CONCAT(DISTINCT u.kod ORDER BY u.kod SEPARATOR ';') AS kodlar FROM depo d JOIN urun u ON u.depo_id = d.id GROUP BY d.ad",
  "ozet": "select:t2c2"
 },
 {
  "d": "mysql",
  "ad": "insertignore",
  "sql": "INSERT IGNORE INTO etiket (ad) SELECT DISTINCT ad FROM ham_etiket; REPLACE INTO ayar (k, v) VALUES ('a', '1')",
  "ozet": "insert:t1c1 insert:t0c2"
 },
 {
  "d": "mysql",
  "ad": "limitoffset",
  "sql": "SELECT id, ad FROM urun ORDER BY ad LIMIT 20, 10",
  "ozet": "select:t1c2"
 },
 {
  "d": "mysql",
  "ad": "uservars",
  "sql": "SELECT @rn := @rn + 1 AS sira, ad FROM urun, (SELECT @rn := 0) r ORDER BY ad",
  "ozet": "select:t1c2"
 },
 {
  "d": "mysql",
  "ad": "dateformat",
  "sql": "SELECT DATE_FORMAT(tarih, '%Y-%m') AS ay, IF(tutar > 100, 'B', 'K') AS s, IFNULL(not_, '') AS n FROM satis WHERE tarih >= NOW() - INTERVAL 30 DAY",
  "ozet": "select:t1c3"
 },
 {
  "d": "mysql",
  "ad": "deletejoin",
  "sql": "DELETE s FROM satis s JOIN musteri m ON m.id = s.musteri_id WHERE m.silindi = 1",
  "ozet": "delete:t2c0"
 },
 {
  "d": "mysql",
  "ad": "jsontable",
  "sql": "SELECT j.ad FROM siparis s, JSON_TABLE(s.veri, '$.kalemler[*]' COLUMNS (ad VARCHAR(50) PATH '$.ad')) j",
  "ozet": "select:t1c1"
 },
 {
  "d": "mysql",
  "ad": "withrollup",
  "sql": "SELECT bolge, urun, SUM(adet) FROM satis GROUP BY bolge, urun WITH ROLLUP",
  "ozet": "select:t1c3"
 },
 {
  "d": "oracle",
  "ad": "connectby",
  "sql": "SELECT LEVEL, e.ad, SYS_CONNECT_BY_PATH(e.ad, '/') AS yol FROM calisan e START WITH e.mudur_id IS NULL CONNECT BY PRIOR e.id = e.mudur_id ORDER SIBLINGS BY e.ad",
  "ozet": "select:t1c3"
 },
 {
  "d": "oracle",
  "ad": "keepdense",
  "sql": "SELECT musteri_id, MAX(tutar) KEEP (DENSE_RANK LAST ORDER BY tarih) AS son_tutar FROM satis GROUP BY musteri_id",
  "ozet": "select:t1c2"
 },
 {
  "d": "oracle",
  "ad": "fetchfirst",
  "sql": "SELECT id, tutar FROM satis ORDER BY tutar DESC FETCH FIRST 10 ROWS ONLY",
  "ozet": "select:t1c2"
 },
 {
  "d": "oracle",
  "ad": "nextval",
  "sql": "INSERT INTO siparis (id, tutar) SELECT siparis_seq.NEXTVAL, tutar FROM ham_siparis",
  "ozet": "insert:t1c2"
 },
 {
  "d": "oracle",
  "ad": "qquote",
  "sql": "SELECT q'[O'Brien]' AS ad, NVL2(tel, 'var', 'yok') AS t FROM dual",
  "ozet": "select:t1c2"
 },
 {
  "d": "oracle",
  "ad": "mergedelete",
  "sql": "MERGE INTO stok h USING ham_stok k ON (h.kod = k.kod) WHEN MATCHED THEN UPDATE SET h.adet = k.adet DELETE WHERE h.adet = 0 WHEN NOT MATCHED THEN INSERT (kod, adet) VALUES (k.kod, k.adet)",
  "ozet": "merge:t2c3"
 },
 {
  "d": "oracle",
  "ad": "procpkg",
  "sql": "CREATE OR REPLACE PROCEDURE p_kapat(p_ay IN DATE) IS v_n NUMBER; BEGIN SELECT COUNT(*) INTO v_n FROM fatura WHERE ay = p_ay; IF v_n > 0 THEN UPDATE donem SET kapali = 1 WHERE ay = p_ay; END IF; COMMIT; END p_kapat;",
  "ozet": "other:t0c0 select:t1c1 update:t1c1 other:t0c0"
 },
 {
  "d": "oracle",
  "ad": "bulkcollect",
  "sql": "DECLARE TYPE t IS TABLE OF fatura%ROWTYPE; v t; BEGIN SELECT * BULK COLLECT INTO v FROM fatura WHERE durum = 'A'; FORALL i IN 1..v.COUNT INSERT INTO fatura_arsiv VALUES v(i); END;",
  "ozet": "select:t1c1 insert:t0c1"
 },
 {
  "d": "oracle",
  "ad": "withfunc",
  "sql": "SELECT tarih, TO_CHAR(tarih, 'YYYY-MM') ay, TRUNC(tarih, 'MM') ayb, ADD_MONTHS(tarih, -1) onceki FROM satis WHERE ROWNUM <= 10",
  "ozet": "select:t1c4"
 },
 {
  "d": "bigquery",
  "ad": "qualify",
  "sql": "SELECT musteri_id, tarih, tutar FROM `p.d.satis` WHERE TRUE QUALIFY ROW_NUMBER() OVER (PARTITION BY musteri_id ORDER BY tarih DESC) = 1",
  "ozet": "select:t1c3"
 },
 {
  "d": "bigquery",
  "ad": "starexcept",
  "sql": "SELECT * EXCEPT (gizli) REPLACE (ROUND(tutar, 2) AS tutar) FROM `p.d.satis`",
  "ozet": "select:t1c1"
 },
 {
  "d": "bigquery",
  "ad": "unnestoffset",
  "sql": "SELECT s.id, k, off FROM `p.d.sip` s, UNNEST(s.kalemler) AS k WITH OFFSET AS off",
  "ozet": "select:t1c3"
 },
 {
  "d": "bigquery",
  "ad": "tempfunc",
  "sql": "CREATE TEMP FUNCTION oran(a FLOAT64, b FLOAT64) AS (SAFE_DIVIDE(a, b)); SELECT bolge, oran(SUM(iade), SUM(satis)) AS iade_orani FROM `p.d.s` GROUP BY bolge",
  "ozet": "other:t0c0 select:t1c2"
 },
 {
  "d": "bigquery",
  "ad": "structsel",
  "sql": "SELECT STRUCT(m.ad AS ad, m.il AS il) AS musteri, s.tutar FROM `p.d.satis` s JOIN `p.d.musteri` m USING (musteri_id)",
  "ozet": "select:t2c2"
 },
 {
  "d": "bigquery",
  "ad": "datefns",
  "sql": "SELECT DATE_TRUNC(tarih, MONTH) ay, FORMAT_DATE('%Y-%m', tarih) f, DATE_DIFF(teslim, tarih, DAY) gun FROM `p.d.sevk` WHERE tarih BETWEEN DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY) AND CURRENT_DATE()",
  "ozet": "select:t1c3"
 },
 {
  "d": "bigquery",
  "ad": "ctas",
  "sql": "CREATE OR REPLACE TABLE `p.d.ozet` PARTITION BY ay AS SELECT DATE_TRUNC(tarih, MONTH) ay, SUM(tutar) tutar FROM `p.d.satis` GROUP BY 1",
  "ozet": "ctas:t1c2"
 },
 {
  "d": "sqlite",
  "ad": "upsert",
  "sql": "INSERT INTO stok (kod, adet) VALUES ('a', 1) ON CONFLICT(kod) DO UPDATE SET adet = adet + excluded.adet",
  "ozet": "insert:t0c2"
 },
 {
  "d": "sqlite",
  "ad": "strftime",
  "sql": "SELECT strftime('%Y-%m', tarih) AS ay, json_extract(veri, '$.ad') AS ad, COUNT(*) FROM olay GROUP BY 1, 2",
  "ozet": "select:t1c3"
 }
];
