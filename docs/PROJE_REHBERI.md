# Sorgu Haritası · Proje rehberi

Bu belge, projeyi anlatabilmen ve sorulara cevap verebilmen için yazıldı. Kod okumadan da takip edilebilir; kod parçaları "nerede ve neden böyle" sorusunu yanıtlamak için var. Ortak altyapı (GitHub, Cloudflare, lisans, güvenlik temeli) için ysfdurak.com deposundaki belgelere bak.

## 1. Bir bakışta

| | |
|---|---|
| Ne | SQL sorgusunu çalıştırmadan okuyup harita, sütun kökeni ve risk listesi çıkaran tarayıcı aracı + yerel MCP sunucusu |
| Kimin için | Devraldığı raporun SQL'ini anlamaya çalışan analist ve BI geliştiricisi, sorgu inceleyen ekip lideri, Kesit SQL'de öğrenen kişi |
| Canlı | sorgu-haritasi.ysfdurak.com **[depo ve alan adı açılınca]** |
| Depo | ysfdurak/sorgu-haritasi **[açılacak]** |
| Durum | 0.1.0, yayından önce; 1. aşama projesi (sunucu, API, hesap yok) |

## 2. Sorun ve kararlar

Sorun: Devralınan 200-400 satırlık, iç içe CTE'li bir sorguda "Net Tutar nereden geliyor?", "bu sütunu değiştirirsem ne bozulur?", "bu LEFT JOIN gerçekten LEFT mi?" soruları elle, satır satır okunarak cevaplanıyor. Yürütme planı veritabanı erişimi ister ve sütun kökenini göstermez; dbt lineage bir dbt projesi ister; çevrim içi görselleştiriciler sorguyu kendi sunucularına gönderir (şirket sorgusu tablo adları, iş kuralları, bazen müşteri kodları taşır).

| Karar | Neden | Elenen |
|---|---|---|
| Kendi ayrıştırıcımız, hataya dayanıklı | Hazır ayrıştırıcılar tanımadığı tek bir parçada tüm sorgu için hata verir; devralınmış sorguların çoğunda böyle bir parça (PIVOT, prosedür kodu, ipucu) vardır. Bizimki o parçayı atlar, "okunamayan parçalar"a yazar, kalanı gösterir | node-sql-parser (katı, diyalekt başına büyük paket), sqlglot (Python; tarayıcıda Pyodide onlarca MB) |
| İfadenin tamamı değil, haritalamaya yetecek kısmı | Amaç derlemek değil; kaynaklar, join'ler, seçilen sütunlar ve ifadedeki sütun başvuruları yeterli. Kod küçük kalır, her kural anlatılabilir | Tam SQL dil bilgisi |
| Köken "deps" zinciri, her adımda | Yalnız yaprakları (kaynak sütunları) tutsaydık "hangi ara adımda, hangi hesapla" sorusu cevapsız kalırdı | Yalnız kaynak listesi |
| Şema yoksa tahmin etme, "belirsiz" de | İki tablolu sorguda tablo adı yazılmamış `x` sütununun hangi tablodan geldiğini sorgudan bilemeyiz. Yanlış köken, köken yokluğundan daha zararlı | Rastgele ilk tabloyu seçmek |
| Kurallar "olabilir" der | Veri görülmüyor: kullanılmayan bir LEFT JOIN eşleşme tekilse zararsız, değilse toplamları şişirir. Kesin konuşmak yanlış alarmda güveni bitirir | Kesin hüküm |
| Yanlış alarm, kaçan bulgu kadar hata | Her kuralın "bulmamalı" örneği de var; 43 gerçekçi sorguda çıkan her bulgu tek tek gözden geçirildi (LATERAL ON true, BigQuery UNNEST, DISTINCT ON, _PARTITIONDATE yanlış alarmları bu sayede bulundu) | Yalnız pozitif test |
| Ölçüm yok, paylaşılabilir bağlantı yok | "Sorgu cihazdan çıkmaz" sözü; sorgu adres çubuğuna konursa yanlışlıkla paylaşılabilir | Bağlantıyla paylaşım |
| Çözümleme Web Worker'da | 2.000 satırlık betik bile ~120 ms ama daha büyük betikte sayfa donmasın | Ana iş parçacığı |

## 3. Mimari ve veri akışı

