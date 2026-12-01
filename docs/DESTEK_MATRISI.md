# Destek matrisi: ne okunur, ne okunmaz

Sorgu Haritası bir derleyici değil, haritalayıcıdır: tanımadığı parçayı atlar, kalanı gösterir. Atladığı her parça ekranda **"Okunamayan parçalar"** kutusunda satır numarasıyla listelenir; harita "eksiksiz" gibi görünmez. Bu tablo `tests/corpus.mjs` (43 sorgu) ve `tests/kapsam.test.mjs` ile aynı tutulur (denetim GH-020).

| Diyalekt | Okunur (köken dahil) | Okunur, köken sınırlı | Okunmaz, bildirilir |
| --- | --- | --- | --- |
| T-SQL (15 sorgu) | SELECT, JOIN, CTE (özyinelemeli dahil), alt sorgu, CROSS APPLY, `SELECT INTO #geçici`, CREATE VIEW, INSERT…SELECT, köşeli parantezli adlar | UPDATE/DELETE: hedef ve kaynaklar haritada, sütun kökeni yok (V2) · PIVOT: çıktı sütunları bilinmez | Dinamik SQL (`EXEC(@s)`) · IF/WHILE akışı (içindeki sorgular ayrı okunur) |
| PostgreSQL (8) | DISTINCT ON, LATERAL, `WITH RECURSIVE`, `->>`/`?` işleçleri, USING | Bileşik tür alanı | `$$` fonksiyon gövdesi |
| MySQL (5) | Ters tırnaklı adlar, LIMIT | | |
| Oracle (6) | CONNECT BY, `(+)` dış birleşim | `LEVEL`, `ROWNUM` gibi sözde sütunlar tablo sütunu sanılabilir | |
| BigQuery (5) | Ters tırnaklı proje.veri kümesi.tablo, UNNEST, yapı alanı (`kolon.alan`), QUALIFY | | |
| SQLite (4) | Temel SELECT ailesi | | |

Parantez içindeki sayı derlemdeki gerçekçi sorgu sayısıdır. Tabloda yalnız derlemde ya da `kapsam.test.mjs`'te sınanan yapılar yazılıdır; MERGE, UNPIVOT, OUTER APPLY, `sp_executesql`, MySQL `WITH ROLLUP`, saklı yordam ve PL/SQL blokları henüz sınanmadı (**[test eklenecek]**).

Ortak:
- **Tanımsız takma ad** (`SELECT x.a FROM t`): "Hangi tabloya ait olduğu bulunamayan ad" olarak bildirilir. 1 Aralık 2026'ya kadar BigQuery dışındaki diyalektlerde yapı alanı sanılıp sessiz kalıyordu; düzeltildi.
- **Belirsiz sütun** (tablo adı yazılmamış, iki tabloda da olabilir): tahmin edilmez, iki aday birden gösterilir.
- **Şema verilmezse** `SELECT *` sütunları bilinmez; şema yapıştırılınca çözülür.

> 🧪 **Bir test daha:** Kendi işindeki en uzun 5 gerçek rapor sorgusunu (kişisel veri çıkarılmış) yapıştırıp "Okunamayan parçalar" kutusunu say. Yeni bir yapı çıkarsa önce `tests/kapsam.test.mjs`'e satır ekle.
