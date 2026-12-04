# Sorgu Haritası · VS Code eklentisi

SQL yazarken anlam hatalarını yerinde gösterir: satır kaybettiren LEFT JOIN, NULL dönen `NOT IN`, `= NULL`, toplamı katlayan bire-çok join (çift sayım), sıfıra bölme, eksik GROUP BY ve 30'dan fazla kural daha. Web sürümü ve MCP sunucusuyla aynı çekirdek; sorgu çalıştırılmaz, veritabanına bağlanılmaz, ağa çıkılmaz.

- **Yazarken bulgu:** kırmızı (yüksek), sarı (orta), mavi (bilgi) altı çizili satırlar; üzerine gelince neden ve öneri.
- **Hızlı düzeltme (Ctrl+.):** güvenli durumlarda önerilen SQL'i uygula; bilerek kabul edilen bulgu için "bu satırda yoksay" (`-- sorgu-haritasi: yoksay kural`); kontrol sorgusunu panoya kopyala.
- **Komutlar (Ctrl+Shift+P):** "Sorgu belgesi oluştur", "Sütun kökeni", "Çalışma alanını tara (SQL, dbt, Power BI)".
- **Ekip ayarı:** çalışma alanı kökündeki `.sorgu-haritasi.json` (kural kapatma, önem değiştirme) web, CI ve MCP ile ortak.
- **Şema:** `sorguHaritasi.semaDosyasi` ayarına CREATE TABLE betikleri ya da sitedeki "Şema sorgusunu kopyala" sorgusunun çıktısı verilirse türe ve anahtara dayanan kurallar kesinleşir.
- Durum çubuğunda dosyanın kalite puanı (0–100).

Diyalektler: SQL Server, PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Databricks/Spark, SQLite (kendiliğinden tahmin).

## Kurulum (pazar yerinden önce)

```bash
git clone https://github.com/ysfdurak/sorgu-haritasi
cd sorgu-haritasi/vscode
npm install
npx @vscode/vsce package --no-dependencies
code --install-extension sorgu-haritasi-0.6.0.vsix
```

## English

Shows semantic SQL problems while you type (rows lost by a LEFT JOIN, `NOT IN` with NULLs, `= NULL`, one-to-many joins that double-count totals, division by zero, missing GROUP BY and 30+ more rules), with quick fixes, an ignore comment, lineage and document commands and a workspace scan for SQL, dbt and Power BI. Same core as the web app and the MCP server; nothing is executed and nothing leaves your computer.

Licence: PolyForm Shield 1.0.0 (see LICENSE.md). Free for personal, school and in-company use.

## Dil / Language

Bulgular ve raporlar varsayılan olarak VS Code arayüz diliyle gelir. Arayüz İngilizce olsa bile Türkçe istersen: **Ayarlar (Ctrl+,) → "Sorgu Haritası: Dil" → tr**. Ayar değişince açık dosyalar hemen yeniden denetlenir.

Findings follow the VS Code display language by default. Set **Settings → "Sorgu Haritası: Dil"** to `en` or `tr` to override it.
