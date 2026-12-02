# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.4.0 |
| **Son doğrulama** | 2026-12-02 · 36 kural; 395 gerçek iş SQL dosyası ve 103 TPC-DS sorgusunda yeni kuralların yanlış alarm incelemesi; WideWorldImporters (336 dosya) proje taraması ~2 sn; başsız Chrome 1280/390 px'de öneri uygula/geri al ve proje görünümü; 33 test, CI yeşil |
| **Test** | `node --test tests/*.test.mjs` (33 test: derlem, kurallar, şema türleri, düzeltme önerileri, kullanım taraması, gerçek dosya kalıpları, MCP) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz; gerçek BigQuery sunucusunda doğrulanmadı; destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | Proje taramasını gerçek bir şirket SQL klasöründe (yordamlar + görünümler) denemek; WideWorldImporters dışında bir SSDT/dbt projesiyle zorlamak. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
