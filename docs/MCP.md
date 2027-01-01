# Sorgu Haritası MCP sunucusu

Claude Desktop'a (ya da MCP destekleyen başka bir istemciye) eklendiğinde Claude, bilgisayarındaki `.sql` dosyalarını ya da sohbete yapıştırılan sorguyu okuyup haritasını, sütun kökenini ve risklerini **hesaplayarak** söyler. "Bu sütun nereden geliyor?" sorusuna tahmin yerine adım adım zincir döner.

- **Yerel.** stdio ile çalışır, ağ portu açmaz, internete çıkmaz. VPS gerekmez.
- **Veritabanına dokunmaz.** Sorgu çalıştırılmaz; yalnız metin okunur.
- **Sınırlı erişim.** Yalnızca başlatırken verdiğin klasörlerin altındaki `.sql`, `.txt` ve rapor katmanı dosyalarını (Power BI `.tmdl`/`model.bim`/`.pbit`/`.pbix`, SSIS `.dtsx`, SSRS `.rdl`) ve dbt `schema.yml`/docs `.md` dosyalarını okur.
- **Aslına dokunmaz.** Tek yazan araç `belge_kaydet`'tir; yeni bir `.md` yazar, var olan dosyanın üzerine yazmaz.
- **Web ile aynı sonuç.** `web/js/` altındaki çekirdeği doğrudan kullanır.

## Kurulum

