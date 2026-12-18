# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.8.0 |
| **Son doğrulama** | 2026-12-18 · Ön test: ortak okuyucu Measure Sieve 1.4.0 + ön test dalından eşitlendi (bütün olarak anılan tablonun sütunu artık "kullanılmıyor" görünmüyor); raporun okunamayan parçası varken liste boş kalıyor ve uyarı dosyayı adıyla söylüyor (ekran, Markdown, MCP); 136 test, ekran testi 24 denetim 0 bulgu, hoyrat dosya ve maymun (tohum 20261218) 0 bulgu · önceki: 2026-12-17 · çok gözlü tarama (30 bulgu, 29 düzeltme); güvenli öneri, sürüm farkı, dış join ve çift sayım kararları SQLite'ta çalıştırılarak sınandı; 533 gerçek dosyada (TPC-DS, WideWorldImporters) eski sürümle karşılaştırıldı; ekran testleri 24 denetim 0 bulgu · önceki: 2026-12-08 · harita düğümlerinin ekran okuyucu adı görünen metinle eşleşti, axe 1280/390 px 0 ihlal; ortak ajan (telefon, erişilebilirlik, dosya) 0 bulgu; 91 test · önceki: 2026-12-07 · 0.7.3: rapor özeti Power BI bulgularını ayrıca söylüyor · 0.7.2: Windows'ta VS Code 0.7.1 denemesi (kısıtlı modda bulgular geliyor, dil ayarı klasör ayarından en/tr iki yönde çalışıyor); Store Sales'te 13 "olmayan alana başvuru" yanlış alarmı bulundu ve düzeltildi (ölçüdeki tablo adsız  |
| **Test** | `node --test tests/*.test.mjs` (136 test: okunamayan rapor parçası, açılış (HTML'deki örnek ve metin kaynakla aynı), yeniden denetim (N1–N11, öneriler geçici PostgreSQL'de çalıştırılır), sonuç (SQLite ile: güvenli öneri, sürüm farkı, dış join, çift sayım), belge metinleri, ortak okuyucu (kopya bütünlüğü, .pbix modeli, Measure Sieve kararı), denetim (Türkçe İ, sıkıştırma bombası, saldırgan adlar, sınır durumlar, iddia = kanıt, performans bütçesi, worker ayarı, betik döngüsü), derlem, kurallar, şema türleri, düzeltme ve yoksay, çift sayım, metrik, sürüm farkı, Excel, CI, rapor katmanı, .pbit/.pbix, dbt/Snowflake/Databricks, Power BI soyu, ayar ve şema sorgusu, VS Code eklentisi, MCP 10 araç) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz. Korumalı (hassasiyet etiketli) ya da bozuk .pbix'in modeli okunmaz (rapor düzeni okunur). Gerçek BigQuery/Snowflake/Databricks sunucusunda ve gerçek VS Code penceresinde doğrulanmadı (eklenti sahte API'yle sınandı). Destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | VS Code eklentisini kendi bilgisayarında .vsix ile kurup denemek ve pazar yerine yayınlamak; gerçek bir şirket klasöründe (yordamlar + PBIP + SSIS) proje taraması; CI'da PR etki yorumunu bir depoda açmak. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
