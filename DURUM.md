# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.7.2 |
| **Son doğrulama** | 2026-12-07 · 0.7.2: Windows'ta VS Code 0.7.1 denemesi (kısıtlı modda bulgular geliyor, dil ayarı klasör ayarından en/tr iki yönde çalışıyor); Store Sales'te 13 "olmayan alana başvuru" yanlış alarmı bulundu ve düzeltildi (ölçüdeki tablo adsız sütun kendi tablosunda çözülüyor), yerine 8 bilgi önerisi; 91 test · 0.7.1: Windows denemesi (VS Code zip sürümü): .vsix kuruldu, örnek sorguda 4 bulgu doğru satır ve önemle; kısıtlı mod ve dil ayarı düzeltildi; sahte API testinde dil değişimi · 0.7.0: Measure Sieve ile ortak Power BI okuyucu ve karar motoru; 12 gerçek Power BI dosyasında (5 biçim, 7 Microsoft .pbix) kullanılmayan ölçü ve sütun listeleri iki araçta birebir aynı; .pbix modeli okunuyor; başsız Chrome 390/1280 px temiz, axe 0 · 0.6.2: Measure Sieve ile aynı Power BI dosyalarında karşılaştırma (PBIP/PBIR/.pbit'te kullanılmayan ölçü ve sütun listeleri aynı; alt klasördeki PBIR sayfası hatası düzeltildi) · 0.6.1 denetimi (`docs/DENETIM.md`): 16 bakış, 5 gerçek hata düzeltildi (tarayıcıda kural ayarı, Türkçe İ, betik döngüsü, sıkıştırma bombası, axe), sqlglot ile TPC-DS 103/103 aynı, axe 0 ihlal, 85 test · 0.6.0: Power BI anlam katmanı (ölçü, görsel, kullanılmayanlar, 7 model kuralı; 4 biçimde aynı rapor ve Microsoft örnekleri), akış haritası, ekip kural ayarı, hazır şema sorgusu (8 diyalekt, hepsi kendi okuyucumuzla okunur), Databricks (82 defter dosyasında bildirim 156 → 5), PR etkisi, VS Code eklentisi (.vsix 104 KB, sahte API duman testi); 395 gerçek dosya ve 103 TPC-DS değişmedi; başsız Chrome 390/1280 px temiz; 77 test |
| **Test** | `node --test tests/*.test.mjs` (90 test: ortak okuyucu (kopya bütünlüğü, .pbix modeli, Measure Sieve kararı), denetim (Türkçe İ, sıkıştırma bombası, saldırgan adlar, sınır durumlar, iddia = kanıt, performans bütçesi, worker ayarı, betik döngüsü), derlem, kurallar, şema türleri, düzeltme ve yoksay, çift sayım, metrik, sürüm farkı, Excel, CI, rapor katmanı, .pbit/.pbix, dbt/Snowflake/Databricks, Power BI soyu, ayar ve şema sorgusu, VS Code eklentisi, MCP 10 araç) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz. Korumalı (hassasiyet etiketli) ya da bozuk .pbix'in modeli okunmaz (rapor düzeni okunur). Gerçek BigQuery/Snowflake/Databricks sunucusunda ve gerçek VS Code penceresinde doğrulanmadı (eklenti sahte API'yle sınandı). Destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | VS Code eklentisini kendi bilgisayarında .vsix ile kurup denemek ve pazar yerine yayınlamak; gerçek bir şirket klasöründe (yordamlar + PBIP + SSIS) proje taraması; CI'da PR etki yorumunu bir depoda açmak. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