```
SQL metni ──► lexer.js ──► belirteçler (tür, değer, satır)
                  │
                  ▼
             parser.js ──► küçük ağaç: ifade → sorgu → SELECT bloğu
                  │          (kaynaklar, join'ler, sütunlar, ifadelerdeki sütun başvuruları)
                  ▼
             analyze.js ──► düğümler (tablo, CTE, alt sorgu, sonuç) + kenarlar (FROM, LEFT JOIN, WHERE · NOT IN …)
                  │          + sütunlar ve "deps" zinciri (köken)
                  ▼
              rules.js ──► bulgular (önem, satır, düğüm, parametreler)
                  │
      core.js: run() ─┬─► worker.js → app.js (harita SVG, köken, riskler, SQL, belge)
                      └─► mcp/server.mjs (7 araç)

0.4.0 — proje taraması (project.js) ve puan (score.js):

 klasör / çok dosya ──► 1) her dosyadan CREATE TABLE'lar ──► ortak şema (tür, NOT NULL, anahtar)
                        2) her dosya: run(dosya, ortak şema) ──► okunan / yazılan kalıcı tablolar,
                                                                   tanımlanan nesneler, EXEC çağrıları
                        3) tablo dizini: tablo → [yazan dosyalar] [okuyan dosyalar]
                        4) besleme: A yazar, B okur ⇒ A → B ; B, A'daki yordamı çağırır ⇒ B → A
                        5) impactOf(tablo): okuyanlar (1. halka) → onların yazdıkları → okuyanları (2. halka) …
```

