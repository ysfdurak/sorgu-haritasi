# Destek matrisi: ne okunur, ne okunmaz

Sorgu Haritası bir derleyici değil, haritalayıcıdır: tanımadığı parçayı atlar, kalanı gösterir. Atladığı her parça ekranda **"Okunamayan parçalar"** kutusunda satır numarasıyla listelenir; harita "eksiksiz" gibi görünmez. Bu tablo `tests/corpus.mjs` (43 sorgu) ve `tests/kapsam.test.mjs` ile aynı tutulur (denetim GH-020).

| Diyalekt | Okunur (köken dahil) | Okunur, köken sınırlı | Okunmaz, bildirilir |
| --- | --- | --- | --- |
| T-SQL | SELECT, JOIN, CTE (özyinelemeli dahil), alt sorgu, CROSS/OUTER APPLY, OPENJSON … WITH, GROUPING SETS, STRING_AGG … WITHIN GROUP, OFFSET/FETCH, `SELECT INTO #geçici`, CREATE VIEW, INSERT…SELECT, **PIVOT/UNPIVOT (0.3.0)**, `FOR SYSTEM_TIME`, tablo değişkeni şeması, `NEXT VALUE FOR` | UPDATE/DELETE/MERGE: hedef ve kaynaklar, SET/INSERT sütunları · `OUTPUT … INTO` ikinci hedef · `INSERT … EXEC yordam` (yordamın içi bilinmez) · sabit dinamik SQL (0.3.0) · imleç `FOR SELECT` · CONTAINSTABLE/FREETEXTTABLE | Değişkenle kurulan dinamik SQL (`N'…' + @tablo`) · IF/WHILE akışı (içindeki sorgular ayrı okunur) |
| PostgreSQL | DISTINCT ON, LATERAL, `WITH RECURSIVE`, JSONB işleçleri (`->>`, `?`, `#>>`, `@>`), USING, `WITH ORDINALITY`, `COPY (SELECT …)` | `$$` gövdesi (sql/plpgsql, 0.3.0) · CTE içinde DML (`RETURNING`) ayrı ifade | SQL dışı dilde gövde (plpython vb.) |
| MySQL | Ters tırnaklı adlar, LIMIT, `WITH ROLLUP`, GROUP_CONCAT, `UPDATE … JOIN … SET`, `DELETE t FROM … JOIN`, JSON_TABLE, `@değişken :=`, `_utf8'…'` | Saklı yordam ve tetikleyici gövdesi (NEW/OLD, DECLARE değişkenleri) | |
| Oracle | CONNECT BY (SIBLINGS dahil), `(+)` dış birleşim, `LEVEL`/`ROWNUM`/`ROWID` sözde sütunları, `KEEP (DENSE_RANK …)`, FETCH FIRST, `q'[…]'`, `AS OF`, PIVOT | PL/SQL bloğu, `FOR r IN (SELECT…) LOOP`, `CURSOR … IS`, `BULK COLLECT`/`FORALL`, `INSERT ALL`, `EXECUTE IMMEDIATE '…'` | Dinamik pivot (`IN (ANY)`) |
| BigQuery | Ters tırnaklı proje.veri kümesi.tablo, UNNEST (`WITH OFFSET` dahil), yapı alanı, QUALIFY, `* EXCEPT/REPLACE`, PIVOT, `ARRAY(SELECT …)`, sondaki virgül, `CREATE TABLE … PARTITION BY … AS` | Betik (`DECLARE` değişkenleri, geçici işlev) | |
| SQLite | Temel SELECT ailesi, UPSERT, json_extract/strftime | | |

Tabloda yalnız testlerde sınanan yapılar yazılıdır: `tests/corpus.mjs` (43 sorgu), `tests/kapsam.test.mjs`, `tests/kullanim.mjs` (65 yaygın yapı) ve `tests/gercek.test.mjs` (gerçek dosyalardan çıkan kalıplar).

