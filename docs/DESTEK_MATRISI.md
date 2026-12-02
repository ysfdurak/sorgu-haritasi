# Destek matrisi: ne okunur, ne okunmaz

Sorgu Haritası bir derleyici değil, haritalayıcıdır: tanımadığı parçayı atlar, kalanı gösterir. Atladığı her parça ekranda **"Okunamayan parçalar"** kutusunda satır numarasıyla listelenir; harita "eksiksiz" gibi görünmez. Bu tablo `tests/corpus.mjs` (43 sorgu) ve `tests/kapsam.test.mjs` ile aynı tutulur (denetim GH-020).

| Diyalekt | Okunur (köken dahil) | Okunur, köken sınırlı | Okunmaz, bildirilir |
| --- | --- | --- | --- |
| T-SQL (15 sorgu) | SELECT, JOIN, CTE (özyinelemeli dahil), alt sorgu, CROSS/OUTER APPLY, OPENJSON … WITH, GROUPING SETS, STRING_AGG … WITHIN GROUP, OFFSET/FETCH, `SELECT INTO #geçici`, CREATE VIEW, INSERT…SELECT, köşeli parantezli adlar | UPDATE/DELETE/**MERGE**: hedef ve kaynaklar haritada, SET/INSERT sütunları listelenir (MERGE 0.2.0) · PIVOT: çıktı sütunları bilinmez | Dinamik SQL (`EXEC(@s)`) · IF/WHILE akışı (içindeki sorgular ayrı okunur) |
| PostgreSQL (8) | DISTINCT ON, LATERAL, `WITH RECURSIVE`, `->>`/`?` işleçleri, USING | Bileşik tür alanı | `$$` fonksiyon gövdesi |
| MySQL (5) | Ters tırnaklı adlar, LIMIT | | |
| Oracle (6) | CONNECT BY, `(+)` dış birleşim | `LEVEL`, `ROWNUM` gibi sözde sütunlar tablo sütunu sanılabilir | |
| BigQuery (5) | Ters tırnaklı proje.veri kümesi.tablo, UNNEST, yapı alanı (`kolon.alan`), QUALIFY | | |
| SQLite (4) | Temel SELECT ailesi | | |

Parantez içindeki sayı derlemdeki gerçekçi sorgu sayısıdır. Tabloda yalnız derlemde ya da `kapsam.test.mjs`'te sınanan yapılar yazılıdır; UNPIVOT (PIVOT gibi bildirilir), `sp_executesql` (dinamik SQL olarak bildirilir), MySQL `WITH ROLLUP`, saklı yordam ve PL/SQL blokları henüz sınanmadı (**[test eklenecek]**).

**Zorlama testi (2 Aralık 2026):** Apache Spark deposundaki 103 TPC-DS sorgusu (q14a: INTERSECT + ROLLUP, q64: 13 tablo ve virgüllü eski tip join, q23a, q72…) PostgreSQL ve BigQuery diyalektiyle okundu: çökme 0, ayrıştırma uyarısı 0, her biri < 50 ms. Sorgular lisans nedeniyle depoya konmadı; aynı denemeyi `git clone --depth 1 --filter=blob:none --sparse https://github.com/apache/spark` ile alıp tekrarlayabilirsin.

Ortak:
- **Ad öneki tahmini (0.2.0):** Şema yokken tablo adı yazılmamış sütun, adı bir tablonun baş harfleriyle başlıyorsa (`ss_item_sk` → `store_sales`, `d_year` → `date_dim`) yalnız o tabloya *tahmini* bağlanır. Önek birden çok tabloya uyuyor ya da hiçbirine uymuyorsa eski davranış: tüm adaylar. Yanlış tahmin riski için risk notu ve Sütun kökeni "tahmini" der; kesin sonuç için şemayı yapıştır.
- **Tanımsız takma ad** (`SELECT x.a FROM t`): "Hangi tabloya ait olduğu bulunamayan ad" olarak bildirilir. 1 Aralık 2026'ya kadar BigQuery dışındaki diyalektlerde yapı alanı sanılıp sessiz kalıyordu; düzeltildi.
- **Belirsiz sütun** (tablo adı yazılmamış, iki tabloda da olabilir): tahmin edilmez, iki aday birden gösterilir.
- **Şema verilmezse** `SELECT *` sütunları bilinmez; şema yapıştırılınca çözülür.

> 🧪 **Bir test daha:** Kendi işindeki en uzun 5 gerçek rapor sorgusunu (kişisel veri çıkarılmış) yapıştırıp "Okunamayan parçalar" kutusunu say. Yeni bir yapı çıkarsa önce `tests/kapsam.test.mjs`'e satır ekle.