> 💡 **Neden şema önce toplanıyor?** WideWorldImporters'ta tablo tanımları `Tables/` klasöründe, yordamlar `Stored Procedures/` klasöründe. Dosyalar tek tek okunduğunda bir yordam `DeliveryAddressLine2`'nin boş olabileceğini bilemez; bu yüzden "NULL birleştirme" bulgusu yalnız bilgi düzeyinde kalır. Proje taramasında önce bütün tanımlar toplanır, sonra her dosya bu şemayla okunur: aynı bulgu orta riske çıkar, NOT NULL olan sütunlardaki yanlış notlar kendiliğinden kalkar (AdventureWorks'te 6 not).

Bir örnek üzerinden: `LEFT JOIN hedefler hd ON hd.depo_kodu = tp.depo_kodu … WHERE hd.saatlik_hedef > 0`

1. **parser** bir `join` düğümü üretir: `{kind: 'LEFT', left: [...], right: hedefler, on: <ifade>}`.
2. **analyze** `hd`'yi `hedefler` CTE'sine bağlar, Sonuç düğümüne "LEFT JOIN" etiketli bir kenar çizer; WHERE'deki `hd.saatlik_hedef` başvurusuna `ref = {src: hd, keys: [...]}` yazar.
3. **rules** LEFT JOIN'in sağ tarafını "NULL gelebilecek kaynaklar" kümesine koyar; WHERE'nin AND parçalarından biri bu kaynağa dokunuyor ve NULL'u eliyorsa (IS NULL, COALESCE, OR … IS NULL değilse) "fiilen INNER JOIN" bulgusu üretir ve bulguyu `hedefler` düğümüne bağlar (haritada kırmızı rozet).

## 4. Kod turu

- **`lexer.js`:** Diyalekt farkları burada: `"..."` MySQL ve BigQuery'de metin, diğerlerinde ad; `[ad]` yalnız T-SQL ve SQLite'ta ad; `$$...$$` PostgreSQL'de metin; `#gecici` ve `@degisken` T-SQL'de; `GO` satırda tek başınaysa ifade ayırıcı. `detectDialect` ayırt edici izleri (TOP, NOLOCK, `::`, ILIKE, NVL, SAFE_CAST, strftime…) puanlar.
- **`parser.js`:** Özyinelemeli iniş. İfadeler öncelik tablosuyla okunur (OR < AND < NOT < karşılaştırma < `||` < `+ -` < `* /`). Dayanıklılığın üç parçası: (1) tanınmayan belirteç `other` düğümü olur ve bir adım atlanır, (2) `skipStatement` bilinmeyen bir ifadeyi `;`, `GO` ya da satır başındaki yeni ifade sözcüğüne kadar atlar, (3) iç içe geçme 400'ü geçerse ifade atlanır (kötü niyetli ya da bozuk metin yığını taşırmasın). `DATEADD(day, …)` gibi fonksiyonlardaki `day` bir sütun değil, birimdir; bu dönüşüm `call()` sonunda yapılır, yoksa kökende sahte `day` sütunları çıkardı.
- **`analyze.js`:** Her SELECT bloğu bir "kapsam" (scope) açar: kaynaklar, üst kapsam (korelasyonlu alt sorgu için) ve çıktı takma adları. `resolve()` sırası: önce nitelikli ad (`hd.x` → takma ad `hd`), sonra şemada bu sütunu tutan tek kaynak, sonra sütunları bilinmeyen tek kaynak; birden fazla aday varsa "belirsiz". `UNION`'da sağ dalın sütunları sola konumla eklenir; özyinelemeli CTE'de sol dal önce yazıldığı için sağ dal CTE'nin kendi sütunlarını görebilir. `SELECT INTO #t` ve `INSERT INTO t` hedefleri "üretilenler" listesine girer; sonraki ifade `#t`'yi okursa kökeni önceki ifadeye bağlanır. `COUNT(*)` bir sütundan değil satırlardan gelir; kökende "satır sayımı" olarak görünür.
- **`rules.js`:** Her kural tek bir blok üzerinde çalışır. Kartezyen kontrolü virgüllü FROM'da bir birleşim-bul (union-find) yapısıyla grupları WHERE eşitlikleriyle birleştirir; sonunda birden çok grup kaldıysa bulgu. Tek satırlık kaynaklar (GROUP BY'sız toplama alt sorgusu, DUAL) ve UNNEST/LATERAL bilerek çarpılır, sayılmaz.
- **`map.js`:** Katman = kaynaklardan en uzun yol; sonuç hep son katmanda. Katman içindeki sıra komşuların ortalama konumuna göre 4 tur düzenlenir (barycenter), böylece çizgi kesişmeleri azalır. Bir kutuya giren kenarlar kutunun yüksekliğine yayılır; etiketler çakışırsa aşağı kaydırılır.
- **`app.js`:** Tüm ekran metinleri `esc()` ile kaçışlanır; tablo ve sütun adları kullanıcıdan gelir. CSP satır içi `style` yasakladığı için köken zincirindeki girinti `d0…d8` sınıflarıyla verilir (bunu CSP'li yerel sunucuda yapılan test yakaladı).

## 5. Testler (örneklem)

| Adım | Beklenen | Gözlenen | Durum |
|---|---|---|---|
| `npm test` | Hepsi geçer | 11/11 | ✓ |
| 43 sorgu, 6 diyalekt: kaynak tablolar ve çıktı sütunları | Elle yazılmış beklentiyle birebir | İlk turda 41/43; `GROUP_CONCAT … ORDER BY` ve `o.*` düzeltildi, 43/43 | ✓ |
| 30 sütun için köken | Beklenen kaynak listesi | Tutuyor | ✓ |
| 23 kural, bulmalı/bulmamalı (44 örnek) | Her biri doğru | Doğru | ✓ |
| 0.4.0: 12 yeni kural, 395 gerçek dosya + 103 TPC-DS'te bulgu örnekleri tek tek | Yanlış alarm düşük | İlk turda 3 sorun: sabite bölme (`/365`), gruplu `COUNT(*)` paydası, `COUNT(x)/COUNT(*)` oranı; ayarlandı | ✓ |
| 0.4.0: 18 düzeltme önerisi uygulanıp yeniden okundu | Sorgu bozulmaz, bulgu kalkar | 18/18 | ✓ |
| 0.4.0: WideWorldImporters proje taraması (336 dosya) | < 5 sn, gerçekçi bulgular | 2,2 sn; ilk turda 22 kartezyen + 15 WHERE'siz DML yanlış alarmı → düzeltildi, yüksek bulgu 40 → 9 | ✓ |
| 43 gerçekçi sorguda yanlış alarm | Yok | İlk turda 4 (LATERAL, UNNEST, DISTINCT ON, gün sütununda BETWEEN); düzeltildi | ✓ |
| 1000 bozulmuş sorgu (kesik, silinmiş, araya parantez/tırnak) | Çökme yok | Yok | ✓ |
| 2.000 satırlık betik | < 1 sn | ~120 ms | ✓ |
| Adlara yerleştirilmiş `<img onerror>`, `<script>` | Sayfada, SVG'de, Markdown'da çalışmaz | Çalışmıyor | ✓ |
| CSP'li yerel sunucuda tüm sekmeler | Konsol hatası yok | İlk turda satır içi stil ihlali; düzeltildi | ✓ |
| Telefon 390 px, İngilizce, koyu tema, klavye (Tab + Enter, Esc, ok tuşları) | Taşma yok, çalışır | İlk turda sekme çubuğu 17 px taşıyordu; düzeltildi | ✓ |
| 0.3.0 kullanım taraması: 65 yaygın yapı (6 diyalekt) | Ayrıştırma hatası ve çözülemeyen sütun yok | İlk turda 11 yapı sorunlu (JSONB `?`, `WITH ORDINALITY`, `@rn :=`, `seq.NEXTVAL`, `ORDER SIBLINGS`, `BULK COLLECT`…); düzeltildi, `tests/kullanim.test.mjs` | ✓ |
| 0.3.0 gerçek iş SQL'i: 395 dosya, 7.336 ifade (WideWorldImporters, AdventureWorks, pagila, sakila, Oracle, bigquery-utils) | Çökme yok; bildirimler yalnız gerçekten okunamayan yerlerde | Çökme 0; bildirim ~925 → 63, kalanlar gerçek dinamik SQL, şablon ya da kaynakta `FROM FROM` hatası | ✓ |
| Gerçek bir iş sorgusunu (SSMS'ten kopyalanmış) Windows'ta yapıştırma | Okunur, harita mantıklı | **[doğrulanacak]** | — |
| Canlı adres ve güvenlik başlıkları | — | **[yayından sonra]** | — |

## 6. Kullanıcı gözüyle

- **Alan uzmanı (BI geliştiricisi):** Örnek sorguda CTE içinde TOP'suz ORDER BY vardı; SQL Server bunu hata olarak reddeder, yani üretimde çalışan bir raporda bu hâliyle bulunamaz. Örnek, eski raporlarda gerçekten görülen `TOP 100 PERCENT … ORDER BY` kalıbına çevrildi; bulgu metni de buna göre yazıldı.
- **Alan uzmanı:** "toplama" sözcüğü hem örnekteki CTE'nin adı hem de SUM/COUNT türünün etiketiydi ("toplama.calisma_saati (toplama)"). Tür etiketi "toplama fonksiyonu" yapıldı.
- **Ekip lideri:** Risk cümlesi "0 yüksek, 1 orta" diyordu; sıfır olan düzey artık yazılmıyor ("1 orta riskli bulgu var.").
- **Betik getiren kullanıcı:** İfade listesinde `SET NOCOUNT ON` gibi okunmayan satırlar "okunmadı" diye yer kaplıyordu; liste yalnız haritalanan ifadeleri gösteriyor, okunmayanlar "Okunamayan parçalar" bölümünde.
- **Tasarımcı:** Sonuç kutusuna giren beş kenar tek noktada birleşip join etiketleri üst üste biniyordu; kenarlar kutu yüksekliğine yayıldı, katman aralığı genişletildi.
- **İlk gelen:** Sayfa örnek sorguyla dolu açılıyor, "Örnek sorgu" etiketi görünüyor; sorgu değişince etiket kalkıyor.
- **Açık kalan:** Telefonda özet cümlesi SQL kutusunun altında, ilk ekranın biraz aşağısında kalıyor.

## 7. Bilinen sınırlar ve sonraki adımlar

- Prosedürel akış (IF/WHILE dalları) çizilmez; içindeki her sorgu ayrı ifade olarak okunur.
- **Değişkenle kurulan** dinamik SQL (`N'SELECT … FROM ' + @tablo`) okunamaz; bildirilir. Sabit metinli olan 0.3.0'dan beri okunur.
- `INSERT … EXEC yordam`: yordamın içi bilinmez; sütun listesi yazıldıysa hedef sütunları yordama bağlanır.
- Dinamik pivot (`IN (ANY)`, `IN (SELECT …)`) çıktı sütunları bilinmez; bildirilir.
- ~~PIVOT çıktı sütunları, `$$` gövdeleri, Oracle sözde sütunları~~ 0.3.0'da kapatıldı.
- Kalite puanı bilinçli olarak basit: bir "yüksek" bulgu 20 puan götürür. Ekipler kendi ağırlıklarını isteyebilir **[ayar eklenebilir]**.
- Proje taramasında tablo adları adla eşlenir; iki farklı veritabanında aynı adlı tablo (`dbo.Siparis`) tek tablo sayılır. Çapraz veritabanı adları (`Db.dbo.T`) ayrı tutulur.
- Düzeltme önerisi yalnız anlamı koruyan mekanik yazımlarda verilir; `NOT IN` → `NOT EXISTS`, LEFT→INNER gibi niyet gerektirenlerde verilmez (yalnız açıklama).
- Kesit SQL'deki çözümlere "Haritada aç" düğmesi **[sonra]**.
- Depo, Cloudflare bağlantısı, site proje sayfası, Rota kaydı, haftalık güvenlik taramasına ekleme **[depo açılınca]**.

## 8. Mülakat soruları

**"Neden hazır bir SQL ayrıştırıcısı kullanmadın?"** Hazır ayrıştırıcılar dil bilgisine kesin uyar; tanımadıkları tek bir parçada bütün sorgu için hata verirler. Devralınan rapor sorgularında neredeyse her zaman böyle bir parça olur. Benim amacım derlemek değil haritalamaktı; tanınmayan parçayı atlayıp kalanını gösteren bir okuyucu yazdım ve 1000 bozuk sorguyla çökmediğini doğruladım.

**"Sütun kökenini nasıl çıkarıyorsun?"** Her SELECT bloğu bir kapsam açıyor. Bir sütun başvurusunu önce takma adla, sonra şemayla, sonra tek aday kaynakla çözüyorum. Her çıktı sütunu, bir önceki adımdaki sütunlara bağlanıyor; zinciri kaynak tablo sütunlarına kadar yürüyünce kök çıkıyor. Ters yöndeki etki analizi aynı bağların tersinden yürüyor.

**"Tablo adı yazılmamış bir sütun iki tabloda da olabilirse ne yapıyorsun?"** Tahmin etmiyorum; "belirsiz" diye iki adayı da gösteriyorum ve bir bilgi notu veriyorum. Kullanıcı şema yapıştırırsa hangi tablonun o sütunu tuttuğu bilindiği için kesin çözülüyor.

**"LEFT JOIN'in INNER'a döndüğünü nasıl anlıyorsun?"** LEFT JOIN'in sağ tarafındaki kaynaklar NULL gelebilir. WHERE'nin AND ile ayrılmış parçalarından biri bu kaynağa dokunup NULL satırı eliyorsa (örneğin `hd.hedef > 0`) sonuç INNER JOIN ile aynı olur. `IS NULL`, `COALESCE` ya da `OR … IS NULL` içeren koşulları istisna tutuyorum, çünkü onlar NULL'u koruyor.

**"Yanlış alarmı nasıl ölçtün?"** Her kural için "bulmamalı" örnekleri yazdım ve altı diyalektteki 43 gerçekçi sorguda çıkan her bulguya tek tek baktım. Dört yanlış alarm buldum (LATERAL … ON true, BigQuery'de virgülle UNNEST, DISTINCT ON, yalnız gün tutan sütunda BETWEEN) ve kuralları daralttım.

**"Okuyucunun gerçek dünyada çalıştığını nasıl gösterdin?"** Üç katmanda: önce elle yazılmış 43 sorgu, sonra 103 TPC-DS kıyaslama sorgusu, en son Microsoft'un WideWorldImporters SSDT projesi dahil 395 açık kaynak iş SQL dosyası. Gerçek dosyalarda ~925 "okunamadı" bildirimi çıktı; her birini kök nedenine göre grupladım. En büyük grup bir yanlış varsayımdı: bir UPDATE'in değiştirdiği iki sütunu tablonun tüm sütunları saymışım, bir sonraki ifadenin WHERE'i "çözülemedi" çıkıyordu (120+ bildirim). Bir başkası SSDT dosyalarının başındaki görünmez BOM karakteriydi. Kalan 63 bildirimin hepsi gerçekten okunamayan yerler; biri kaynaktaki gerçek bir yazım hatası (`FROM FROM`).

**"Dinamik SQL'i nasıl okuyorsun, neden hepsini değil?"** Metin sabitse (`EXEC('…')` ya da önce sabitle doldurulan değişken) metni ayrı bir ayrıştırıcıyla okuyup konumları dış metne kaydırıyorum. Metin bir değişkenle birleştiriliyorsa (`' + @tablo`) çalışma anında ne olacağı bilinemez; tahmin etmek yerine "dinamik SQL" bildiriyorum. İç metin hatalı okunursa da yarım sonuç göstermiyorum, bildirime dönüyorum: yanlış harita, eksik haritadan kötüdür.

**"Düzeltme önerisinin sorguyu bozmadığından nasıl eminsin?"** Önerileri yalnız mekanik ve anlamı koruyan yazımlarla sınırladım (paydaya `NULLIF`, `= NULL` → `IS NULL`, `YEAR(x) = 2026` → tarih aralığı). Metni ağaçtan üretmiyorum; kullanıcının kendi yazdığı parçaları konumlarından kesip yeniden diziyorum, yani biçim ve takma adlar korunuyor. Her önerinin testi aynı: öneriyi uygula, sorguyu yeniden oku; okuma hatası olmamalı ve aynı bulgu kalkmalı. 18 önerinin 18'i geçiyor. Niyet tahmini gerektiren durumlarda (LEFT JOIN'i INNER'a çeviren koşul bilinçli mi?) öneri vermiyorum.

**"Proje taramasında 'bu tablo değişirse ne etkilenir' nasıl hesaplanıyor?"** Her dosyanın okuduğu ve yazdığı kalıcı tabloları çıkarıp bir dizin kuruyorum. Etki, tablodan başlayan genişlik öncelikli bir arama: tabloyu okuyan dosyalar birinci halka; o dosyaların yazdığı tabloları okuyanlar ikinci halka… Her tablo ve dosya bir kez ziyaret edildiği için döngüler sorun olmuyor. Geçici tablolar (`#t`) dışarıda tutuluyor, çünkü dosyanın içinde kalıyorlar.

**"Neden sunucu yok?"** Şirket sorgusu tablo adları ve iş kuralları taşır; dışarı çıkmaması gerekir. Okuma tamamen tarayıcıda, Web Worker'da yapılıyor. Aynı çekirdek MCP sunucusu olarak kullanıcının kendi bilgisayarında çalışıyor.

## 9. Kendini test et

<details><summary>1. <code>SELECT a.x FROM a LEFT JOIN b ON b.id = a.id WHERE b.id IS NULL</code> neden bulgu vermez?</summary>Bu bir "eşleşmeyenleri bul" (anti-join) kalıbıdır; WHERE NULL satırları elemez, tersine yalnız onları tutar. Kural <code>IS NULL</code> koşulunu istisna sayar. Ama b'nin hiçbir sütunu seçilmediği hâlde "kullanılmayan join" de demez, çünkü b WHERE'de kullanılıyor.</details>

<details><summary>2. <code>NOT IN (SELECT aid FROM b)</code> neden yüksek risk?</summary>Alt sorgu tek bir NULL döndürürse <code>x NOT IN (…, NULL)</code> hiçbir satır için doğru olmaz; sorgu hata vermeden boş döner. Alt sorguya <code>WHERE aid IS NOT NULL</code> eklenirse kural susar.</details>

<details><summary>3. Bir CTE'nin sütunu <code>SELECT *</code> ile geliyor ve şema yok. Dış sorguda <code>c.tutar</code> nasıl çözülür?</summary>CTE'nin "bilinmeyen yıldız" kaynağı kaydedilir; <code>c.tutar</code> istenince o kaynağın <code>tutar</code> sütunu oluşturulur ve köken "tahmini" diye işaretlenir.</details>

<details><summary>4. Haritada bir kenar neden kesik çizgi?</summary>Kesik çizgi dış join'dir (LEFT/RIGHT/FULL/OUTER APPLY): bu kaynaktan satır gelmeyebilir. Noktalı çizgi WHERE ya da SELECT içindeki alt sorgudur (IN, NOT IN, EXISTS).</details>

## 10. Elle yapılacak alıştırma

1. `web/js/rules.js` içinde `SELECT DISTINCT` bulunan bir blokta `GROUP BY` da varsa "gereksiz DISTINCT" bilgisi veren yeni bir kural yaz (`distinctGroupBy`, önem `info`).
2. `web/js/i18n.js`'e TR ve EN metnini ekle (başlık, neden, öneri).
3. `tests/core.test.mjs`'teki `CASES` listesine bir "bulmalı" ve bir "bulmamalı" örnek ekle; son satırdaki "örneği olmayan kural" listesine de kuralın adını yaz.
4. `cd mcp && npm test`.

**5 dakikalık demo:** Sayfayı aç (örnek yüklü) → özet cümlesini oku → kırmızı rozetli `hedefler`'e dokun, ayrıntıda LEFT JOIN koşulunu göster → Riskler'de ilk bulguyu oku, "satır 48"e tıklayıp SQL'de vurguyu göster → Sütun kökeni'nde `saatlik_verim`'i aç, COUNT(*) ve DATEDIFF zincirini göster → "Neyi etkiliyor?" ile `bitis_zamani`'nın üç çıktıyı ve WHERE'yi etkilediğini göster → Belge'den Markdown indir → "sorgu bu bilgisayardan çıkmadı" de.

## 11. Değişiklik günlüğü

- **2 Aralık 2026 · 0.4.0:** 12 yeni kural (toplam 36), şemadan tür/NOT NULL/anahtar, 18 düzeltme önerisi ve "uygula/geri al", kalite puanı, proje taraması (dosyalar, tablo etkisi, bulgular, rapor), MCP'ye 3 araç. 33 test.

> 💡 **Bu sürümden ders:** Bir kuralı yazmak kolay; asıl iş yanlış alarmı ölçmek. "Sıfıra bölme" ilk hâlinde örnek sorgudaki `hata_sayisi / toplanan_satir`'ı da işaretledi. Oysa `toplanan_satir` bir CTE'de gruplanmış `COUNT(*)`ti ve bir grup en az bir satır içerir, yani sıfır olamaz. Kural artık paydanın kökenini izliyor; köken analizi kuralı da akıllandırdı.
>
> 🧪 **Bir test daha:** Kendi işindeki rapor klasörünü (yalnız `.sql` dosyaları, kişisel veri olmadan) "Klasör tara" ile aç; en çok yazılan 3 tablonun "değişirse" listesini iş bilgine göre kontrol et. Eksik bağ varsa (örneğin SSIS paketindeki SQL), not al.

- **2 Aralık 2026 · 0.3.0:** Sabit dinamik SQL, `$$` gövdesi, imleç/PL döngüleri, PIVOT/UNPIVOT kökeni, INSERT ALL, OUTPUT INTO, INSERT…EXEC, CTE içinde DML, MySQL UPDATE JOIN, BigQuery betik yapıları; MERGE "kaynakta olmayanı sil" risk kuralı. 65 yapılık kullanım taraması ve 395 gerçek dosyayla sınama; kısmi şema varsayımı (art arda UPDATE) ve BOM düzeltildi. 26 test.
- **2 Aralık 2026 · 0.2.0:** MERGE okunuyor; şemasız çok tabloda ad öneki tahmini. 103 TPC-DS sorgusu.

> 💡 **Bu sürümden ders:** "Bir ifadenin dokunduğu sütunlar" ile "tablonun sütunları" aynı şey değildir. UPDATE, DELETE, MERGE ve kalıcı tabloya INSERT yalnız bir kısmını bilir; tam liste yalnız `CREATE TABLE`, `SELECT INTO`, CTAS, VIEW ve geçici tabloya ilk INSERT'ten gelir. Bu ayrım yapılmayınca araç kendi uydurduğu şemaya göre doğru sorguyu "hatalı" gösterdi.
>
> 🧪 **Bir test daha:** Kendi SSMS'inden, `EXEC sp_executesql` kullanan bir rapor yordamını yapıştır; dinamik metin sabitse içteki SELECT listede "dinamik SQL metninden" etiketiyle görünmeli.

- **27 Kasım 2026 · 0.1.0:** Lexer, hataya dayanıklı ayrıştırıcı, ad çözümleme ve köken, 23 kural, harita (SVG + liste), köken (iki yön), riskler, SQL görünümü, belge, TR/EN, Worker, MCP (4 araç), testler; kullanıcı gözüyle ilk düzeltmeler.
