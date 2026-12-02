# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.5.1 |
| **Son doğrulama** | 2026-12-02 · 0.5.1: .pbit tam, .pbix'te Power Query sorguları okunuyor (Microsoft powerbi-desktop-samples'tan 7 gerçek dosya, çökme 0; yeni .pbix'lerde sıkıştırılmış model için açık not); dbt schema.yml açıklamaları ve not_null/unique testleri (jaffle-shop 23 test, 41 açıklama); 395 gerçek dosya ve 103 TPC-DS değişmedi; başsız Chrome 390/1280 px temiz; 60 test |
| **Test** | `node --test tests/*.test.mjs` (60 test: derlem, kurallar, şema türleri, düzeltme ve yoksay, çift sayım ve metrik tutarlılığı, sürüm farkı, Excel, CI komutu, rapor katmanı, .pbit/.pbix, dbt/Snowflake/sözlük, MCP 8 araç) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz (çalışma anında belli olur; tahmin edilmez). Yeni .pbix dosyalarında yalnız XPress9 sıkıştırmalı model varsa okunmaz (.pbit ya da PBIP gerekir). Gerçek BigQuery/Snowflake sunucusunda doğrulanmadı (hesap ve bağlantı gerekir). Destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | Gerçek bir şirket klasöründe (yordamlar + .pbit + SSIS) proje taraması; CI kapısını `--temel` ile bir depoda denemek; BigQuery/Snowflake hesabı olan biriyle gerçek sunucu doğrulaması. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
