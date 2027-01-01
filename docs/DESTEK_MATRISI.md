# Destek matrisi: ne okunur, ne okunmaz

Sorgu Haritası bir derleyici değil, haritalayıcıdır: tanımadığı parçayı atlar, kalanı gösterir. Atladığı her parça ekranda **"Okunamayan parçalar"** kutusunda satır numarasıyla listelenir; harita "eksiksiz" gibi görünmez. Bu tablo `tests/corpus.mjs` (43 sorgu) ve `tests/kapsam.test.mjs` ile aynı tutulur (denetim GH-020).

| Diyalekt | Okunur (köken dahil) | Okunur, köken sınırlı | Okunmaz, bildirilir |
| --- | --- | --- | --- |
| T-SQL | SELECT, JOIN, CTE (özyinelemeli dahil), alt sorgu, CROSS/OUTER APPLY, OPENJSON … WITH, GROUPING SETS, STRING_AGG … WITHIN GROUP, OFFSET/FETCH, `SELECT INTO #geçici`, CREATE VIEW, INSERT…SELECT, **PIVOT/UNPIVOT (0.3.0)**, `FOR SYSTEM_TIME`, tablo değişkeni şeması, `NEXT VALUE FOR` | UPDATE/DELETE/MERGE: hedef ve kaynaklar, SET/INSERT sütunları · `OUTPUT … INTO` ikinci hedef · `INSERT … EXEC yordam` (yordamın içi bilinmez) · dinamik SQL: sabit (0.3.0) ve parça parça kurulan (0.13.0) · imleç `FOR SELECT` · CONTAINSTABLE/FREETEXTTABLE | Değişkenle kurulan dinamik SQL (`N'…' + @tablo`) · IF/WHILE akışı (içindeki sorgular ayrı okunur) |
| PostgreSQL | DISTINCT ON, LATERAL, `WITH RECURSIVE`, JSONB işleçleri (`->>`, `?`, `#>>`, `@>`), USING, `WITH ORDINALITY`, `COPY (SELECT …)` | `$$` gövdesi (sql/plpgsql, 0.3.0) · CTE içinde DML (`RETURNING`) ayrı ifade | SQL dışı dilde gövde (plpython vb.) |
| MySQL | Ters tırnaklı adlar, LIMIT, `WITH ROLLUP`, GROUP_CONCAT, `UPDATE … JOIN … SET`, `DELETE t FROM … JOIN`, JSON_TABLE, `@değişken :=`, `_utf8'…'` | Saklı yordam ve tetikleyici gövdesi (NEW/OLD, DECLARE değişkenleri) | |
| Oracle | CONNECT BY (SIBLINGS dahil), `(+)` dış birleşim (haritada LEFT JOIN, 0.8.0), `LEVEL`/`ROWNUM`/`ROWID` sözde sütunları, `KEEP (DENSE_RANK …)`, FETCH FIRST, `q'[…]'`, `AS OF`, PIVOT | PL/SQL bloğu, `FOR r IN (SELECT…) LOOP`, `CURSOR … IS`, `BULK COLLECT`/`FORALL`, `INSERT ALL`, `EXECUTE IMMEDIATE '…'` | Dinamik pivot (`IN (ANY)`, `IN (SELECT …)`): sütunlar bilinmez; alt sorgunun tablosu haritada (0.8.6) |
| BigQuery | Ters tırnaklı proje.veri kümesi.tablo, UNNEST (`WITH OFFSET` dahil), yapı alanı, QUALIFY, `* EXCEPT/REPLACE`, PIVOT, `ARRAY(SELECT …)`, sondaki virgül, `CREATE TABLE … PARTITION BY … AS` | Betik (`DECLARE` değişkenleri, geçici işlev) | |
| Snowflake (0.5.0) | `payload:a.b[0]::STRING` yol erişimi, `::` dönüşüm, `:bind` ve `$1` değişkenleri, `@aşama/yol`, dizi `['A','B']` ve nesne `{'a':1}` sabiti, parantezsiz `FROM VALUES (…), (…)` (`column1`), `QUALIFY`, `IFF`, `SEMANTIC_VIEW(…)` (görünüm okunan nesne olur) | `$$` gövdesi (SQL dili), `CREATE PROCEDURE … LANGUAGE SQL` | `LANGUAGE PYTHON/JAVA` gövdesi, `<your db>` gibi şablon yer tutucuları |
| Databricks / Spark SQL (0.6.0) | Ters tırnaklı `katalog.şema.tablo`, `"…"` metin, Lakeflow/DLT: `CREATE OR REFRESH STREAMING TABLE / MATERIALIZED VIEW`, `CONSTRAINT … EXPECT … ON VIOLATION`, `STREAM(live.x)` ve `live.` öneki (aynı hattaki tabloya bağlanır), `USING DELTA`, `PARTITIONED BY`, `CLUSTER BY`, `TBLPROPERTIES`, struct alanı `a.b.c` ve `a.yapi.*`, `raw:a.b::string`, `GROUP BY ALL` / `ORDER BY ALL`, `MERGE … UPDATE SET * / INSERT *`, `DECLARE VARIABLE`, `${değişken}`, `cloud_files` / `read_files` | | Metric view (`WITH METRICS LANGUAGE YAML`) sütunları, `LATERAL VIEW explode` takma sütunları kısmen |
| SQLite | Temel SELECT ailesi, UPSERT, json_extract/strftime | | |

Tabloda yalnız testlerde sınanan yapılar yazılıdır: `tests/corpus.mjs` (43 sorgu), `tests/kapsam.test.mjs`, `tests/kullanim.mjs` (65 yaygın yapı) ve `tests/gercek.test.mjs` (gerçek dosyalardan çıkan kalıplar).

**Zorlama testi (2 Aralık 2026):** Apache Spark deposundaki 103 TPC-DS sorgusu (q14a: INTERSECT + ROLLUP, q64: 13 tablo ve virgüllü eski tip join, q23a, q72…) PostgreSQL ve BigQuery diyalektiyle okundu: çökme 0, ayrıştırma uyarısı 0, her biri < 50 ms. Sorgular lisans nedeniyle depoya konmadı; aynı denemeyi `git clone --depth 1 --filter=blob:none --sparse https://github.com/apache/spark` ile alıp tekrarlayabilirsin.

