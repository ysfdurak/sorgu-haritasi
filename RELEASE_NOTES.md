# Sürüm notları

## 0.2.0 · 2 Aralık 2026

Gerçek ve karmaşık sorgularla zorlama testi: Apache Spark deposundaki 103 TPC-DS kıyaslama sorgusunun hepsi (en uzunu 120 satır, 13 tablo, 2 CTE) çökme ve ayrıştırma uyarısı olmadan okundu. İki eksik bulundu ve düzeltildi:

- **MERGE okunuyor.** Önceden "okunmadı" diye atlanıyordu; ETL betiklerinde en sık görülen T-SQL yapılarından biri. Artık hedef, `USING` kaynağı, `ON` koşulu, `WHEN … AND` koşulları ve `UPDATE SET` / `INSERT (…) VALUES (…)` sütunları haritada; özet hangi işlemlerin yapıldığını yazar (UPDATE / INSERT / DELETE). T-SQL, Oracle (`UPDATE … DELETE WHERE`), PostgreSQL ve BigQuery biçimleri sınandı.
- **Şemasız çok tablolu sorguda harita şişmiyor.** Tablo adı yazılmamış bir sütun önceden her aday tabloya ekleniyordu (q64'te 13 tablonun her biri ~29 sütun görünüyordu). Sütun adı tablonun baş harfleriyle başlıyorsa (`ss_` → `store_sales`, `d_` → `date_dim`) yalnız o tabloya **tahmini** bağlanır; uymayan sütun eskisi gibi tüm adaylarda kalır. Risk notu kaç sütunun tahmin edildiğini söyler; Sütun kökeni sekmesi "tahmini" yazar.

## 0.1.0 · Kasım 2026 (ilk sürüm)

- Hataya dayanıklı SQL okuyucu: SELECT, WITH (özyinelemeli dahil), alt sorgular, tüm JOIN türleri, APPLY/LATERAL, UNION/INTERSECT/EXCEPT, pencere fonksiyonları; INSERT … SELECT, CREATE VIEW, CREATE TABLE AS, SELECT INTO, UPDATE ve DELETE hedefleri. Altı diyalekt ve diyalekt tahmini.
- Harita (katmanlı SVG ve liste görünümü), ayrıntı paneli, SQL'de satır vurgusu.
- İki yönlü sütun kökeni; geçici tablolar ifadeler arasında bağlanır; isteğe bağlı şema.
- 23 risk kuralı, her biri bulmalı/bulmamalı örnekleriyle test edildi.
- Markdown belge ve SVG harita indirme, TR/EN arayüz, koyu tema, Web Worker.
- MCP: `sorgu_haritasi`, `sutun_kokeni`, `riskleri_listele`, `belge_kaydet`.
- Testler: 43 sorguluk diyalekt seti (tablo, sütun ve 30 köken beklentisi), 1000 bozuk sorguda çökme yok, 2.000 satırlık betik ~120 ms, HTML/betik kaçışlama.
