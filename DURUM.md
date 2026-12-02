# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.5.0 |
| **Son doğrulama** | 2026-12-02 · 38 kural; 7 diyalekt (Snowflake eklendi: 194 quickstart dosyasında bildirim 496 → 68, kalanlar şablon yer tutucusu); 395 gerçek iş SQL dosyası ve 103 TPC-DS sorgusunda çökme 0, bildirim değişmedi; 122 kontrol sorgusunun hepsi okunur; dbt jaffle-shop 13 model, okunamayan 0; WideWorldImporters SSIS paketinde gerçek adım adı hatası bulundu; başsız Chrome 390/1280 px ve CSP temiz; 55 test, CI yeşil |
| **Test** | `node --test tests/*.test.mjs` (55 test: derlem, kurallar, şema türleri, düzeltme ve yoksay, çift sayım ve metrik tutarlılığı, sürüm farkı, Excel, CI komutu, rapor katmanı, dbt/Snowflake/sözlük, MCP 8 araç) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Değişkenle kurulan dinamik SQL ve yordamın (`INSERT … EXEC`) içi okunmaz; `.pbix` ikili dosyası okunmaz (PBIP/TMDL gerekir); dbt `schema.yml` ve paket makrolarının SQL'i okunmaz; gerçek BigQuery/Snowflake sunucusunda doğrulanmadı; destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | Gerçek bir şirket klasöründe (yordamlar + PBIP + SSIS) proje taraması ve CI kapısını `--temel` ile bir depoda denemek; dbt `schema.yml` açıklamalarını sözlüğe almak. |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