**Gerçek iş SQL'i (0.3.0, 2 Aralık 2026):** 395 açık kaynak dosya, 7.336 ifade: Microsoft WideWorldImporters (SSDT projesi: saklı yordamlar, ETL, tetikleyici, görünüm) ve AdventureWorks kurulum betiği, PostgreSQL pagila, MySQL sakila, Oracle örnek şemaları (sales_history, customer_orders, human_resources), Google bigquery-utils (izleme görünümleri, optimizasyon betikleri). Çökme 0; bildirim ~925 → 63. Kalan 63: değişkenle kurulan dinamik SQL (T-SQL 46, BigQuery 7), şablon yer tutucusu (`<input_table>`, 5) ve kaynakta gerçek bir hata (`FROM FROM`, 5). Yinelemek için: `git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/sql-server-samples` ve `git sparse-checkout set samples/databases/wide-world-importers/wwi-ssdt`.

**Snowflake (0.5.0, 2 Aralık 2026):** Snowflake-Labs/sfquickstarts deposundaki 194 `.sql` dosyası (Cortex, semantik görünüm, Snowpark kurulum betikleri). Bildirim 496 → 68. Kalan 68'in hepsi kaynakta doldurulmamış şablon yer tutucusu (`<your db>.<your schema>.TABLO`, `USER$<your user>`); bunlar gerçekten geçersiz SQL'dir.

**Lehçe bazında ölçüm (0.8.6, 27 Aralık 2026):** sqlfluff projesinin dokuz lehçedeki 1.643 sınama dosyası okundu (çökme 0). Yalnız sorgu içeren 274 dosyada (1.355 ifade) bulunan tablolar sqlglot 30.41 ile karşılaştırıldı (`tools/lehce-olcum/`). Bu dosyalar ayrıştırıcıyı zorlamak için yazılmış uç örneklerdir; gündelik iş sorgusu bundan kolaydır.

**Yazan ifadeler ölçümü (27 Aralık 2026, yayımlanmadı):** aynı 1.643 dosyadan sqlglot'un ayrıştırabildiği ve INSERT, MERGE ya da CREATE TABLE/VIEW … AS (ya da CLONE) içeren 75 dosyanın tamamında okunan tablolar ve yazılan hedefler dosya düzeyinde karşılaştırıldı (`tools/lehce-olcum/yazan.mjs`, `yazan-karsilastir.py`). Önce: ikisi de aynı 52/75 (okunan 62, yazılan 56), bildirimsiz fark 13. Sonra: 56/75 (okunan 65, yazılan 59), bildirimsiz fark 10; 1.643 dosyada çökme 0, tablo kaybeden dosya 1 (postgres `table_command`: `FROM (TABLE t)` önceden "table" adlı uydurma tablo yazıyordu), tablo ya da hedef kazanan 21. Yalnız sorgu içeren 274 dosyadaki sonuç değişmedi (259/274). sqlglot 497 dosyayı ayrıştıramıyor; onlar bu karşılaştırmaya girmez.

Düzelen yazımlar: Snowflake / Databricks `INSERT [OVERWRITE] ALL | FIRST … INTO …`, `INSERT OVERWRITE INTO`; Spark `INSERT INTO h TABLE k`, `INSERT INTO h FROM k SELECT …`, `FROM k INSERT INTO h SELECT … [INSERT …]`, `FROM k SELECT …`, `INSERT WITH SCHEMA EVOLUTION`, `REPLACE ON koşul`, `REPLACE TABLE … AS`; PostgreSQL / MySQL `TABLE t` (ifade, alt sorgu, CTE, görünüm, CTAS, INSERT kaynağı), `INSERT INTO h AS takma_ad`, `OVERRIDING SYSTEM VALUE`; MySQL `REPLACE LOW_PRIORITY | DELAYED`, `VALUE (…)`; T-SQL `INSERT TOP (n) [PERCENT]`; `IDENTIFIER('vt.sema.tablo')`; `CREATE TABLE … [SHALLOW | DEEP] CLONE | COPY kaynak`.

Genel güvence: INSERT tanınıp satırların kaynağı okunamazsa, `CREATE TABLE … AS` ardından okunamayan bir şey gelirse (`AS EXECUTE hazır_sorgu`), FROM ile başlayan ifadenin devamı okunamazsa (boru yazımı `|>` BigQuery ve Databricks'te 0.14.0'dan beri okunur; öteki lehçelerde devamı bildirilir) ya da tablo adı çalışırken belirleniyorsa (`IDENTIFIER(:ad)`) "okunamayan parça" bildirimi çıkar. 1.643 dosyanın 12'sinde bildirim arttı; hepsi bu dört durumdan biri.

**İfade ortasında duran okuma (27 Aralık 2026, ikinci tur):** ifade okunduktan sonra ne `;` ne yeni bir ifade geliyorsa kalan parça `unexpected` diye bildirilir. Bu denetim 1.909 sqlfluff dosyasının 116'sında yeni bildirim çıkardı (oralarda önceden sessizdi); Microsoft örnekleri (WideWorldImporters, AdventureWorks), iki dbt projesi ve TPC-DS / TPC-H sorgularından oluşan 561 temiz dosya ve sorguda yeni bildirim 0. Bildirilen ama okunmayan gerçek yazım örnekleri: PostgreSQL `|/`, `<->`, `^@`, `JOIN … USING (…) AS ad`; Oracle `**`, `MULTISET`, `LOG ERRORS`; MySQL çok tablolu `DELETE t1, t2 FROM …`; Spark `GROUP BY … GROUPING SETS`; T-SQL iç içe `JOIN … ON … ON`.

Kalan 19 farkın nedeni (ikinci turdan sonra da 56/75; bildirimsiz fark 9):

