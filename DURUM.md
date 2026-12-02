# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.3.1 |
| **Son doğrulama** | 2026-12-02 · 395 gerçek iş SQL dosyası (WideWorldImporters, AdventureWorks, pagila, sakila, Oracle örnekleri, bigquery-utils; 7.336 ifade): çökme 0, bildirim ~925 → 63 (kalanlar gerçek dinamik SQL/şablon/kaynak hatası); 65 yapılık kullanım taraması, 103 TPC-DS sorgusu ve depo rapor yordamıyla uçtan uca deneme sorunsuz; 27 test, CI yeşil |
| **Test** | `node --test tests/*.test.mjs` (27 test: derlem, kapsam, kullanım taraması, gerçek dosya kalıpları) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz; gerçek BigQuery sunucusunda doğrulanmadı; destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | SSMS’ten gerçek bir sorguyu Windows’ta yapıştırıp dene (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
