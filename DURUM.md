# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.2.0 |
| **Son doğrulama** | 2026-12-02 · 103 TPC-DS sorgusuyla zorlama testi; GitHub proje denetim kaydı (GH-001…038) gözden geçirmesi, CI yeşil |
| **Test** | `npm test` (kapsam testleri) |
| **Demo** | https://sorgu-haritasi.ysfdurak.com/ |
| **Yayın** | Cloudflare Workers (statik varlık, `cf-derleme.yml`) |
| **Bilinen sınır** | Gerçek BigQuery sunucusunda doğrulanmadı; destek matrisi `docs/DESTEK_MATRISI.md`. |
| **Sonraki adım** | SSMS’ten gerçek bir sorguyu Windows’ta yapıştırıp dene (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