| Dosya (sqlfluff) | Fark | Neden |
|---|---|---|
| oracle/create_view, snowflake/create_view, create_view_governance, create_materialized_view, create_dynamic_table_clauses, sparksql/create_view, databricks_dlt_create_view, tsql/create_view (8) | bizde fazla hedef ve kaynak | sqlglot bu CREATE ifadelerini ayrıştıramıyor (ham komut sayıyor); bizdeki okuma doğru |
| snowflake/insert | bizde fazla hedef t1, t2 | çok tablolu eklemenin hedefleri; sqlglot hedef olarak vermiyor. Dosyada bir `unresolved` bildirimi var: `VALUES (…, "10 + 20")` adsız ifadenin kendiliğinden adına bağlanamıyor |
| sparksql/insert_overwrite_directory_hive | bizde fazla hedef | hedef klasör; tanım farkı |
| tsql/openquery | bizde fazla hedef `?` | `INSERT OPENQUERY(…)`: hedef uzak sorgu; bildirimli |
| snowflake/identifier_pseudo_function | hedef `identifier($table_name)` | değişkenden gelen ad; sqlglot değişkenin değerini izliyor, biz "bilinmiyor" diyoruz (bildirimli) |
| snowflake/create_clone | okunan mytestdb, testschema eksik | `CREATE DATABASE | SCHEMA … CLONE`: tablo değil; haritaya girmez |
| databricks/pipeline_parameters | ad farkı | `${kaynak}` parametresi bizde olduğu gibi yazılır |
| oracle/sqlplus_set | bizde fazla `dual` | sqlglot SQL*Plus komutundan sonrasını okumuyor |
| snowflake/snowflake_scripting_bind_variables | yordam adı / hedef `t` | sqlglot `CALL yordam` adını tablo sayıyor; `INSERT INTO t` bizde hedef |
| databricks/merge_into | hedef ve kaynak eksik | **gerçek sınır:** `MERGE WITH SCHEMA EVOLUTION INTO`; okunmuyor, bildiriliyor (`expected`) |
| databricks/named_parameters | okunan `catalog_name` eksik | **gerçek sınır:** `IDENTIFIER(:katalog || '.' || …)` içeren bir yazım; bildiriliyor (`unexpected`) |
| oracle/temporary_table | bizde fazla hedef `rows` | **gerçek hata, düzeltilmedi:** `CREATE GLOBAL TEMPORARY TABLE … (…) ON COMMIT DELETE ROWS` içindeki `DELETE ROWS` ayrı bir DELETE ifadesi sanılıyor, bildirim yok |

| Lehçe | Sorgu dosyası | Tablolar aynı (önce → sonra) | Kalan farkın nedeni |
|---|---|---|---|
| SQL Server | 25 | 21 → 21 | tanım farkı: `SELECT INTO` hedefi, `#geçici` adı, `OPENDATASOURCE`; `OUTER APPLY tablo`yu sqlglot kaçırıyor |
| PostgreSQL | 30 | 26 → 27 | tanım farkı: `SELECT … INTO` hedefi |
| MySQL | 47 | 45 → 45 | tanım farkı: `FOR UPDATE OF` listesi |
| Oracle | 21 | 17 → 18 | tanım farkı: `BULK COLLECT INTO` değişkeni, `tablo@bağlantı`, `FOR UPDATE OF` |
| BigQuery | 47 | 45 → 46 | tanım farkı: `ML.PREDICT(MODEL …)` modeli |
| Snowflake | 43 | 38 → 41 | tanım farkı: dosya biçimi adı · **gerçek sınır:** `SELECT limit AS ad` (anahtar sözcük sütun adı olarak) okunamaz, bildirilir |
| Databricks / Spark SQL | 56 | 53 → 56 | |
| SQLite | 5 | 5 → 5 | |

Ölçülen yalnız "hangi tablolar okunuyor"dur; birleşim koşulu ve sütun kökeni bu koşuda karşılaştırılmadı. Bulunan dokuz gerçek eksik `tests/gercek-soz-dizimi.test.mjs`'de kısa örnekle duruyor.

**Bağımsız ayrıştırıcıyla karşılaştırma (0.8.3, 22 Aralık 2026):** sqlfluff ve sqlglot projelerinin sınama sorguları (sekiz diyalekt, 2.605 ifade; TPC-H ve TPC-DS dahil) hem Sorgu Haritası'yla hem sqlglot ile okundu. Tablo kümesi aynı olan ifade 2.431 → 2.543. Kalan 62'nin çoğu tanım farkı (sqlglot `SELECT INTO` hedefini ve `FOR UPDATE OF` listesini tablo sayar, `#geçici` adındaki `#`'i atar); gerçekten okunamayan 15 ifade ekranda bildirilir (dinamik `PIVOT … IN (SELECT …)`, Spark `TRANSFORM … USING`, Snowflake aşama dosyası). Sütun kökeni 2.072 sütunda karşılaştırıldı, 1.921'i aynı; farkların incelenenleri pencere (`OVER`) ve PIVOT anahtarını da köken sayan tercihimizden ya da sqlglot'un eksik izlemesinden geliyor. Kalıplar: `tests/gercek-soz-dizimi.test.mjs`.

**dbt (0.5.0):** `{{ ref('m') }}` → `m`, `{{ source('a','b') }}` → `a.b`, `{{ makro('sutun') }}` → `makro(sutun)` (soy kopmasın), CTE gövdesinin tamamını üreten makro (`dbt.date_spine`) → içi bilinmeyen tablo fonksiyonu, `{% if %}` ilk dal okunur ve `else` dalı atlanır, `{% macro %}` gövdesi ve `{# #}` boşaltılır. Her parça aynı uzunlukta metinle değiştirilir; satır numaraları dosyayla aynıdır. Projede dosya adı modelin tablosu olur (`CREATE VIEW model AS …`; `materialized='table'` ise TABLE), modeller ref sırasıyla okunur ve her modelin sütunları sonrakine şema olur. Sınama: dbt-labs/jaffle-shop (13 model, 2 makro): okunamayan parça 0. 0.5.1'den beri `schema.yml` okunur: model/kaynak/seed/snapshot ve sütun açıklamaları sözlüğe, `not_null`/`unique` testleri ve `constraints` şemaya (NOT NULL, tekil anahtar) girer; `{{ doc('x') }}`, `.md` dosyasındaki `{% docs x %}` bloğundan çözülür. jaffle-shop: 23 test, 41 açıklama. Okunmayan: `accepted_values`/`relationships` testlerinin anlamı, semantic model ve metric tanımları, `{% for %}` ile üretilen sütun listeleri (döngü bir kez açılır), paket makrolarının (dbt_utils) gerçek SQL'i.

**Rapor katmanı (0.5.0):** Power BI `.tmdl` ve `model.bim` (Power Query M: `Sql.Database(…, [Query="…"])`, `Value.NativeQuery`, `{[Schema=…, Item=…]}[Data]` ile tablo seçimi, Snowflake `Name/Kind` gezinmesi), SSIS `.dtsx` (Execute SQL görevi `SqlStatementSource`, veri akışı OLE DB kaynağı → hedefi, kaynakta `EXEC` → `INSERT INTO hedef EXEC …`) ve SSRS `.rdl` (`CommandText`). **0.5.1:** `.pbit` tam okunur (`DataModelSchema`). `.pbix` dosyasında `DataMashup` içindeki Power Query sorguları (`Formulas/Section1.m`) okunur. Model yalnız XPress9 sıkıştırmalı `DataModel` içindeyse "model açılamadı" yazar ve .pbit/PBIP yolunu gösterir. Sınama: Microsoft powerbi-desktop-samples'tan 7 dosya (2019 tarihli 3 .pbix ve 1 .pbit okundu; 2020 sonrası 3 .pbix'te not çıktı; çökme 0). SQL dışı kaynaklar (Excel, OData, gömülü tablo) tablo sayılmaz, dosya "SQL kaynağı yok" diye listelenir. Sınama: WideWorldImporters `DailyETLMain.dtsx` (66 adım).

