# Sorgu Haritası MCP sunucusu

Claude Desktop'a (ya da MCP destekleyen başka bir istemciye) eklendiğinde Claude, bilgisayarındaki `.sql` dosyalarını ya da sohbete yapıştırılan sorguyu okuyup haritasını, sütun kökenini ve risklerini **hesaplayarak** söyler. "Bu sütun nereden geliyor?" sorusuna tahmin yerine adım adım zincir döner.

- **Yerel.** stdio ile çalışır, ağ portu açmaz, internete çıkmaz. VPS gerekmez.
- **Veritabanına dokunmaz.** Sorgu çalıştırılmaz; yalnız metin okunur.
- **Sınırlı erişim.** Yalnızca başlatırken verdiğin klasörlerin altındaki `.sql` ve `.txt` dosyalarını okur.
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

İlk argümandan sonrakiler **izinli klasörlerdir**. Hiç vermezsen ev klasörün kullanılır.

## Araçlar

| Araç | Ne yapar | Yazar mı? |
|---|---|---|
| `sorgu_haritasi` | Özet cümlesi, betikteki ifadeler, harita (kaynaklar, join türü ve koşulu), çıktı sütunları ve kaynakları, okunamayan parçalar | Hayır |
| `sutun_kokeni` | `yon: yukari`: çıktı sütununun kaynağa kadar adım adım zinciri. `yon: asagi`: kaynak sütunun (`tablo.sütun`) etkilediği çıktılar ve kullanıldığı koşullar | Hayır |
| `riskleri_listele` | Kural tabanlı bulgular: önem, satır, neden, öneri. `en_az: high` ile yalnız yüksekler | Hayır |
| `belge_kaydet` | Markdown sorgu belgesi | Yalnızca yeni `.md` |
| `duzeltilmis_sql` | Mekanik düzeltme önerilerini sorguya uygular; yeni SQL, önce/sonra bulgu sayısı ve kalite puanı (0.4.0) | Hayır (metin döner) |
| `proje_tara` | `klasor` içindeki bütün `.sql` dosyaları: dosya puanları, en çok kullanılan tablolar, kural sayıları, dosyalar arası besleme; `rapor` verilirse Markdown rapor (0.4.0) | Yalnızca yeni `.md` |
| `tablo_etkisi` | `klasor` + `tablo`: yazan dosyalar, doğrudan okuyanlar ve halka halka dolaylı etki, satır numaralarıyla (0.4.0) | Hayır |

Ortak seçenekler: `sql` (metin) ya da `dosya` (yol), `diyalekt` (`tsql`, `postgres`, `mysql`, `oracle`, `bigquery`, `sqlite`; boşsa tahmin), `sema` ya da `sema_dosyasi` (CREATE TABLE betikleri ya da `TABLE_NAME,COLUMN_NAME` satırları), `ifade` (betikte kaçıncı ifade), `dil` (`tr`/`en`).

## Örnek sorular

- "Sorgular klasöründeki depo_performans.sql'in haritasını çıkar."
- "saatlik_verim sütunu nereden geliyor?"
- "toplama_gorevi.bitis_zamani sütununun türünü değiştirirsem hangi çıktılar etkilenir?"
- "Bu sorguda yüksek riskli bir şey var mı?"
- "Belgesini Sorgular\\depo_performans.md olarak kaydet."
- "Bu sorgudaki düzeltme önerilerini uygulayıp yeni hâlini ver."
- "Raporlar klasöründeki SQL projesini tara; en riskli 5 dosya hangisi?"
- "satis.Siparis tablosuna bir sütun ekleyeceğim; hangi yordamlar ve raporlar etkilenir?"

## English (short)

A local stdio MCP server on the same core as the web app; it never runs the query or touches a database. Install with `cd mcp && npm install`, then add `node <repo>/mcp/server.mjs <allowed folder> [...]` to `claude_desktop_config.json`. Tools: `sorgu_haritasi` (summary, map, outputs and their sources), `sutun_kokeni` (lineage up from an output column or down from a `table.column`), `riskleri_listele` (rule-based findings with line, reason and suggestion) and `belge_kaydet` (writes a new Markdown document; never overwrites). Since 0.4.0: `duzeltilmis_sql` (applies safe rewrites and returns the new SQL), `proje_tara` (scan a folder of `.sql` files) and `tablo_etkisi` (who writes/reads a table and what is indirectly affected). Pass `dil: "en"` for English output.