Gerekenler: [Node.js](https://nodejs.org) 20 veya üstü.

```bash
git clone https://github.com/ysfdurak/sorgu-haritasi
cd sorgu-haritasi/mcp
npm install
npm test        # isteğe bağlı
```

`claude_desktop_config.json` dosyasına ekle (yolları kendine göre değiştir):

```json
{
  "mcpServers": {
    "sorgu-haritasi": {
      "command": "node",
      "args": ["C:\\Kullanicilar\\yusuf\\sorgu-haritasi\\mcp\\server.mjs", "C:\\Kullanicilar\\yusuf\\Belgeler\\Sorgular"]
    }
  }
}
```

İlk argümandan sonrakiler **izinli klasörlerdir**. Hiç vermezsen dosya erişimi kapalıdır: dosya okuyan ve yazan araçlar "Dosya erişimi kapalı" hatası verir (19 Aralık 2026; önceden ev klasörünün tamamı izinliydi).

## Araçlar

| Araç | Ne yapar | Yazar mı? |
|---|---|---|
| `sorgu_haritasi` | Özet cümlesi, betikteki ifadeler, harita (kaynaklar, join türü ve koşulu), çıktı sütunları ve kaynakları, okunamayan parçalar | Hayır |
| `sutun_kokeni` | `yon: yukari`: çıktı sütununun kaynağa kadar adım adım zinciri. `yon: asagi`: kaynak sütunun (`tablo.sütun`) etkilediği çıktılar ve kullanıldığı koşullar | Hayır |
| `riskleri_listele` | Kural tabanlı bulgular: önem, satır, neden, öneri. `en_az: high` ile yalnız yüksekler | Hayır |
| `belge_kaydet` | Markdown sorgu belgesi | Yalnızca yeni `.md` |
| `duzeltilmis_sql` | Yalnız sonucu değiştirmeyen önerileri uygular; yeni SQL, önce/sonra bulgu sayısı ve kalite puanı. Sonucu değiştirebilen öneriler altta listelenir (0.8.0) | Hayır (metin döner) |
| `proje_tara` | `klasor` içindeki bütün `.sql` dosyaları ve rapor katmanı: riskli dosya sayıları, dosya puanları, en çok kullanılan tablolar, farklı formüllü metrikler, dbt modelleri, iş sözlüğü, dosyalar arası besleme, yordam değişkeni mi sütun mu kesin olmayan adlar; `rapor` verilirse Markdown rapor (0.4.0, 0.5.0) | Yalnızca yeni `.md` |
| `tablo_etkisi` | `klasor` + `tablo`: yazan dosyalar, doğrudan okuyanlar ve halka halka dolaylı etki, satır numaralarıyla. `şema.tablo.sütun` verilirse sütun düzeyinde: o sütundan türeyen sütunlar ve veritabanındaki açıklaması (0.4.0, 0.5.0) | Hayır |
| `powerbi_etkisi` | `klasor` (+ `oge`: `Tablo[Ölçü]` ya da `Tablo[Sütun]`): DAX ifadesi, kullandığı alanlar, veritabanındaki SQL kaynağı, onu kullanan ölçüler, sayfalar ve görseller. `oge` boşsa model özeti, kullanılmayan ölçüler ve model bulguları (0.6.0) | Hayır |
| `zinciri_izle` | `klasor` (+ `gorsel`, `oge` ya da `sutun`): rapordaki sayıyı ölçü, Power Query, görünüm, yordam ve SSIS adımlarından geçerek kaynak tabloya kadar izler; her adımın bulgusunu yazar. Üçü de boşsa görselleri ve yollarındaki uyarı sayısını listeler (0.13.0) | Hayır |
| `sema_sorgusu` | `diyalekt`: kullanıcının kendi veritabanında çalıştıracağı hazır şema sorgusu (tür, boş olabilirlik, birincil anahtar, açıklama). Sonucu `sema` olarak verilir (0.6.0) | Hayır |
| `surum_karsilastir` | `eski_sql`/`eski_dosya` ile `sql`/`dosya`: okunan tablo, join, filtre, gruplama, TOP/LIMIT, sıralama, küme işlemi ve her adımdaki formül farkı; sınıflanamayan fark da yazılır; satır sayısını ya da değeri etkileyen değişiklikler ayrı; yeni ve giderilen bulgular (0.5.0) | Hayır |

Ortak seçenekler: `sql` (metin) ya da `dosya` (yol), `diyalekt` (`tsql`, `postgres`, `mysql`, `oracle`, `bigquery`, `snowflake`, `sqlite`; boşsa tahmin), `sema` ya da `sema_dosyasi` (CREATE TABLE betikleri ya da `TABLE_NAME,COLUMN_NAME` satırları), `ifade` (betikte kaçıncı ifade), `dil` (`tr`/`en`).

## Örnek sorular

- "Sorgular klasöründeki depo_performans.sql'in haritasını çıkar."
- "saatlik_verim sütunu nereden geliyor?"
- "toplama_gorevi.bitis_zamani sütununun türünü değiştirirsem hangi çıktılar etkilenir?"
- "Bu sorguda yüksek riskli bir şey var mı?"
- "Belgesini Sorgular\\depo_performans.md olarak kaydet."
- "Bu sorgudaki düzeltme önerilerini uygulayıp yeni hâlini ver."
- "Raporlar klasöründeki SQL projesini tara; en riskli 5 dosya hangisi?"
- "satis.Siparis tablosuna bir sütun ekleyeceğim; hangi yordamlar ve raporlar etkilenir?"
- "satis.Siparis.Tutar sütununun anlamını değiştirirsem hangi sütunlar ondan türüyor, Power BI'da kim kullanıyor?"
- "Satis[Ciro] ölçüsünü değiştirirsem Power BI'da hangi sayfalar etkilenir?"
- "Raporlar klasöründeki Power BI modelinde kullanılmayan ölçüler hangileri?"
- "Bu PR'da etl/yukle.sql değişti; hangi raporlar etkilenir?" (`proje_tara` + `degisen`)
- "Bu rapor geçen aydan farklı sayı veriyor; eski sorgu eski.sql, yeni sorgu yeni.sql. Ne değişti, satır sayısını etkiler mi?"

## CI kalite kapısı

Aynı çekirdek bir komut satırı aracı olarak da çalışır (`mcp/cli.mjs`). Sunucu ya da veritabanı gerekmez; SQL dosyaları okunur, sorgu çalıştırılmaz.

```bash
cd mcp && npm install
node cli.mjs ../sql --esik yuksek --json sonuc.json --md rapor.md --xlsx rapor.xlsx
```

- `--esik yuksek|orta|bilgi|yok`: bu önemde ya da üstünde bulgu varsa çıkış kodu 1 olur. Varsayılan `yuksek`. Çıkış kodları: 0 geçti, 1 kapıya takıldı, 2 kullanım hatası.
- `--temel onceki.json`: eski bulgular kapıyı düşürmez, yalnız **yeni** bulgular düşürür. Eski projeye kapıyı bugün koyup borcu zamanla eritmek için kullanılır. Eğilim ("yüksek 9 → 7") yazdırılır. Bulgu anahtarında satır numarası yoktur, böylece üstüne satır eklemek bulguyu "yeni" yapmaz.
- GitHub Actions'ta yüksek bulgular `::error`, orta bulgular `::warning` satır notu olarak yazılır ve PR'da ilgili satırda görünür.
- `--sarif sonuc.sarif`: GitHub "Code scanning" biçimi.
- `--ek hepsi` ya da `--ek hiz,tasarim,ad,bicim`: ekip kurallarını da yazar (ayar dosyasında `"ek"`). Önemi ayarda yükseltilmedikçe kapıya takılmaz. MCP araçlarında aynı iş `ekip` ile yapılır (`riskleri_listele`, `duzeltilmis_sql`).
- `--ayar dosya.json` (yoksa klasör kökündeki `.sorgu-haritasi.json`): ekip kural ayarı. Örnek: `{"kurallar": {"selectStar": "kapali", "nolock": "yuksek"}, "yoksay": ["eski/**"], "esik": "orta"}`. Web'deki "Kural ayarları" kutusundan indirilebilir.
- `--degisen a.sql,b.sql` (ya da `@liste.txt`): değişen dosyaların yazdığı tablolar, onları okuyan dosyalar (halka halka) ve etkilenen Power BI sayfaları. `--pr-yorum etki.md` yalnız bu bölümü yazar.
- Kasıtlı bir istisna için satıra `-- sorgu-haritasi: yoksay kural_adi` yazılır (SQLFluff'ın `-- noqa` ve `-- noqa: kural` yorumları da geçerlidir). Aynı satırda ya da bir alt satırda geçerlidir. Dosyanın tamamı için `-- sorgu-haritasi: dosyada yoksay kural_adi` yazılır.

GitHub Actions örneği (`.github/workflows/sql-kalite.yml`):

```yaml
name: SQL kalite
on: [pull_request]
permissions:
  contents: read
jobs:
  tara:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: ysfdurak/sorgu-haritasi@v0.15.0
        with: { path: sql, fail-on: high, lang: tr }
```

Öteki girdiler: `dialect`, `schema`, `baseline`, `json`, `sarif`. Daha çok seçenek gerekiyorsa depoyu `.sorgu-haritasi` klasörüne alıp `node .sorgu-haritasi/mcp/cli.mjs` çalıştırın.

PR'a etki yorumu eklemek için (izin: `pull-requests: write`):

```yaml
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - run: git diff --name-only origin/${{ github.base_ref }}... > degisen.txt
      - run: node .sorgu-haritasi/mcp/cli.mjs . --esik yok --degisen @degisen.txt --pr-yorum etki.md
      - run: gh pr comment ${{ github.event.pull_request.number }} --body-file etki.md
        env: { GH_TOKEN: ${{ github.token }} }
```

## English (short)

A local stdio MCP server on the same core as the web app; it never runs the query or touches a database. Install with `cd mcp && npm install`, then add `node <repo>/mcp/server.mjs <allowed folder> [...]` to `claude_desktop_config.json`. Tools: `sorgu_haritasi` (summary, map, outputs and their sources), `sutun_kokeni` (lineage up from an output column or down from a `table.column`), `riskleri_listele` (rule-based findings with line, reason and suggestion) and `belge_kaydet` (writes a new Markdown document; never overwrites). Since 0.4.0: `duzeltilmis_sql` (applies safe rewrites and returns the new SQL), `proje_tara` (scan a folder of `.sql` files) and `tablo_etkisi` (who writes/reads a table and what is indirectly affected). Since 0.6.0: `powerbi_etkisi` (Power BI measure/column → pages and visuals, unused measures, model findings), `sema_sorgusu` (ready schema query), `degisen` in `proje_tara` (PR impact), `.sorgu-haritasi.json` team settings. Since 0.5.0: `surum_karsilastir` (semantic diff of two versions), column-level `tablo_etkisi`, Power BI / SSIS / SSRS / dbt files in `proje_tara`, and a CI quality gate: `node mcp/cli.mjs <folder> --esik yuksek [--temel previous.json]` (exit code 1 when new findings at or above the threshold). Pass `dil: "en"` for English output.