**Databricks (0.6.0, 2 Aralık 2026):** databricks/delta-live-tables-notebooks ve databricks-demos/dbdemos-notebooks depolarındaki 82 `.sql` defter dosyası. Bildirim 156 → 5. Kalan 5'i YAML ile tanımlanan metric view sütunlarıdır. Diyalekt tahmini 82 dosyanın 62'sinde Databricks, kalanlar düz SQL.

**Measure Sieve ile ortak yapı (0.7.0):** `.pbix` içindeki sıkıştırılmış model (XPress9 + ABF + metadata SQLite) ve "kullanılıyor mu" kararı Measure Sieve'in kodundan gelir (`web/js/ortak/`, kaynağı ve SHA-256 parmak izi `KAYNAK.json`'da). Kopya elle değişirse test, Measure Sieve'den ayrışırsa "Ortak okuyucu" CI işi kırmızı yanar. Sınama: aynı 12 dosyada (PBIP-TMSL, PBIP-TMDL, PBIR, 2 .pbit, 7 Microsoft .pbix) iki aracın kullanılmayan ölçü ve sütun listeleri birebir aynı. Karar artık şunları da "kullanılıyor" sayar: hiyerarşi düzeyiyle görsele konan alan, tablo anahtarı ve tarih tablosu sütunu, tablo adı yazılmadan başvurulan sütun, biçim dizesi ve KPI ifadeleri. "Zincir": yalnız kullanılmayan başka ölçülerin kullandığı ölçü.

