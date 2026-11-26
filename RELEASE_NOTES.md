# Sürüm notları

## 0.1.0 · Kasım 2026 (ilk sürüm)

- Hataya dayanıklı SQL okuyucu: SELECT, WITH (özyinelemeli dahil), alt sorgular, tüm JOIN türleri, APPLY/LATERAL, UNION/INTERSECT/EXCEPT, pencere fonksiyonları; INSERT … SELECT, CREATE VIEW, CREATE TABLE AS, SELECT INTO, UPDATE ve DELETE hedefleri. Altı diyalekt ve diyalekt tahmini.
- Harita (katmanlı SVG ve liste görünümü), ayrıntı paneli, SQL'de satır vurgusu.
- İki yönlü sütun kökeni; geçici tablolar ifadeler arasında bağlanır; isteğe bağlı şema.
- 23 risk kuralı, her biri bulmalı/bulmamalı örnekleriyle test edildi.
- Markdown belge ve SVG harita indirme, TR/EN arayüz, koyu tema, Web Worker.
- MCP: `sorgu_haritasi`, `sutun_kokeni`, `riskleri_listele`, `belge_kaydet`.
- Testler: 43 sorguluk diyalekt seti (tablo, sütun ve 30 köken beklentisi), 1000 bozuk sorguda çökme yok, 2.000 satırlık betik ~120 ms, HTML/betik kaçışlama.