**Zorlama testi (2 Aralık 2026):** Apache Spark deposundaki 103 TPC-DS sorgusu (q14a: INTERSECT + ROLLUP, q64: 13 tablo ve virgüllü eski tip join, q23a, q72…) PostgreSQL ve BigQuery diyalektiyle okundu: çökme 0, ayrıştırma uyarısı 0, her biri < 50 ms. Sorgular lisans nedeniyle depoya konmadı; aynı denemeyi `git clone --depth 1 --filter=blob:none --sparse https://github.com/apache/spark` ile alıp tekrarlayabilirsin.

**Gerçek iş SQL'i (0.3.0, 2 Aralık 2026):** 395 açık kaynak dosya, 7.336 ifade: Microsoft WideWorldImporters (SSDT projesi: saklı yordamlar, ETL, tetikleyici, görünüm) ve AdventureWorks kurulum betiği, PostgreSQL pagila, MySQL sakila, Oracle örnek şemaları (sales_history, customer_orders, human_resources), Google bigquery-utils (izleme görünümleri, optimizasyon betikleri). Çökme 0; bildirim ~925 → 63. Kalan 63: değişkenle kurulan dinamik SQL (T-SQL 46, BigQuery 7), şablon yer tutucusu (`<input_table>`, 5) ve kaynakta gerçek bir hata (`FROM FROM`, 5). Yinelemek için: `git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/sql-server-samples` ve `git sparse-checkout set samples/databases/wide-world-importers/wwi-ssdt`.

**Şema türleri (0.4.0):** `CREATE TABLE` (sütun türü, `NOT NULL`, `PRIMARY KEY`/`UNIQUE`, `IDENTITY`/`SERIAL`) ve `INFORMATION_SCHEMA.COLUMNS` (`DATA_TYPE`, `IS_NULLABLE` sütunları varsa) okunur. Türe dayanan kurallar (tamsayı ortalaması, gizli tür dönüşümü, `ROW_NUMBER` tekilliği) şema yoksa hiç çalışmaz; tahmin edilmez. Kullanıcı tanımlı türler (`[dbo].[Name]`) tür olarak bilinmez ama `NOT NULL` bilgisi alınır.

**Proje taraması (0.4.0):** Okunan/yazılan tablo, `CREATE PROCEDURE/FUNCTION/VIEW/TRIGGER` ve `EXEC/CALL` çağrıları çıkarılır. Dinamik SQL'in yalnız sabit metinli olanı tabloya bağlanır; SSIS/ADF paketleri, uygulama kodundaki SQL ve 2 MB'ı aşan tek dosyalar (genelde veri yükleme betikleri) kapsam dışıdır; listede "atlandı" yazar.

Ortak:
- **Ad öneki tahmini (0.2.0):** Şema yokken tablo adı yazılmamış sütun, adı bir tablonun baş harfleriyle başlıyorsa (`ss_item_sk` → `store_sales`, `d_year` → `date_dim`) yalnız o tabloya *tahmini* bağlanır. Önek birden çok tabloya uyuyor ya da hiçbirine uymuyorsa eski davranış: tüm adaylar. Yanlış tahmin riski için risk notu ve Sütun kökeni "tahmini" der; kesin sonuç için şemayı yapıştır.
- **Tanımsız takma ad** (`SELECT x.a FROM t`): "Hangi tabloya ait olduğu bulunamayan ad" olarak bildirilir. 1 Aralık 2026'ya kadar BigQuery dışındaki diyalektlerde yapı alanı sanılıp sessiz kalıyordu; düzeltildi.
- **Belirsiz sütun** (tablo adı yazılmamış, iki tabloda da olabilir): tahmin edilmez, iki aday birden gösterilir.
- **Şema verilmezse** `SELECT *` sütunları bilinmez; şema yapıştırılınca çözülür.

> 🧪 **Bir test daha:** Kendi işindeki en uzun 5 gerçek rapor sorgusunu (kişisel veri çıkarılmış) yapıştırıp "Okunamayan parçalar" kutusunu say. Yeni bir yapı çıkarsa önce `tests/kapsam.test.mjs`'e satır ekle.