**Power BI anlam katmanı (0.6.0):**
- **Okunan biçimler:** TMDL (`table`, `measure`, `column`, hesaplanmış sütun, ``` ile çok satırlı DAX, `sourceColumn`, `isHidden`, `sortByColumn`, `relationship` içinde `fromColumn`/`toColumn`/`crossFilteringBehavior`/çokluk), model.bim / .pbit `DataModelSchema`, eski rapor düzeni (`Report/Layout`, PBIP `report.json`: sayfa, görsel, görsel ve sayfa filtreleri, takma adlı alanlar), PBIR (`pages/*/page.json`, `visuals/*/visual.json`; .pbix içindeki PBIR de).
- **DAX başvuruları:** `'Tablo'[Ad]`, `Tablo[Ad]`, `[Ad]`. Metin ve yorum içi sayılmaz. VAR değişkenleri ve ADDCOLUMNS gibi sanal sütunlar "olmayan alan" sayılmaz.
- **Sınama:** alisonpezzott/pbi_file_formats (aynı rapor 4 biçimde: .pbit, PBIP-TMSL, PBIP-TMDL, PBIR) ve Microsoft powerbi-desktop-samples'tan 4 dosya.
- **Okunmayan:** hesaplama grupları, alan parametreleri, RLS rolleri, yer imleri; görsel düzeyinde ölçü (visual calculations); DAX'ta USERELATIONSHIP ile etkinleşen pasif ilişki ayrımı.

**Açıklamalar / iş sözlüğü (0.5.0):** `sp_addextendedproperty 'MS_Description'` (adlı, sıralı, köşeli parametre; tablo ve sütun düzeyi), `COMMENT ON COLUMN/TABLE`, sütun tanımında `COMMENT '…'` ve tablo `COMMENT = '…'`, BigQuery `OPTIONS(description="…")`. Sınama: AdventureWorks kurulum betiği (538 `MS_Description`, 528'i tablo/sütun: hepsi okundu; geri kalanlar dosya grubu, tetikleyici vb.).

**Şema türleri (0.4.0):** `CREATE TABLE` (sütun türü, `NOT NULL`, `PRIMARY KEY`/`UNIQUE`, `IDENTITY`/`SERIAL`) ve `INFORMATION_SCHEMA.COLUMNS` (`DATA_TYPE`, `IS_NULLABLE` sütunları varsa) okunur. Türe dayanan kurallar (tamsayı ortalaması, gizli tür dönüşümü, `ROW_NUMBER` tekilliği) şema yoksa hiç çalışmaz; tahmin edilmez. Kullanıcı tanımlı türler (`[dbo].[Name]`) tür olarak bilinmez ama `NOT NULL` bilgisi alınır.

**Proje taraması (0.4.0):** Okunan/yazılan tablo, `CREATE PROCEDURE/FUNCTION/VIEW/TRIGGER` ve `EXEC/CALL` çağrıları çıkarılır. Dinamik SQL (T-SQL) 0.13.0'dan beri parça parça kurulmuş olsa da okunur; adı çalışırken belli olan tablo listeye girmez, dosyada bildirilir; ADF hatları, uygulama kodundaki SQL ve 2 MB'ı aşan tek dosyalar (genelde veri yükleme betikleri) kapsam dışıdır; listede "atlandı" yazar.

Ortak:
- **Ad öneki tahmini (0.2.0):** Şema yokken tablo adı yazılmamış sütun, adı bir tablonun baş harfleriyle başlıyorsa (`ss_item_sk` → `store_sales`, `d_year` → `date_dim`) yalnız o tabloya *tahmini* bağlanır. Önek birden çok tabloya uyuyor ya da hiçbirine uymuyorsa eski davranış: tüm adaylar. Yanlış tahmin riski için risk notu ve Sütun kökeni "tahmini" der; kesin sonuç için şemayı yapıştır.
- **Tanımsız takma ad** (`SELECT x.a FROM t`): "Hangi tabloya ait olduğu bulunamayan ad" olarak bildirilir. 1 Aralık 2026'ya kadar BigQuery dışındaki diyalektlerde yapı alanı sanılıp sessiz kalıyordu; düzeltildi.
- **Çift sayım, şemasız:** join sütununun adından anlaşılmıyorsa (`e.kod = t.kod`) bulgu verilmez, özet "denetlenemedi" der ve tam puan yazılmaz. Adlarda çoğul eki (-s, -es, -ies, -ler, -lar) soyulur.
- **Haritalanmayan ama bildirilen:** `TRUNCATE TABLE` ve `DROP TABLE` (geçici tablolar hariç) atlananlar kutusunda yazar, proje taramasında yazma sayılır (0.8.0).
- **Sürüm farkı:** adların büyük/küçük harfi fark sayılmaz (PostgreSQL, Oracle ve Snowflake'te tırnaklı adlar hariç); metin sabitlerinde harf farkı fark sayılır.
- **Belirsiz sütun** (tablo adı yazılmamış, iki tabloda da olabilir): tahmin edilmez, iki aday birden gösterilir.
- **Şema verilmezse** `SELECT *` sütunları bilinmez; şema yapıştırılınca çözülür.

> 🧪 **Bir test daha:** Kendi işindeki en uzun 5 gerçek rapor sorgusunu (kişisel veri çıkarılmış) yapıştırıp "Okunamayan parçalar" kutusunu say. Yeni bir yapı çıkarsa önce `tests/kapsam.test.mjs`'e satır ekle.

**Tarayıcıda çalışan açık kaynak araçlarla karşılaştırma (30 Aralık 2026):** FlowScope (`@pondpilot/flowscope-core` 0.10.3) ve SQL Crack (o günkü ana dal) çekirdekleri Node'da, aynı dosyalarla koşturuldu.

| Ölçü | Sorgu Haritası | SQL Crack | FlowScope |
|---|---|---|---|
| Yalnız sorgu içeren 274 dosya: okunan tablolar sqlglot ile aynı | 259 | 225 | 257 |
| 141 T-SQL iş dosyasında (Microsoft örnekleri) FROM/JOIN'de geçen 426 tablodan bulunan | 407 | 409 | 131 |
| Hata vermeden yanlış sonuç veren 35 yazımdan söylenen | 22 → 30 (0.10.0) | 2 | 3 |

35 yazımı biz seçtik; bağımsız bir ölçüt değildir. Yalnız hatalı yazımda çıkıp doğrusunda çıkmayan ve sorunu adıyla söyleyen bulgu sayıldı, biçim ve dizin önerileri sayılmadı. Şemaya bağlı olanlarda şema verildi. İki aracın asıl amacı bu değildir: FlowScope sütun kökeni, 38 lehçe ve SQLFluff biçim kuralları sunar, SQL Crack sorgu akışını çizer. Söylenmeyen beş yazım: NULL'u da dışlayan `<>`, joker'siz LIKE, sütun listesiz INSERT, birden çok satır dönebilen alt sorgu ve LEFT JOIN sonrası ortalama.

**Yüksek riskli uyarıların ne kadarı doğru (0.11.0, 30 Aralık 2026):** Uyarılar kaynak kodda tek tek okunup üçe ayrıldı: yanlış alarm, doğru ama zararsız ya da bilerek yazılmış, gerçek hata.

| Küme | Sürüm | Yüksek uyarı | Okunan | Yanlış alarm | Doğru ama zararsız | Gerçek hata |
|---|---|---|---|---|---|---|
| Geniş sınamanın kümesi (veritabanı motorlarının kendi testleri hariç) | 0.10.2 | 1.418 | 240 | %14 (±3) | %81 (±4) | %5 (±2) |
| İkinci grup: hiç kullanılmamış depolar, 4.211 dosya | 0.11.0'ın ilk hâli | 332 | 160 | yaklaşık %58 | – | – |
| Üçüncü grup: hiç kullanılmamış depolar, 7.752 dosya | 0.11.0'ın ikinci hâli | 565 (0.10.2'de 1.844) | 185 | %5 | %87 | %8 |
| Üçüncü grup, WHERE'siz UPDATE/DELETE hariç | aynı | 179 | 155 | %17 | %58 | %25 |

İkinci gruptaki %58'in neredeyse tamamı tek deponun yinelediği tek kalıptı (`RIGHT JOIN … ON 1=0`); düzeltildi. Bu grup, kuralları yalnız baktığımız örneklere uydurduğumuzu gösterdi, bu yüzden üçüncü grup açıldı. Üçüncü grupta çıkan nedenlerin çoğu da düzeltildi (yayımlanan sürümde o grupta 491 yüksek uyarı var), ama düzeltmeden sonra yeni bir grupla ölçülmedi: tablodaki son iki satır düzeltmeden önceki hâldir.
Önemi düşürülen ya da kalkan 1.355 uyarıdan rastgele 57'si de okundu: biri gerçek hataydı ve yeniden yüksek yapıldı. İlk ölçümdeki 20 gerçek hatanın 19'u yüksek, biri orta düzeyde duruyor.
Sınırlar: etiketleri tek kişi değil tek yapay zekâ okuması (Claude) koydu, ikinci bir göz bakmadı; örnekler açık kaynak koddur; üçüncü gruptaki gerçek hataların çoğu tek yapımcının (Fivetran) aynı kalıpla yazılmış karşılaştırma testleridir (FULL JOIN'den sonra eksik satırı eleyen WHERE); ölçüm, söylenmeyen hataları göstermez.

**Geniş sınama (0.10.2, 30 Aralık 2026):** Açık kaynak projelerden, Kaggle Learn'ün resmi SQL derslerinden (GitHub kopyası, 62 sorgu) ve sqlfluff örneklerinden 38.841 SQL örneği, yaklaşık 350.000 ifade. Yayındaki 0.10.1 ile aynı örneklerde:

| Lehçe | Örnek | Bir parçası okunamayan | Önemli uyarı |
|---|---|---|---|
| SQL Server | 5.925 | 192 → 78 | 324 → 230 |
| PostgreSQL (Trino dahil) | 11.488 | 2.093 → 110 | 2.009 → 728 |
| MySQL | 1.455 | 18 → 14 | 185 → 103 |
| Oracle | 3.192 | 142 → 69 | 139 → 100 |
| BigQuery | 7.495 | 331 → 139 | 1.405 → 204 |
| Snowflake | 6.950 | 166 → 138 | 254 → 99 |
| Databricks / Spark | 1.992 | 173 → 75 | 754 → 530 |
| SQLite | 344 | 9 → 9 | 9 → 7 |
| **Toplam** | **38.841** | **3.124 → 632** | **5.079 → 2.001** |

Önemli uyarı sayısına WHERE'siz UPDATE/DELETE katılmadı (kurulum ve test betiklerinde bilerek yazılır). Yalnız sorgu içeren 6.107 örnekte okunan tablo kümesi sqlglot ile %99,2 aynı.
Sınırlar: kalan uyarıların hepsi elle okunmadı, her lehçe ve kural için rastgele örnek okundu; "doğru uyarı oranı" diye bir sayı verilmez. Databricks'te kalanların çoğu Spark'ın kendi test sorgularından gelir (sınır durumları için yazılmış). SQLite ve başlangıç düzeyi PostgreSQL örnekleri az. Dune Spellbook Trino'dur, PostgreSQL ile okundu. Yeniden koşma: `tools/genis-tarama/BENI-OKU.md`.

## Yayımlanmış kural listesiyle karşılaştırma ve gereksiz uyarı ölçümü (31 Aralık 2026)

- **Kural listesi:** Yaygın bir SQL Server denetim aracının herkese açık 128 kuralının her biri için kendi yazdığımız bir hatalı, bir doğru örnek denendi. 0.12.0 19'unu söylüyordu; 16 yeni kuralla 72'sini söylüyor (kalanlar: [kural karşılaştırması](KURAL_KARSILASTIRMASI.md)). Kalanların çoğu yazım, adlandırma ya da bilerek yazılan ipuçları (`OPTION`, `INDEX`, `WAITFOR`); bunları almadık. Aracın kendisi çalıştırılmadı, sayı onun başarısını göstermez.
- **Gereksiz uyarı:** 110 gerçek SQL Server dosyasında orta ve yüksek düzeyde 233 uyarının yaklaşık 103'ü (%44) okununca işe yaramaz çıktı (sistem görünümünde `NOLOCK` 53, `CREATE TABLE … AS SELECT *` 13, sayı üreten `TOP`). Düzeltmeden sonra 109 uyarı kaldı.
- **Düzeltirken bakılmamış 150 dosyada:** 256 uyarı 136'ya indi. Bu dosyalar okununca iki kalıp daha bulundu (`inserted` tablosu, geçici listeyi tüketen `TOP 1 @x`) ve 116'ya indi.
- **2.525 T-SQL dosyasında** yeni "yüksek" kurallardan (yordam çağrısı, imleç, kaldırılmış yazım) hiç uyarı çıkmadı: çalışan kodda boşuna söylemiyorlar.

## Köken araçlarının kendi sınavları (0.13.2, 1 Ocak 2027)

Üç açık kaynak aracın deposundaki sorular ve beklenen cevaplar metin olarak okundu, bizim programdan geçirildi. Soruları ve cevapları biz seçmedik; üçüne de bu sürümden önce hiç bakılmamıştı. "Gerçek hata", tanım farkları tek tek ayıklandıktan sonra kalandır; ayıklamayı biz yaptık.

| Sınav | Soru | İlk koşuda gerçek hata | Düzeltmeden sonra |
|---|---|---|---|
| sqllineage, sütun kökeni | 357 | 28 | 3 |
| DataHub, desteklediğimiz lehçeler | 121 | 5 | 0 |
| OpenLineage, tablolar | 166 | 10 | 0 |

- **İlk koşu sütunu asıl ölçüdür.** Düzeltmeden sonraki sayı, sorular görüldükten sonradır. DataHub ve OpenLineage, sqllineage düzeltmeleri bittikten sonra açıldı.
- **Ayıklanan tanım farkları:** güncellenen hedefin okunan sayılması, ara tablonun gösterilmesi, yüklenen dosyanın kaynak sayılması (sqllineage sayar, DataHub saymaz), yapı sütununun alanı, `DROP` ve `TRUNCATE`'in yazma sayılması, kullanılmayan CTE'nin tabloları, `CREATE TABLE … LIKE` (yalnız yapıyı kopyalar).
- **Kalan 3:** Teradata'nın `(TITLE '…')` yazımı, lehçesi yazılmamış tek sorguda yanlış tahmin ve `LEFT JOIN … USING` ile birleşen sütunda yalnız soldaki tablonun gösterilmesi. ClickHouse ve Teradata desteklenen lehçeler arasında değildir.
- **Gerçek dosyalar:** 14.000 açık kaynak SQL dosyasında 0.13.1 ile karşılaştırıldı; 66 dosyada sonuç değişti, değişen köken satırları okundu, çökme yok.


## Başka araçların kendi dosyaları (0.14.0, 1 Ocak 2027)

Dosyaları ve beklenen cevapları o araçların depolarından aldık; hangi depoya bakılacağını biz seçtik. Karşılaştırılabilir kuralları biz ayırdık: girinti, büyük harf ve takma ad gibi yazım kuralları dışarıda bırakıldı.

| Sınav | Ne soruldu | İlk koşu | Düzeltmeden sonra |
|---|---|---|---|
| SQLFluff, lehçe dosyaları | Ortak lehçelerdeki yaklaşık 2.240 dosya okunuyor mu | 128 dosyada okunamayan parça | 71 |
| SQLFluff, kural örnekleri | 3.168 örnek okunuyor mu | 97 | 53 |
| Squawk, PostgreSQL geçişleri | 18 ortak kuralda hatalı örnek söyleniyor mu | bu kurallar yoktu | 68 / 91 |
| Squawk, temiz örnekler | Boşuna uyarı var mı | – | 4 / 101 |
| SQLGlot, TPC-H ve TPC-DS | 121 sorguda sütun kökeni aynı mı (şemayla) | – | 684 / 684 sütun |
| SQLGlot, aynı sorgular şemasız | Aynı soru | – | 638 / 684 sütun |
| FlowScope, 98 bağlı görünüm | Sütun kökeni SQLGlot ile aynı mı | – | 1.580 / 1.580 sütun |

- **İlk koşu sütunu asıl ölçüdür.** Düzeltmeden sonraki sayı, örnekler görüldükten sonradır. "–" olan satırlarda ilk koşu ayrı kaydedilmedi.
- **Squawk'ta söylemediğimiz 23 örneğin çoğu bilerek:** tablo aynı betikte kurulduysa kilit kimseyi bekletmez, söylenmez. Temiz örnekteki 4 uyarının ikisi PostgreSQL 19'a özgü seçenektir.
- **SQLGlot hakem değildir:** aynı cevabı vermek iki aracın da doğru olduğunu kanıtlamaz, yalnız ayrılmadıklarını gösterir.
- **TPC-DS'te bulunan:** SQLGlot deposundaki kopyada 78 numaralı sorguda `cs_item_sk = cs_item_sk`; sütun kendisiyle karşılaştırılıyor.
- **Gerçek dosyalar:** 14.000 açık kaynak SQL dosyasında çökme yok.

## Hiç bakılmamış depolarda gereksiz uyarı (0.14.0, 1 Ocak 2027)

Üç turda 236 açık kaynak depo indirildi; her turun depoları önceki turda kullanılmadı. Son turda 83 depodan 1.775 dosya var (depo başına en çok 60).

| Son tur, ilk koşu | 0.13.2 | 0.14.0 |
|---|---|---|
| Yüksek | 200 | 86 |
| Orta | 363 | 279 |
| Bilgi notu | 3.944 | 3.963 |

- **Okuma:** 0.14.0'ın 365 yüksek ve orta uyarısından rastgele 60'ı kaynak kodda okundu. 26'sı işe yarar, 34'ü gereksizdi. Gereksizlerin 10 kadarı test ve örnek veri dosyalarındaydı.
- **Sonra:** okunan kalıplar kapatıldı; aynı dosyalarda yüksek 53'e, orta 241'e indi. Bu sayı dosyalar görüldükten sonradır, yeni bir ölçüm değildir.
- **Sınır:** okuyan biziz ve şema yoktu. Şema verildiğinde çift sayım ve `NOT IN` uyarıları kesinleşir ya da susar.
- **Lehçe tahmini:** e-posta adresleri değişken sanıldığı için bazı MySQL dosyaları T-SQL diye okunuyordu; düzeldi.

## Uyarının önemi sonuca etkisine göre (0.16.0, 1 Ocak 2027)

Önceki sürümlerde yavaşlık uyarısı ile yanlış sonuç uyarısı aynı önemdeydi. Yeni ilke: yüksek, sonuç yanlış ya da sorgu hata verir; orta, sonuç büyük olasılıkla istenen değil; bilgi, sonuç değişmez. Azalmanın bir bölümü uyarının kalkması değil, bilgi notuna inmesidir.

| Yüksek + orta | 0.15.0 | 0.16.0, ilk koşu | 0.16.0, okunanlar düzeltildikten sonra |
|---|---:|---:|---:|
| Daha önce hiç bakılmamış 54 depo, 1.122 dosya | 279 | 215 | 110 |
| Geliştirirken okunan 153 depo, 2.909 dosya | 593 | – | 282 |

Dürüst sayı ilk koşudur: kurallar o depolara göre ayarlanmadan alındı. İlk koşuda "bilinmeyen sütun" uyarısı 22'den 35'e çıkmıştı (`l_comment` ile `comment` yazım hatası sanılıyordu); düzeltildi. Düzeltmeden sonra kalanlardan 40 uyarı okundu: yaklaşık 25'i gerçekten bakmaya değerdi. Okuyan kuralları yazan tarafla aynıdır; bağımsız bir okuma değildir.

## İş hatası sınavı ve rakipler (0.16.0, 1 Ocak 2027)

İş hayatında yapılan hatalar gerçek ve karmaşık sorgulara bilerek yerleştirildi: kopyalanıp değiştirilmeyen koşul, WHERE'e kaçan LEFT JOIN süzgeci, parantezsiz OR, UNION kolunda karışan sütun sırası, silinen `rn = 1`, başka takma adla kurulan bağ gibi 30 kalıp. Her sorgu en az 150 satır, 12 join ve 8 iç blok. Bir kalıptan en çok 25 yerleştirme yapıldı; sayfadaki sayılar yerleştirme sayısıdır.

| Sınav | Sorgu | Ortanca | 0.15.0 | 0.16.0 |
|---|---|---|---:|---:|
| 1. küme | 37 depodan 110 | 297 satır, 27 join, 21 blok | 236 / 572 | 395 / 572 |
| 2. küme | 18 depodan 48 | 327 satır, 23 join, 23 blok | 191 / 454 | 314 / 454 |

Sayım: hatayı anlatan kural, yüksek ya da orta düzeyde söylerse bulundu. Bilgi notu sayılmadı (1. kümede 43, 2. kümede 36).

**İlk koşu:** kurallar başka bir kümede (26 depodan 77 sorgu) geliştirildi. Birinci küme ilk açıldığında sonuç 391 / 572 idi; kaçanları sonra okunup bir bölümü düzeltildi. İkinci küme bundan sonra kuruldu, ilk koşusu 317 / 454 idi. Ardından boşuna uyaran üç kalıp kaldırılınca 314'e indi; kaçanları okunmadı.

**Aynı 572 yerleştirmede öteki araçlar.** Sayım onlardan yana: hatayı adıyla söylemesi aranmadı, biçim dışı herhangi bir yeni uyarı yeterli sayıldı.

| Araç | Yeni uyarı veren |
|---|---:|
| Sorgu Haritası 0.16.0 (hatayı adıyla söyleyen) | 395 |
| SQLFluff 4.6.1 | 81 |
| FlowScope 0.10.3 | 76 |
| sqruff 0.44.0 | 53 |
| TSQLLint 1.15.3 (yalnız SQL Server, 191 yerleştirme) | 2 |

- Bu araçların çoğu yazım ve biçim denetler; anlam hatası ana işleri değildir. Kalıpları biz seçtik.
- Akademik bir sınıflayıcı (sql-error-categorizer 0.3.1) da denendi ama şema kataloğu olmadan 110 sorgunun 106'sında hata verdi; karşılaştırmaya alınmadı.
- Ücretli araçlar ve şemayla derlenen SQL Server kural paketi bu sınavda koşmadı.

**Bizim seçmediğimiz liste:** Goldberg ve Brass'ın "Semantic Errors in SQL Queries" makalesindeki 31 sınıftan SQL metninde görülebilen 30'u, her biri bir örnekle (örnekler bizim, şema verildi). Sorgu Haritası 12'sini, sql-error-categorizer 9'unu, SQLFluff 5'ini, FlowScope 5'ini, sqruff 4'ünü söylüyor. Söylemediklerimizin çoğu sonucu değiştirmeyen fazlalıktır (gereksiz DISTINCT, tek satırlık grup, EXISTS içindeki sütun listesi); gereksiz uyarı olmasın diye bilerek söylenmez.

**Yersiz uyarı:** sınav depolarından 6.532 dosyada yeni ve genişleyen kurallar 30 depoda 84 orta ve yüksek uyarı verdi. Dağılımı okunarak:

- 13 parantezsiz OR: hepsinde OR'un öteki yanı süzgeci atlıyor. Bir bordro programında `sirket = X AND … OR …` yüzünden başka şirketin kaydı da geliyor; bir sağlık aktarımında silinmiş kayıtlar geri geliyor.
- 5 karışan sütun sırası ve 7 sıra gelmeyen CASE dalı: INSERT'te ad ile soyad, UNION'da tür ile taksit yer değiştirmiş.
- 29 aynı hesap: 27'si tek bir depoda, iki ölçünün paydası bilerek aynı. Burada uyarı yersiz.
- 19 tek değer beklenen alt sorgu: çoğu `= (SELECT DISTINCT …)`; bugün çalışıyor, ikinci değer gelince durur.

**Hâlâ kaçanlar:** birleşik anahtarın bir sütununun unutulması (0 / 25), `COUNT(DISTINCT …)` içinden DISTINCT'in silinmesi (1 / 20), silinen `PARTITION BY` (4 / 25), IN yerine `=` (0 / 25, 10'u bilgi notu). Bunlar şema bilinmeden sorgudan anlaşılmaz. Eksik anahtar sütununu aynı dosyadaki öteki join'lerden tahmin eden kural denendi; 50 yerleştirmede hiçbirini bulamayıp yersiz uyardığı için kaldırıldı.

Kendi klasörünüzde: `node tools/hata-kaliplari.mjs <klasör>`. `--yaz <klasör>` hatalı sorguları dosya olarak bırakır, başka araca da verilebilir. Kalıcı test: `tests/is-hatasi.test.mjs` (120+ satırlık sorgu, sekiz lehçe).

## Zor sorgu sınavı (0.16.0, 1 Ocak 2027)

Gerçek depolarda sorguların çoğu kısadır; yukarıdaki ortalama zor sorgudaki başarıyı göstermez. Bu yüzden 72.948 gerçek dosyadan yalnız en karmaşık ifadeler seçildi: en az 100 satır, 8 join ve 4 iç blok; bir depodan en çok 8. Sonuç 51 depodan 140 ifade, 53.007 satır; ortanca 208 satır, 16 join, 18 blok; en büyüğü 3.238 satır.

| | 0.15.0 | 0.16.0 |
|---|---:|---:|
| Yüksek + orta uyarı | 217 | 146 |
| Okunamayan parçası olan ifade | 18 | 15 |
| Yerleştirilen hata: join'in iki yanı aynı tablo (195) | 129 | 193 |
| Yerleştirilen hata: `IS NULL` yerine `= NULL` (156) | 151 | 154 |
| Yerleştirilen hata: `GROUP BY`'dan silinen sütun (97) | 88 | 91 |

- Tablolar: sqlglot'un okuyabildiği 86 ifadenin 71'inde liste birebir aynı; kalan 15'i geçici tablo ve `@şema.tablo` yazımının iki araçta farklı adlandırılması.
- Sütun kökeni: sqlglot'un kaynak çıkarabildiği 275 sütunun 206'sı birebir aynı. 57'sinde biz daha çok kaynak buluyoruz. Kalan 12 farkın hepsi açılıp okundu; yanlış kaynak bulunmadı. İkisinde eksik kaynak var: tablo döndüren işlevden (`sys.fn_builtin_permissions`) gelen sütunu kaynak olarak göstermiyoruz.
- Süre: ortanca yaklaşık 20 ms, en uzun yaklaşık 250 ms (Linux, tek çekirdek).
- Sınırlar: dbt makrosunun ürettiği ad, yordamından ayrılmış parametre ve paket işlevi okunamayan parça olarak bildirilir. Yerleştirilen hatalar üç türdür; öteki kuralların zor sorgudaki yakalama oranı ölçülmedi. Kaçanlar okunup düzeltildi ve aynı sorgularla yeniden ölçüldü; 0.16.0 sütunu bu yüzden ilk kez görülen sorgudaki oran değildir. Düzeltmeden önceki değer 0.15.0 sütunudur.

Kendi klasörünüzde tekrarlamak için: `node tools/zor-sinav.mjs <klasör>`. Sentetik eşi (300+ satır, sekiz lehçe) her PR'da koşar: `tests/zor-sorgu.test.mjs`.

## Klasör taramasında gereksiz uyarı (0.15.0, 1 Ocak 2027)

Daha önce bakılmamış 96 depodan 1.918 dosya (depo başına en çok 60), her depo bir klasör olarak tarandı.

| Yüksek + orta | 0.14.0 | 0.15.0, ilk koşu | 0.15.0, düzeltmeden sonra |
|---|---|---|---|
| Bir veritabanı eklentisinin kendi sınav dosyaları çıkarılınca (95 depo) | 743 | 469 | 339 |
| 96 deponun tamamı | 1.588 | 915 | 785 |

- **Okuma:** düzeltmelerin çoğundan sonra kalan uyarılardan 45'i kaynak kodda okundu; yaklaşık yarısı işe yarardı. Bu dosyalar daha önce görüldüğü için bağımsız bir oran değildir.
- **Çıkarılan depo** PostgreSQL'in regresyon sorgularını içerir: bağsız birleşim ve WHERE'siz silme orada bilerek yazılmıştır.
- **Büyük klasör:** 522 dosya, 22.525 ifade. Orta uyarı 3.932'den 291'e indi; çoğu aynı sütundaki tekrar ve geçiş dosyalarıydı.
- **Squawk'ın dosyaları:** hatalı örnekte 70 / 91, temiz örnekte 4 / 101. Kalanların çoğu aynı dosyada kurulup işlemi kapanmış boş tablodur; kilit kimseyi bekletmediği için söylenmez.
