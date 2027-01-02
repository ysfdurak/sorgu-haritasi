# Sorgu Haritası · Proje dokümanı

Bu belge, projeyi anlatabilmen ve sorulara cevap verebilmen için yazıldı. Kod okumadan da takip edilebilir; kod parçaları "nerede ve neden böyle" sorusunu yanıtlamak için var. Kod değişince belge de aynı değişiklikte güncellenir. Ortak altyapı (GitHub, Cloudflare, lisans, güvenlik temeli) için ysfdurak.com deposundaki belgelere bak.

**Nasıl okunur:** 15 dakikan varsa 1, 2 ve 8'deki üç hikâye. Bir saatin varsa 3, 5 ve 6'yı ekle. Kod turu (4) ve eski sürüm dersleri (11) derin okuma içindir.

## 1. Bir bakışta

| | |
|---|---|
| Ne | SQL sorgusunu çalıştırmadan okuyup harita, sütun kökeni ve risk listesi çıkaran tarayıcı aracı + yerel MCP sunucusu + CI komutu; 0.5.0'dan beri bütün bir BI projesini (SQL, dbt, Power BI, SSIS, SSRS) birlikte okur |
| Kimin için | Devraldığı raporun SQL'ini anlamaya çalışan analist ve BI geliştiricisi, sorgu inceleyen ekip lideri, Kesit SQL'de öğrenen kişi |
| Canlı | https://sorgu-haritasi.ysfdurak.com |
| Depo | https://github.com/ysfdurak/sorgu-haritasi |
| Durum | 0.16.2 (2 Ocak 2027); güncel durum `DURUM.md`'de. Sunucu, API ve hesap yok |
| Kapsam | 116 SQL kuralı, 8 Power BI model kuralı, 8 diyalekt, 11 MCP aracı |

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
| "Yüksek" yalnız hata olduğu sorgudan anlaşılınca (0.11.0) | 0.10.2'nin yüksek uyarılarının %81'i doğru ama zararsızdı (bilerek yazılmış LEFT JOIN + WHERE, NULL'sız sütunda NOT IN). Her şeye kırmızı diyen araca bakılmaz olur. Kanıt sorguda yoksa uyarı "Orta"da kalır, silinmez. WHERE'siz UPDATE/DELETE yüksek kaldı: yanlışsa geri dönüşü yok |
| Tek sorguda puan değil en yüksek risk (0.8.4) | Tabloyu boşaltan DELETE 80/100 alıyordu; puana bakan "iyi" sanırdı. Puan yalnız proje taramasında, hangi dosyaya önce bakılacağını sıralamak için kaldı ve yüksek riskte 50'yi geçmiyor | Ağırlıkları artırmak: yine tek rakam, yine nedeni görünmez |
| "Risk yok" yalnız her şey okunduysa (0.8.4) | Atlanan yerde DROP bile olabilir | Atlananı kapalı kutuda söylemek |
| Ölçüm yok, paylaşılabilir bağlantı yok | "Sorgu cihazdan çıkmaz" sözü; sorgu adres çubuğuna konursa yanlışlıkla paylaşılabilir | Bağlantıyla paylaşım |
| Çözümleme Web Worker'da | 2.000 satırlık betik bile ~120 ms ama daha büyük betikte sayfa donmasın | Ana iş parçacığı |

## 3. Mimari ve veri akışı

```mermaid
flowchart LR
  S[SQL metni] --> L[lexer.js<br/>sözcüklere ayırır]
  L --> P[parser.js<br/>ağaç kurar]
  P --> A[analyze.js<br/>tabloları ve sütunları bağlar]
  A --> R[rules.js<br/>116 kural]
  R --> U[Web: harita, köken, riskler]
  R --> M[MCP, komut satırı, VS Code, SSMS menüsü]
  K[Klasör: SQL, dbt, Power BI, SSIS] --> PR[project.js<br/>dosyalar arası bağ]
  PR --> A
```

Ayrıntılı hâli:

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
                      └─► mcp/server.mjs (11 araç)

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

### Veri modeli

Veritabanı yoktur. Çözümlemenin sonucu bellekte tek bir nesnedir; web, MCP ve VS Code aynı nesneyi okur.

| Parça | İçinde ne var |
|---|---|
| `statements` | Betikteki ifadeler: türü (SELECT, INSERT, DELETE…), satırı, hedef tablosu |
| `nodes` | Haritadaki kutular: tablo, CTE, alt sorgu, sonuç |
| `edges` | Kutular arası bağlar ve türü (LEFT JOIN, WHERE · NOT IN…) |
| `cols` | Her sütun ve `deps`: bir önceki adımda hangi sütunlardan geldiği |
| `findings` | Bulgular: kural adı, önem, satır, öneri, kontrol sorgusu |
| `issues` | Okunamayan ya da atlanan parçalar. Boş değilse "risk yok" denmez |

## 4. Kod turu

### Yeni bir kuralın yolculuğu: LEFT JOIN + COUNT(\*) (0.8.4)

**Neden var:** "Müşteri başına sipariş sayısı" raporunda siparişi olmayan müşteri 0 yerine 1 görünür. Sorgu hata vermez, rakam makul durur, kimse fark etmez. Kaynak: 24 Aralık 2026 denetimi, bu sorgu 100/100 almıştı.

**Kavram:** LEFT JOIN soldaki her satırı korur. Karşılığı yoksa sağ taraf boş gelir ama satır yine vardır. COUNT(\*) satır sayar, COUNT(s.MusteriId) dolu olanı sayar. Depo karşılığı: boş gözü de sayım listesine yazıp "1 palet" demek.

**İçeride ne oluyor** (`rules.js`, kısaltılmış):

```js
if (sel && sel.groupBy.length && !sel.groupByAll) {            // yalnız gruplu sorgu
  …stars: seçim listesindeki COUNT(*) ve COUNT(1)
  const side = j.kind === 'LEFT' ? j.right : j.kind === 'RIGHT' ? j.left : [];   // boş kalabilen taraf
  if (… || !fanOf(res, b, [pair[1]], …).some(m => m.src === R)) continue;        // o taraf satırı çoğaltmıyorsa sus
```

Son satır kuralın asıl zor yeri. `FROM siparis LEFT JOIN musteri` sorgusunda COUNT(\*) siparişi sayar ve doğrudur. Hangi tarafın "çok" olduğunu çift sayım kuralının hesabı (`fanout.js`) söyler: şema varsa anahtardan, yoksa sütun adından (`Siparis.MusteriId`). Bilinmiyorsa kural susar.

**Yanlış / doğru:** Her LEFT JOIN + COUNT(\*) için uyarmak kolaydı ama sözlük join'lerinin hepsinde boşuna öterdi. Portföydeki 101 sorguda ilk deneme 4 uyarı verdi; üçü boşunaydı (biri IS NULL ile zaten ayırmıştı, ikisinde alt sorgu tek satırdı). Kural daraltılınca bir uyarı kaldı; o da Kesit SQL'in bilerek yazdığı yanlış cevap örneğiydi.

**Kendin dene:** Siteye `SELECT m.Id, COUNT(*) FROM Musteri m LEFT JOIN Siparis s ON s.MusteriId = m.Id GROUP BY m.Id` yapıştır, Riskler sekmesinde öneriyi gör.

### Puan (`score.js`)

İfade puanı = 100 − 20 × yüksek − 7 × orta − 2 × bilgi. Dosya puanı ifadelerin ortalaması, okunamayan her parça için 2 eksik. Yüksek risk varken ikisi de 50'yi geçmez; yoksa 20 temiz ifade bir DELETE'i ortalamada eritirdi.

### Dosya dosya

- **Önem ilkesi (0.16.0):** yüksek, sonuç yanlış ya da sorgu hata verir; orta, sonuç büyük olasılıkla istenen değil; bilgi, sonuç değişmez. Yeni kural yazarken ilk soru budur. Yavaşlık kuralları `res.dizinli(sütun)` ile şemada dizin arar: dizin yoksa kaybedilecek bir hız da yoktur.
- **`lexer.js`:** Diyalekt farkları burada: `"..."` MySQL ve BigQuery'de metin, diğerlerinde ad; `[ad]` yalnız T-SQL ve SQLite'ta ad; `$$...$$` PostgreSQL'de metin; `#gecici` ve `@degisken` T-SQL'de; `GO` satırda tek başınaysa ifade ayırıcı. `detectDialect` ayırt edici izleri (TOP, NOLOCK, `::`, ILIKE, NVL, SAFE_CAST, strftime…) puanlar.
- **`parser.js`:** Özyinelemeli iniş. İfadeler öncelik tablosuyla okunur (OR < AND < NOT < karşılaştırma < `||` < `+ -` < `* /`). Dayanıklılığın üç parçası: (1) tanınmayan belirteç `other` düğümü olur ve bir adım atlanır, (2) `skipStatement` bilinmeyen bir ifadeyi `;`, `GO` ya da satır başındaki yeni ifade sözcüğüne kadar atlar, (3) iç içe geçme 400'ü geçerse ifade atlanır (kötü niyetli ya da bozuk metin yığını taşırmasın). `DATEADD(day, …)` gibi fonksiyonlardaki `day` bir sütun değil, birimdir; bu dönüşüm `call()` sonunda yapılır, yoksa kökende sahte `day` sütunları çıkardı.
- **`analyze.js`:** Her SELECT bloğu bir "kapsam" (scope) açar: kaynaklar, üst kapsam (korelasyonlu alt sorgu için) ve çıktı takma adları. `resolve()` sırası: önce nitelikli ad (`hd.x` → takma ad `hd`), sonra şemada bu sütunu tutan tek kaynak, sonra sütunları bilinmeyen tek kaynak; birden fazla aday varsa "belirsiz". `UNION`'da sağ dalın sütunları sola konumla eklenir; özyinelemeli CTE'de sol dal önce yazıldığı için sağ dal CTE'nin kendi sütunlarını görebilir. `SELECT INTO #t` ve `INSERT INTO t` hedefleri "üretilenler" listesine girer; sonraki ifade `#t`'yi okursa kökeni önceki ifadeye bağlanır. Var olan kalıcı tabloya yalnız sabit yazıldıysa (`INSERT … VALUES`, `UPDATE … SET x = NULL`) köken tablonun kendi sütunu kalır, çünkü öteki satırlar durur; tablo bu betikte kurulduysa ya da boşaltıldıysa (`CREATE TABLE`, `TRUNCATE`, WHERE'siz `DELETE`) kalmaz. `COUNT(*)` bir sütundan değil satırlardan gelir; kökende "satır sayımı" olarak görünür.
- **`rules.js`:** Her kural tek bir blok üzerinde çalışır. Kartezyen kontrolü virgüllü FROM'da bir birleşim-bul (union-find) yapısıyla grupları WHERE eşitlikleriyle birleştirir; sonunda birden çok grup kaldıysa bulgu. Tek satırlık kaynaklar (GROUP BY'sız toplama alt sorgusu, DUAL) ve UNNEST/LATERAL bilerek çarpılır, sayılmaz.
- **`map.js`:** Katman = kaynaklardan en uzun yol; sonuç hep son katmanda. Katman içindeki sıra komşuların ortalama konumuna göre 4 tur düzenlenir (barycenter), böylece çizgi kesişmeleri azalır. Bir kutuya giren kenarlar kutunun yüksekliğine yayılır; etiketler çakışırsa aşağı kaydırılır.
- **`project.js` (0.4.0, 0.5.0):** `runProject` önce gömülü dosyaları parçalara açar (`embedded.js`), sonra Jinja'lı dosyaları çözer (`jinja.js`) ve dbt modellerini ref sırasına dizer (derinlik öncelikli arama: bir model, okuduğu modellerden sonra gelir). Bütün `CREATE TABLE`'lar tek şemada toplanır; her dbt modeli okununca çıktı sütunları bu şemaya eklenir, böylece sonraki model `select *` ile okusa bile sütunları bilinir. Dosya başına `columnFacts` üç şey çıkarır: toplama metrikleri (metrik tutarlılığı için), tablo → okunan sütunlar ve yazılan sütun ← kaynak sütunlar (`flows`). `columnImpact` bu `flows` üzerinden halka halka yürür.
- **`embedded.js` (0.5.0):** XML'i tam ayrıştırmaz, aradığı birkaç etiketi düzenli ifadeyle bulur: SSIS'te `SqlStatementSource` ve veri akışı bileşenleri, SSRS'te `CommandText`, Power BI'da Power Query M ifadesindeki `Sql.Database(…, [Query="…"])`. M dilinde metin içindeki `#(lf)` satır sonu ve `""` kaçışı açılır. Her parça "dosya › adım" adlı ayrı bir dosya gibi projeye girer.
- **`jinja.js` (0.5.0):** Ana fikir: **her şablon parçasını aynı uzunlukta metinle değiştirmek.** `{{ ref('stg_orders') }}` 23 karakterdir; yerine `stg_orders` ve 13 boşluk yazılır. Parça birden çok satıra yayılıyorsa satır sonları korunur. Böylece bulgu satırları, vurgular ve "bu satıra git" bağlantıları değişmeden dosyadaki yere düşer. Bu, ayrı bir "konum eşleme tablosu" tutmaktan çok daha basittir.
- **`describe.js` (0.5.0):** Ayrıştırıcıya dokunmadan, metin üzerinde çalışır. `sp_addextendedproperty` hem adlı (`@name = …`) hem sıralı parametreyle yazılabilir; sıralıda 1. parametre ad, 2. değer, 5-6. tablo, 7-8. sütundur. AdventureWorks köşeli parantezli ad kullandığı için (`[Person]`) ilk denemede 0 açıklama okundu; parametre deseni genişletildi, 528 okundu.
- **`diff.js` (0.5.0):** İki sürümü metin olarak değil, okunmuş hâlleriyle karşılaştırır: tablolar, join türü ve koşulu, filtreler, gruplama, çıktı formülleri. Her farka bir etki türü verir (satır sayısı / değer / biçim). Boşluk ve büyük-küçük harf farkı bu yüzden "fark" sayılmaz.
- **`xlsx.js` (0.5.0):** Excel dosyası aslında içinde XML dosyaları olan bir ZIP'tir. Sıkıştırmasız (store) ZIP ve CRC32 elle yazıldı; kütüphane yok, CSP'yi bozacak bir şey yok.
- **`powerbi.js` (0.6.0):** Üç okuyucu ve bir çözümleyici.
  - **TMDL:** Girintiye göre okunur: sekme düzeyi 0 `table`/`relationship`, 1 `measure`/`column`, 2 özellikler. ``` ile çevrili çok satırlı DAX ayrıca toplanır.
  - **Rapor düzeni (eski ve PBIR):** Görsel tanımında bir alan iki biçimde geçebilir: `{Column|Measure: {Expression: {SourceRef: {Entity|Source}}, Property}}` ya da tarih hiyerarşisinde `PropertyVariationSource`. JSON özyinelemeyle gezilir. Önce bütün `From` dizilerinden takma ad → tablo eşlemesi çıkarılır, sonra alanlar bu eşlemeyle çözülür.
  - **`analyzeGroup`:** DAX başvurularını model nesnelerine bağlar.
  - **Kullanım hesabı:** Görsellerdeki ve filtrelerdeki alanlardan başlar, ölçü → ölçü → sütun zincirini yürür; ilişki ve sıralama sütunlarını da kullanılmış sayar.
  - **`powerbiImpact`:** Ters yönde sabit nokta aramasıdır: etkilenen sütunlardan, bunları kullanan ölçülere ve görsellere.

  > 💡 Neden sabit nokta? Ölçü başka ölçüyü kullanabilir (`Ortalama = [Ciro] / …`). Tek geçişte sıra yüzünden bazı ölçüler kaçar; küme büyümeyi bırakana kadar tekrar edilir (en çok 60 tur).
- **`flowmap.js` (0.6.0):** Sabit beş katmanlı, kendi çizdiğimiz SVG (kaynak → yazan → tablo → okuyan → sonraki). Genel bir graf yerleşim kütüphanesi kullanmadık. "Bu tablo nereden gelip nereye gidiyor" sorusunun cevabı zaten katmanlı ve sabit yapı okunması en kolay olanı. Boş katman çizilmez; her katmanda en çok 10 kutu gösterilir, fazlası "+N".
- **`config.js` (0.6.0):** `.sorgu-haritasi.json` okunur. Kural kapatma ve önem değiştirme bulgu üretildikten sonra uygulanır; kurallar ayardan habersizdir. Bu yüzden web, CLI, MCP ve VS Code'da aynı sonuç çıkar. Dosya desenlerindeki `**` ve `*` düzenli ifadeye çevrilir.
- **`schemaquery.js` (0.6.0):** Diyalekt başına hazır şema sorgusu. Testte bu sorguların hepsi kendi okuyucumuzla okunur: aracın kendi önerdiği SQL'i okuyamaması utanç verici olurdu.
- **`ssms/` (0.12.0):** SSMS'in External Tools menüsü bir program ve dosya yolu çalıştırır, çıktısını Output penceresinde gösterir. `ssms.mjs` dosyayı okur, çekirdeği çalıştırır ve bulguları `dosya(satır,sütun): warning kural: metin` biçiminde yazar; Visual Studio bu biçimi tanıdığı için çift tıklama satıra gider. İlk hâli her çalıştırmada haritayı tarayıcıda yeni sekmede açıyordu; denemede işi böldüğü görülünce harita ayrı, isteğe bağlı komut oldu. Harita için `build.mjs` web uygulamasını tek HTML'e toplar (çözümleyici işçi de içinde, çünkü `file://` adresinde ayrı dosya yüklenemez) ve sorgu bu sayfaya gömülür. Neden gerçek eklenti değil? Microsoft SSMS'te üçüncü taraf eklentileri desteklemiyor; menü yolu her sürümde aynı ve kurumda yönetici yetkisi istemiyor. Neden kendi `.exe`'miz değil? İmzasız program Windows uyarısı çıkarır; Node'un imzalı `node.exe`'si çıkarmaz. SSMS 18'de denenince iki şey düzeldi: pencere çıktıyı konsol (857) değil ANSI (1254) kod sayfasıyla okuyor, ve sona kaydığı için özet en sona alındı.
- **`vscode/` (0.6.0):** `adapter.mjs` vscode API'sinden bağımsızdır (bulgu → tanılama, öneri, yoksay), bu yüzden düz Node testinde sınanır. `extension.mjs` yalnız bağlantı kodudur. esbuild çekirdekle birlikte tek CommonJS dosyası üretir; `vscode` modülü dışarıda kalır.
- **`app.js`:** Tüm ekran metinleri `esc()` ile kaçışlanır; tablo ve sütun adları kullanıcıdan gelir. CSP satır içi `style` yasakladığı için köken zincirindeki girinti `d0…d8` sınıflarıyla verilir (bunu CSP'li yerel sunucuda yapılan test yakaladı).

## 5. Testler (örneklem)

| Adım | Beklenen | Gözlenen | Durum |
|---|---|---|---|
| `npm test` (0.1.0) | Hepsi geçer | 11/11 | ✓ |
| `npm test` (0.8.4, 30 dosya) | Hepsi geçer | 181/181, ayrıca ortak motorsuz 2/2 | ✓ |
| 0.8.4: ortak ekran testi, yerelde | 0 bulgu | 26 denetim, 0 bulgu | ✓ |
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
| 0.5.0: telefonda proje sayfası (WideWorldImporters 331 dosya) | Kısa, önce karar | 35.531 px → 3.305 px; giriş alanı proje modunda gizli; sonuca kayar | ✓ |
| 0.5.0: 122 kontrol sorgusu yeniden okundu | Hepsi geçerli SQL | 122/122 | ✓ |
| 0.5.0: çift sayım kuralı, 395 gerçek dosya + 103 TPC-DS | Yanlış alarm yok | 0 | ✓ |
| 0.5.0: metrik tutarlılığı, WideWorldImporters | Gerçek farklar | İlk turda 49 (gürültü: genel adlar, toplama olmayan sütunlar) → 1 | ✓ |
| 0.5.0: SSIS `DailyETLMain.dtsx` (66 adım) | Adım → tablo bağları | Gerçek hata: "Truncate Purchase_Staging" adımı `Order_Staging`'i siliyor | ✓ |
| 0.5.0: Snowflake quickstart, 194 dosya | Bildirim yalnız gerçekten okunamayan yerde | 496 → 68; kalanlar `<your db>` şablonları. Arada bulanık test sonsuz döngü yakaladı | ✓ |
| 0.5.0: dbt jaffle-shop | 13 model, sütun zinciri | Okunamayan 0; `stg_orders.order_total → orders → customers.lifetime_spend` | ✓ |
| 0.5.0: AdventureWorks açıklamaları | Hepsi okunur | İlk turda 0 (köşeli parametre) → 528 | ✓ |
| 0.6.0: aynı Power BI raporu 4 biçimde (.pbit, PBIP-TMSL, PBIP-TMDL, PBIR) | Aynı model | 7 tablo, 1 ölçü, 7 ilişki dördünde de | ✓ |
| 0.6.0: .pbix'ten yalnız Power Query okunduğunda | Yanlış alarm yok | İlk turda her görsel "olmayan alan" (sütunsuz model) → eksik modelde alan denetimi kapatıldı | ✓ |
| 0.6.0: Databricks, 82 defter dosyası | Bildirim yalnız gerçekten okunamayan yerde | 156 → 5; ilk ölçümde `CREATE OR REFRESH` sessizce atlanıyordu (az bildirim = iyi sanılmasın) | ✓ |
| 0.6.0: hazır şema sorguları | Kendi okuyucumuzla hatasız | 8/8 | ✓ |
| 0.12.0: SSMS menü komutu | Bulgular Output'ta, çift tıklama satıra gider, Türkçe harfler doğru | SSMS 18, Windows 11 ✓ (21 ve 22 **[doğrulanacak]**) | ✓ |
| 0.6.0: VS Code eklentisi | Etkinleşir, tanılama ve hızlı düzeltme | Sahte vscode API'siyle ve gerçek VS Code motorunda (code-server, 0.10.1) ✓ | ✓ |
| Gerçek bir iş sorgusunu (SSMS'ten kopyalanmış) Windows'ta yapıştırma | Okunur, harita mantıklı | **[doğrulanacak]** | — |
| Canlı adres ve güvenlik başlıkları | — | **[yayından sonra]** | — |
| 0.13.0: dinamik SQL, 7 açık kaynak depo (First Responder Kit, DarlingData, Ola Hallengren, Microsoft tigertoolbox ve örnekleri …), 146 dosyada metin çalıştıran 2.033 EXEC | Okunamayan söylenir, okunanda tablo adı gerçek | Önce 528'i okunuyordu, 634'ü bildiriliyordu, 871'i (`EXEC sys.sp_executesql …`) hiç söylenmeden atlanıyordu. Şimdi 1.035'i tam, 939'u bilinmeyen yeri işaretlenerek okunuyor, 59'u okunamıyor ve bildiriliyor | ✓ |

## 6. Kullanıcı gözüyle

- **Alan uzmanı (BI geliştiricisi):** Örnek sorguda CTE içinde TOP'suz ORDER BY vardı; SQL Server bunu hata olarak reddeder, yani üretimde çalışan bir raporda bu hâliyle bulunamaz. Örnek, eski raporlarda gerçekten görülen `TOP 100 PERCENT … ORDER BY` kalıbına çevrildi; bulgu metni de buna göre yazıldı.
- **Alan uzmanı:** "toplama" sözcüğü hem örnekteki CTE'nin adı hem de SUM/COUNT türünün etiketiydi ("toplama.calisma_saati (toplama)"). Tür etiketi "toplama fonksiyonu" yapıldı.
- **Ekip lideri:** Risk cümlesi "0 yüksek, 1 orta" diyordu; sıfır olan düzey artık yazılmıyor ("1 orta riskli bulgu var.").
- **Betik getiren kullanıcı:** İfade listesinde `SET NOCOUNT ON` gibi okunmayan satırlar "okunmadı" diye yer kaplıyordu; liste yalnız haritalanan ifadeleri gösteriyor, okunmayanlar "Okunamayan parçalar" bölümünde.
- **Tasarımcı:** Sonuç kutusuna giren beş kenar tek noktada birleşip join etiketleri üst üste biniyordu; kenarlar kutu yüksekliğine yayıldı, katman aralığı genişletildi.
- **İlk gelen:** Sayfa örnek sorguyla dolu açılıyor, "Örnek sorgu" etiketi görünüyor; sorgu değişince etiket kalkıyor.
- ~~**Açık kalan:** Telefonda özet cümlesi SQL kutusunun altında kalıyor.~~ 0.5.0: çalıştırınca özete kayıyor.

**0.6.1 denetimi (denetmen ve kullanıcı gözüyle).** Teşhis: testler çekirdeği sınıyordu, çekirdekle arayüz arasındaki "kablo"yu sınamıyordu.
- **Günlük kullanıcı:** Kural ayarları kutusunda bir kuralı kapattım, bulgu yerinde duruyordu. Neden: arayüz ayarı Web Worker'a gönderiyor, worker ise mesajdan `config`'i hiç okumuyordu. Çekirdek testleri yeşildi, çünkü çekirdek ayarı doğru uyguluyordu; ayar oraya hiç ulaşmıyordu. Ders: bir özellik "uçtan uca" en az bir testle sınanmalı. Worker'ın işi `job.js`'e alındı, test oradan giriyor.
- **Türk kullanıcı:** `Personel.İSİM` sütunu `ISIM` ve `İsim` yazımlarıyla bulunamıyordu. JavaScript'te `'İ'.toLowerCase()` → `'i̇'` (i + birleşik nokta, 2 karakter). `toLocaleLowerCase('tr')` de çözüm değil: o zaman `I` → `ı` olur ve İngilizce `ID` → `ıd` olur. Doğru yol: önce `toLowerCase()`, sonra birleşik noktayı sil ve `ı`'yı `i` yap (`fold.js`). SQL Server da varsayılan harmanlamada böyle eşler.
- **Tasarımcı:** Ekip ayarı önemi değiştirdiğinde bulgu kartı bunu söylemiyordu; artık "(ekip ayarı; kural: Orta)" yazıyor.
- **Karşı görüş:** "Kural ayarında varsayılan önemi göster" önerisi uygulanmadı. Bazı kuralların önemi bağlama göre değişiyor (ör. tarih aralığı kuralı saatli sütunda Orta, tarih sütununda Bilgi), tek bir "varsayılan" yazmak yanıltır.

**0.6.0 incelemesi.**
- **İlk gelen (yalnız Power BI dosyası veren):** Başlık "0 dosya · 0 ifade" ve "0 dosya temiz" diyordu, Power BI sekmesi ise kenarda kalıyordu. Artık başlık model özetini veriyor ve Power BI sekmesi kendiliğinden açılıyor.
- **BI uzmanı:** Başlığı olmayan görseller "donutChart", "map" diye görünüyordu. Artık "halka grafik", "harita" yazıyor.
- **Telefon:** Etki panelindeki uzun dosya yolları ekranı yana taşırıyordu (eski bir sorundu, bu sürümde fark edildi). Yollar artık satır kırıyor; akış haritası kendi kutusunda yatay kayıyor.
- **Tasarımcı:** Akış haritasında adlar baştan kesildiği için ("…isableInMemory.sql") okunmuyordu. Artık sondan kesiliyor; tabloların şema öneki atılıyor, tam ad kutunun ipucunda.

**0.5.0 incelemesi (kullanıcı ve iş zekâsı uzmanı gözüyle).** Teşhis: araç tek bir sorgunun hatasını iyi buluyordu, ama BI ekibinin günlük soruları dosyalar ve katmanlar arasındaydı.
- **Yönetici:** Proje başlığı "ortalama puan 99" diyordu, oysa 7 dosyada yüksek risk vardı. Ortalama kötü haberi saklıyordu. Başlık artık riskli dosya sayısını veriyor.
- **Günlük kullanıcı (telefon):** 331 dosyalık tablo 35 bin piksel uzunluğundaydı. Sayfalama, klasör ve risk süzgeci eklendi; 3.305 px'e indi.
- **BI uzmanı:** "Bu sayı neden iki raporda farklı?" sorusunun en sık cevabı bire-çok join'in toplamı çoğaltmasıdır (fan-out); kural yoktu. Bir de "aynı metrik iki yerde farklı formülle" sorunu vardı. İkisi de eklendi.
- **BI uzmanı:** Bulgu "olabilir" diyor ama kanıt istiyorsun. Dokuz kurala, sorunu veride gösterecek hazır bir **kontrol sorgusu** eklendi.
- **Ekip lideri:** Bilerek kabul edilen bir bulgu her taramada yeniden çıkıyordu. Satıra yazılan yoksay yorumu eklendi; kod incelemesinde görünür kalıyor.
- **Alan gerçeği:** Raporu besleyen SQL'in yarısı `.sql` dosyasında değil, Power BI modelinde, SSIS paketinde ya da dbt'de duruyor. Bu katmanlar okunmadan "değişirse ne etkilenir" cevabı eksik kalıyordu.
- **Ders:** Bu bulguları teknik test değil, işi bilen bakış buldu. Testler "doğru çalışıyor" diyordu; eksik olan, doğru soruya cevap vermekti.

### Ortak yapı: Measure Sieve ile tek kaynak (0.7.0)

İki ürün ayrı kaldı ama Power BI tarafını aynı kod çalıştırıyor:

```
measure-sieve (tek kaynak)                         sorgu-haritasi
web/js/core.js   okuma + analyze() ─┐              web/js/ortak/core.js   ← kopya
web/js/pbix.js   .pbix modeli       ├─ eşitle ──►  web/js/ortak/pbix.js   ← kopya
web/js/xpress9.js sıkıştırma çözücü ┘              web/js/ortak/xpress9.js ← kopya
web/js/redact.js  gizli bilgi kalıbı ┘              web/js/ortak/redact.js ← kopya
                                                   web/js/ortak/KAYNAK.json (commit + SHA-256)
```

- **Neden kopya, paket değil?** İki proje de derleme adımı olmayan statik sitelerdir. npm paketi bir derleyici ve sürüm yayını gerektirirdi. Kopya + parmak izi aynı güvenceyi daha az parçayla veriyor: kopya elle değişirse test (`ORT-01`), Measure Sieve'de değişiklik olursa "Ortak okuyucu" CI işi kırmızı yanar.
- **Değişiklik nerede yapılır?** Her zaman Measure Sieve'de. Sonra burada `node tools/ortak-esitle.mjs ../measure-sieve`.
- **Neden geç yükleme?** Ortak modül ≈390 KB. Yalnız SQL kullanan kişi bunu indirmesin diye `job.js` Power BI dosyası görünce `ortakYukle()` çağırır; Node tarafı (MCP, CLI, testler) baştan yükler.
- **Neden eşzamanlı çekirdek?** `runProject` eşzamanlıdır (worker, MCP, CLI, VS Code aynı işlevi çağırır). Measure Sieve'in PBIR okuyucusu dosya okuduğu için eşzamansızdı; Measure Sieve'e metin alan `readPbirTexts` eklendi.
- **Ders:** Aynı işi yapan iki araç birbirinin bağımsız referansıdır. Karşılaştırma Sorgu Haritası'nda 2, Measure Sieve'de 2 hata buldu. Farkı görünce kimin haklı olduğuna dosyaya bakarak karar verildi, sonra tek kaynağa geçildi.

### Yordam değişkeni mi, sütun mu (28 Aralık 2026 kararı)

Yordamın parametresi ya da değişkeni ile tablonun sütunu aynı adı taşıyabilir: `durum` parametreli yordamda `WHERE durum = 'A'`. Tablo tanımı verildiyse cevap bellidir. Verilmediyse sırayla bakılır:

1. **Betikte sütunun kanıtı:** `s.durum`, `UPDATE … SET durum`, `INSERT … (durum)`. Sütun sayılır, not çıkmaz.
2. **Değişken olsa anlamsız kalan yazım:** `GROUP BY durum`, `SUM(tutar)`, `durum = f.durum`, `SELECT ad INTO ad`, imlecin seçtiği adın aynı ada `FETCH` edilmesi. Sütun sayılır, not çıkar. `p_`, `v_` gibi önekli adda bu adım atlanır: `GROUP BY p_donem` değişkendir.
3. **Veritabanının kuralı** (aşağıda). Sütunun kazandığı yerde ad yalnız önekliyse ya da betikte değer atanıyorsa (`:=`, `INTO`, `DEFAULT`, `SET ad = …`, BigQuery'de `SET (a, b) = …`, BigQuery ve Databricks'te `CALL` çıkış değeri, döngü sayacı, imleç parametresi) değişken sayılır. Not çıkar.
4. **Değer atanan ad da sütun olabilir** (Oracle, Databricks, BigQuery): `VE` ile bağlı koşulda ad yalnız sabitle karşılaştırılıyorsa (`durum := 'B'; … WHERE durum = 'A'`; `IN ('A', 'C')`, `BETWEEN 1 AND 3`, `LIKE 'A%'`, `IS NULL`) sütun sayılır, not çıkar. Değişken olsa koşul bütün satırlarda aynı sonucu verirdi. Şunlar değişken kalır: `VEYA` içi (`durum = 'HEPSI' OR s.durum = durum`), `CASE`, `HAVING`, `IF` ve `WHILE` koşulu, aynı koşulda bir sütunun yanında da geçen ad (`sinir > 0 AND tutar > sinir`), önekli ad, döngü sayacı.
5. **Yalnız başka adlı bir sütunla karşılaştırılan öneksiz parametre değişkendir** (sütunun kazandığı bütün lehçeler): `year = y`, `s.mid = musteri_no`, `tarih BETWEEN baslangic AND bitis`, `ad LIKE '%' || aranan || '%'`. Veritabanının kuralı ancak tabloda o adda sütun gerçekten varsa işler; betikte izi yoktur. Not çıkar. Aynı sorguda sütun kanıtı (1. ve 2. adım) ya da `VE` ile bağlı sabit karşılaştırması varsa sütun kalır. Değer atanmayan yerel değişken bu adıma girmez: boş bir değişkenle süzülmez, sütundur.
   *Ölçü:* diskteki gerçek SQL Server yordamlarında (188 yordam, 437 parametre) `@ad` yazımı hangisinin parametre olduğunu gösterir. 54 parametre yalnız başka adlı sütunla karşılaştırılıyor; parametreyle aynı adlı bir sütunun başka sütunla karşılaştırıldığı yordam yok.

| Lehçe | Aynı adda kazanan | Dayanak |
|---|---|---|
| PostgreSQL, SQL işlevi | sütun | **denendi** (PostgreSQL 16, `BEGIN ATOMIC` dahil; test her PR'da yineler) · [belge](https://www.postgresql.org/docs/current/xfunc-sql.html) |
| PostgreSQL, PL/pgSQL | hiçbiri: sorgu "column reference is ambiguous" hatası verir. Çalışan yordamda çakışma yoktur, ad değişkendir. `#variable_conflict use_column` sütunu, `use_variable` değişkeni seçer | **denendi** · [belge](https://www.postgresql.org/docs/current/plpgsql-implementation.html) |
| MySQL | değişken; şema verilse de, `GROUP BY` ve `SUM` içinde de | belge metni okundu; `DECLARE` ile tanımlanan yerel değişken için yazıyor, parametreye de aynısı uygulanıyor · [Local Variable Scope and Resolution](https://dev.mysql.com/doc/refman/8.4/en/local-variable-scope.html) |
| Oracle | sütun; yerel değişken ile parametre ayrılmaz | belge metni okundu · [Column Name Precedence](https://docs.oracle.com/en/database/oracle/oracle-database/19/lnpls/column-name-precedence.html) |
| Databricks | sütun | belge metni okundu, örnekle gösteriyor · [Name resolution](https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-name-resolution) |
| BigQuery | sütun. Tam sıra: sütun, takma ad, dış sorgunun sütunu, işlev argümanı, betik değişkeni | belge metni okundu · [betik değişkeni](https://docs.cloud.google.com/bigquery/docs/multi-statement-queries) · [tam sıra](https://docs.cloud.google.com/bigquery/docs/column-aliases) |
| Snowflake, SQL işlevi | belgede kural yok: değişken sayılır, not çıkar. Yordamda değişken `:ad` yazılır, çıplak ad sütundur | SQL işlevleri, işlevlerde sorun giderme ve Snowflake Scripting değişkenleri sayfaları okundu: üçünde de aynı adda hangisinin kazandığı yazmıyor |
| SQL Server, SQLite | çakışma olmaz: değişken `@ad`, `:ad` yazılır | söz dizimi |

*denendi:* veritabanında koşuldu. *belge metni okundu:* resmî sayfa 28 Aralık 2026'da okundu, veritabanında çalıştırılmadı. Yalnız PostgreSQL denendi; MySQL, Oracle, Databricks, BigQuery ve Snowflake'te hiçbir sorgu çalıştırılmadı.

**Şemasız bilinemeyen, bilerek bırakılan:**

- İki gerçek sütun karşılaştırılıyor ve yordamın parametresi bunlardan birinin adını taşıyorsa (`sevk_miktar < siparis_miktar`, parametre de `siparis_miktar`) ad değişken sayılır (5. adım); veritabanı sütunu okur. Not çıkar, şema yapıştırılınca düzelir.
- Öneksiz parametre karşılaştırmada değil de hesapta ya da seçim listesinde geçiyorsa (`s.tutar * oran`, `SET ad = yeni_ad`) sütun sayılır. Not çıkar.
- Değer atanan ad sorguyu açıp kapatmak için kullanılıyorsa (`WHERE calistir = 1`, UNION kollarında `kaynak = 'A'` ve `kaynak = 'B'`) o da sütun sayılır. Bu yazım `WHERE durum = 'A'` ile birebir aynıdır; ayıracak iz yoktur. Not çıkar.

Emin olunamayan karar ekranda, belgede, MCP yanıtlarında, proje taramasının özetinde ve raporunda yazılır (TR, EN). Komut satırı ve Excel yazmaz. Kod: `parser.js` → `AYNI_AD`, `ayniAd()`, `atananlar()`; `analyze.js` → `degiskenMi()`, `sutunKaniti()`.

> 💡 Neden "değişken say, geç" demedik? Yanlış tahminden kötüsü söylenmeyen tahmindir: gerçek sütun haritadan düşer, kimse aramaz.

### Şunu değiştirmek istersem

| İstek | Dokunulacak yer (sırayla) |
|---|---|
| Yeni SQL kuralı | `rules.js` → `i18n.js` (metin ve kural adı, iki dilde) → `tests/core.test.mjs` bulmalı/bulmamalı örnek → README'deki kural sayısı (`DEN-05` testi denetler) |
| Bir kuralın önemi | Yalnız sende değişecekse `.sorgu-haritasi.json`; herkeste değişecekse `rules.js` |
| Puan ağırlığı | `score.js` → `SCORE_WEIGHTS` ve `i18n.js` → `score.help` |
| Yeni SQL yazımı okunsun | `lexer.js` ya da `parser.js`; `tests/gercek-soz-dizimi.test.mjs` |
| Power BI okuyucusu | Burada değil, Measure Sieve'de; sonra `node tools/ortak-esitle.mjs ../measure-sieve` |
| Yeni sürüm | `mcp/` ve `vscode/` package dosyaları, `server.mjs`, `DURUM.md`, `RELEASE_NOTES.md` aynı sayı |

### Yayın

`main`'e giren değişikliği Cloudflare statik dosya olarak yayımlar. `DURUM.md` sürümü artınca "Sürüm paketi" iş akışı testleri koşar ve web paketi, VS Code eklentisi (.vsix) ve kaynak paketini GitHub'a koyar.

### Sorun giderme

| Belirti | Olası neden | Ne yap |
|---|---|---|
| "Okunan kısımda risk yok, N parça okunamadı" | Dinamik SQL ya da tanınmayan yazım | Aşağıdaki "Okunamayan parçalar" kutusuna bak; dinamik metni ayrı yapıştır |
| "Parça parça kurulan dinamik SQL: bilinen kısmı haritaya eklendi" | Metnin bir kısmı (tablo adı, koşul) yordam çalışırken belli oluyor | Haritada `{@tablo}` yazan yer o kısımdır. O sorguda risk aranmadı; "risk yok" demek değildir |
| Sütun "belirsiz" | Şema verilmedi | Hazır şema sorgusunu çalıştırıp sonucu "Şema" kutusuna yapıştır |
| Bulgu bizde bilerek var | Ekip alışkanlığı | Satıra `-- sorgu-haritasi: yoksay kural_adi` ya da ekip ayarı |
| Diyalekt yanlış | Kısa sorguda ipucu yok | Listeden elle seç |
| CI eski bulgular yüzünden kırmızı | Temel dosyası yok | `--temel` ile bugünkü durumu kaydet ([MCP.md](MCP.md)) |

## 7. Bilinen sınırlar ve sonraki adımlar

- Prosedürel akış (IF/WHILE dalları) çizilmez; içindeki her sorgu ayrı ifade olarak okunur. IF/WHILE koşulundaki ve `SET`/`DECLARE` atamasındaki alt sorgu da ayrı ifadedir (çıktı sütunu yoktur, yalnız okuduğu tablolar görünür).
- **Parça parça kurulan** dinamik SQL (`SET @sql += N' WHERE …'`) 0.13.0'dan beri çalıştırılmadan yeniden kurulur ve okunur (yalnız SQL Server). Çalışırken belli olan ad `{@tablo}` diye işaretlenir, tahmin edilmez. Metnin tamamı bir parametreden, tablodan ya da imleçten geliyorsa okunamaz; bildirilir.
- Şema yokken yordam değişkeni ile sütun her yazımda ayrılamaz: Oracle, Databricks, BigQuery ve PostgreSQL SQL işlevinde `s.tutar * oran` yazımındaki öneksiz parametre sütun, `sevk_miktar < siparis_miktar` yazımında parametreyle aynı adlı sütun değişken görünür. Notu çıkar, şema verilince düzelir. Ayrıntı: "Yordam değişkeni mi, sütun mu".
- `INSERT … EXEC yordam`: yordamın içi bilinmez; sütun listesi yazıldıysa hedef sütunları yordama bağlanır.
- Dinamik pivot (`IN (ANY)`, `IN (SELECT …)`) çıktı sütunları bilinmez; bildirilir.
- ~~PIVOT çıktı sütunları, `$$` gövdeleri, Oracle sözde sütunları~~ 0.3.0'da kapatıldı.
- LEFT JOIN + COUNT(\*) kuralı, hangi tarafın çoğalttığı şemadan ya da sütun adından anlaşılmıyorsa susar; adları kısaltılmış tablolarda (`t1.k = t2.k`) şema yapıştırmak gerekir.
- Kalite puanı bilinçli olarak basit: bir "yüksek" bulgu 20 puan götürür, puan 50'yi geçmez. Ekipler kendi ağırlıklarını isteyebilir **[ayar eklenebilir]**.
- Proje taramasında tablo adları adla eşlenir; iki farklı veritabanında aynı adlı tablo (`dbo.Siparis`) tek tablo sayılır. Çapraz veritabanı adları (`Db.dbo.T`) ayrı tutulur.
- Düzeltme önerisi iki sınıftır (0.8.0): sonucu değiştirmeyenler uygulanabilir, sonucu değiştirebilenler (`= NULL` → `IS NULL`, `COUNT(x)` → `COUNT(*)`, NULL ile birleştirme, AND/OR parantezi, gün sonu) yalnız gösterilir. `NOT IN` → `NOT EXISTS`, LEFT→INNER gibi niyet gerektirenlerde yazım da verilmez.
- Kesit SQL'deki çözümlere "Haritada aç" düğmesi **[sonra]**.
- ~~`.pbix` okunmaz~~ 0.5.1: `.pbit` tam, `.pbix`'te Power Query sorguları okunur. Yeni `.pbix` dosyalarında model yalnız XPress9 sıkıştırmasıyla saklanıyorsa okunmaz; dosya "model açılamadı" diye listelenir. XPress9'u tarayıcıda açmak için Microsoft'un sıkıştırma algoritmasını yeniden yazmak gerekir. Bu, bir dışa aktarma adımına göre çok pahalı.
- dbt: ~~`schema.yml` okunmaz~~ 0.5.1'de okunuyor. Paket makrolarının (dbt_utils) gerçek SQL'i okunmaz. `{% for %}` döngüsü bir kez açılır.
- Çift sayım kuralı şema anahtarı yoksa ad sezgisine dayanır (`siparis_id` gibi); bu yüzden o durumda orta risk verir.
- Metrik tutarlılığı adla eşler; `ciro` ile `net_satis` aynı şeyi ölçse de bunu bilemez.
- Power BI: hesaplama grupları, alan parametreleri ve RLS okunmaz. Power Query adımında yeniden adlandırılan sütun (`Table.RenameColumns`) SQL sütununa bağlanamaz; bağ `sourceColumn` adıyla kurulur.
- ~~VS Code eklentisi gerçek pencerede denenmedi~~ 4 ve 7 Aralık'ta Windows'ta denendi (0.7.1 ve 0.7.2). Pazar yerine yayın için yayıncı hesabı gerekir **[kullanıcı]**.
- Güvenilmeyen (kısıtlı mod) klasörde VS Code, Türkçe harfleri ve `·` işaretini raporda kutu içinde gösterir (`editor.unicodeHighlight` varsayılanı). Hata değil; klasöre güvenince kalkar.
- Eklenti komutları yalnız komut paletinden (Ctrl+Shift+P) açılıyor; menü ve kısayol yok **[eklenebilir]**.

### Tek zincir nasıl çalışıyor (0.13.0)

Rapordaki sayı yanlışsa soru şudur: hangi durakta bozuldu? Zincir ileri değil **geriye** yürür.

1. `mquery.js` Power Query metnini çalıştırmadan okur. Her `Table.*` işlevi "bu ad bir önceki adımda hangi addı?" sorusuna cevap veren küçük bir işlev döndürür; sütun sorulduğunda işlevler içten dışa açılır. Bütün sütunları önceden hesaplamaya gerek kalmaz, `SELECT *` gibi listesi bilinmeyen kaynakta da çalışır.
2. `project.js` sütun akışını adım adım tutar: geçici tablo, yordamın döndürdüğü sütun, `INSERT … EXEC` ve SSIS eşlemesi ayrı duraktır. Aynı adlı `#t` dosyalar arasında karışmasın diye anahtarına dosya sırası eklenir.
3. `zincir.js` görselden başlayıp kaynağa yürür, sonra aynı tablonun sütunlarını tek durakta toplar.

**Neden "izlenemedi" ayrı bir durum?** Tabloyu dolduran bir dosya var ama sütun okunamıyorsa zincir orada "kaynak" diyemez; derse kullanıcı aramayı yanlış yerde bitirir.

**Nasıl sınandı?** Microsoft'un Wide World Importers örneği (422 dosya: kaynak veritabanı, SSIS, ambar, iki PBIX). Zincirin ulaştığı sütunlardan veritabanı betiğinde tanımı olan 800'ünün hepsi gerçekten vardı (`CREATE TABLE` ayrı bir okuyucuyla okundu). Bu sınama sütunun varlığını gösterir; doğru sütun olduğunu testlerdeki cevabı bilinen küçük projeler gösterir. Ayrıca 26 PBIP ve 88 PBIX açıldı.

**Bilinen sınır:** Adı çalışırken belli olan tablo (dinamik SQL), Power BI Dataflow ve başka bir Power BI modeline bağlanan rapor orada biter; ekranda söylenir. Bir durakta o sorgunun satır sayısını etkileyen bütün uyarıları görünür, yalnız değeri bozanlar (sıfıra bölme, çift sayım) sütuna göre ayıklanır.

## 8. Mülakat soruları

### Sesli anlatılacak üç hikâye (her biri ~1 dakika)

Biçim: **Durum → Ne yaptım → Sonuç → Ne öğrendim.** Kodu Claude yazdı; bu hikâyelerde senin payın sorunu fark eden, kararı veren ve sonucu doğrulayan olman. Bunu açık söylemek inandırıcılığı artırır. "Kodu yapay zekâyla yazdım; ben ne yapılacağına ve doğru çalışıp çalışmadığına karar verdim" demek yeterli.

**1. "Testler yeşildi ama özellik çalışmıyordu."**
- *Durum:* 0.6.0'da ekip kural ayarı geldi: bir kuralı kapatabiliyor ya da önemini değiştirebiliyorsun. Bütün testler geçiyordu.
- *Ne yaptım:* Denetimde testleri bıraktım, kullanıcı gibi görev verdim: "NOLOCK kuralını Bilgi'ye indir." Ekranda bulgu Orta olarak kaldı. Sebebi: ayar ekrandan Web Worker'a gidiyordu, ama worker mesajdaki ayarı çekirdeğe hiç iletmiyordu. Testler çekirdeği doğrudan çağırdığı için bu kablo hiç sınanmıyordu.
- *Sonuç:* Worker'ın işi ayrı bir modüle alındı ve test oradan giriyor (DEN-07). Tarayıcıda da doğrulandı.
- *Öğrendiğim:* Birim testi "doğru hesaplıyor" der; "kullanıcının ayarı hesaba ulaşıyor mu" sorusunu ancak uçtan uca bir test sorar. Her özelliğin en az bir uçtan uca testi olmalı.

**2. "Türkçe büyük İ iki tabloyu ayırıyordu."**
- *Durum:* Araç büyük-küçük harfe duyarsız eşleştiriyor; SQL Server da öyle çalışıyor.
- *Ne yaptım:* Denetimde Türkçe adlı bir şemayla denedim. `dbo.SİPARİŞ` ile `dbo.Sipariş` iki ayrı tablo çıktı; yazan dosya ile okuyan dosya bağlanmıyordu. Sebebi: JavaScript'te `'İ'.toLowerCase()` iki karakter veriyor (i + birleşik nokta). Türkçe yerel ayarla küçültmek de çözüm değil: o zaman İngilizce `ID`, `ıd` olur.
- *Sonuç:* Tek bir katlama işlevi yazıldı: küçült, birleşik noktayı sil, ı'yı i yap. Bütün çekirdek bu işlevi kullanıyor (`fold.js`, DEN-01).
- *Öğrendiğim:* "Büyük-küçük harfe duyarsız" dil bağımsız bir işlem değil. Türkiye'de çalışan bir veri aracında bu ilk sınanacak şeylerden biri olmalı.

**3. "İki aracım birbirinin hatasını buldu."**
- *Durum:* Sorgu Haritası 0.6.0'da Power BI okumaya başladı ve kendi "kullanılmayan ölçü" hesabını yaptı. Bu işi zaten yapan Measure Sieve'im vardı.
- *Ne yaptım:* İkisini 12 gerçek Power BI dosyasında yan yana çalıştırdım. Sayılar farklı çıktı. Her farkta dosyaya bakıp kimin haklı olduğuna karar verdim. Bazı farklarda Measure Sieve haklıydı: hiyerarşi düzeyi, tablo anahtarı, alt klasördeki rapor sayfası. Birinde de Sorgu Haritası yakaladı: alt sayfanın adı "?" görünüyordu.
- *Sonuç:* Hatalar iki depoda da düzeltildi. Sonra kararı tek koda indirdim: Sorgu Haritası Measure Sieve'in okuyucusunu kopya olarak taşıyor. Kopya elle değişirse test kırmızı yanıyor, Measure Sieve değişirse CI uyarıyor. 12 dosyanın 12'sinde liste artık aynı.
- *Öğrendiğim:* Aynı işi yapan iki kod bir risk; ama önce karşılaştırılırsa en ucuz bağımsız test oluyor. Farkı bulunca karar dosyaya bakarak verilir, sonra tek kaynağa geçilir.

**Olası ek sorular:**
- "Neden npm paketi değil kopya?" İki proje de derleme adımı olmayan statik siteler. Kopya ve parmak izi aynı güvenceyi daha az parçayla veriyor.
- "Neden bulgular 'olabilir' diyor?" Kurallar veriyi görmüyor. Dokuz kuralda sorunu veride gösteren bir kontrol sorgusu var; son sözü veri söylüyor.
- "Kimse kullandı mı?" Dürüst cevap: şu ana kadar herkese açık gerçek dosyalarla sınandı. Gerçek bir ekipte deneme bir sonraki adım. (Bir kullanım olursa bu cevabı o vakayla değiştir.)

**"Neden hazır bir SQL ayrıştırıcısı kullanmadın?"** Hazır ayrıştırıcılar dil bilgisine kesin uyar; tanımadıkları tek bir parçada bütün sorgu için hata verirler. Devralınan rapor sorgularında neredeyse her zaman böyle bir parça olur. Benim amacım derlemek değil haritalamaktı; tanınmayan parçayı atlayıp kalanını gösteren bir okuyucu yazdım ve 1000 bozuk sorguyla çökmediğini doğruladım.

**"Sütun kökenini nasıl çıkarıyorsun?"** Her SELECT bloğu bir kapsam açıyor. Bir sütun başvurusunu önce takma adla, sonra şemayla, sonra tek aday kaynakla çözüyorum. Her çıktı sütunu, bir önceki adımdaki sütunlara bağlanıyor; zinciri kaynak tablo sütunlarına kadar yürüyünce kök çıkıyor. Ters yöndeki etki analizi aynı bağların tersinden yürüyor.

**"Tablo adı yazılmamış bir sütun iki tabloda da olabilirse ne yapıyorsun?"** Tahmin etmiyorum; "belirsiz" diye iki adayı da gösteriyorum ve bir bilgi notu veriyorum. Kullanıcı şema yapıştırırsa hangi tablonun o sütunu tuttuğu bilindiği için kesin çözülüyor.

**"LEFT JOIN'in INNER'a döndüğünü nasıl anlıyorsun?"** LEFT JOIN'in sağ tarafındaki kaynaklar NULL gelebilir. WHERE'nin AND ile ayrılmış parçalarından biri bu kaynağa dokunup NULL satırı eliyorsa (örneğin `hd.hedef > 0`) sonuç INNER JOIN ile aynı olur. `IS NULL`, `COALESCE` ya da `OR … IS NULL` içeren koşulları istisna tutuyorum, çünkü onlar NULL'u koruyor.

**"Yanlış alarmı nasıl ölçtün?"** Her kural için "bulmamalı" örnekleri yazdım ve altı diyalektteki 43 gerçekçi sorguda çıkan her bulguya tek tek baktım. Dört yanlış alarm buldum (LATERAL … ON true, BigQuery'de virgülle UNNEST, DISTINCT ON, yalnız gün tutan sütunda BETWEEN) ve kuralları daralttım.

**"Okuyucunun gerçek dünyada çalıştığını nasıl gösterdin?"** Üç katmanda: önce elle yazılmış 43 sorgu, sonra 103 TPC-DS kıyaslama sorgusu, en son Microsoft'un WideWorldImporters SSDT projesi dahil 395 açık kaynak iş SQL dosyası. Gerçek dosyalarda ~925 "okunamadı" bildirimi çıktı; her birini kök nedenine göre grupladım. En büyük grup bir yanlış varsayımdı: bir UPDATE'in değiştirdiği iki sütunu tablonun tüm sütunları saymışım, bir sonraki ifadenin WHERE'i "çözülemedi" çıkıyordu (120+ bildirim). Bir başkası SSDT dosyalarının başındaki görünmez BOM karakteriydi. Kalan 63 bildirimin hepsi gerçekten okunamayan yerler; biri kaynaktaki gerçek bir yazım hatası (`FROM FROM`).

**"Dinamik SQL'i nasıl okuyorsun, neden hepsini değil?"** SQL'i çalıştırmıyorum, metnin nasıl kurulduğunu izliyorum (`web/js/dinamik.js`). Değişkene yapılan bütün atamaları sırayla topluyorum (`=`, `+=`, `CONCAT`, `QUOTENAME`, `REPLACE`, `CASE`), EXEC anındaki metni kuruyorum ve ayrı bir ayrıştırıcıyla okuyorum. Bilinmeyen parça tablo adı yerindeyse `{@tablo}` işareti konur, değer yerindeyse değişken kalır, koşul yerindeyse boş bırakılır ve söylenir. IF dalları ayrı ayrı kurulur; EXEC hangi daldaysa yalnız o dalın metni kullanılır. **Neden bu yol:** iki kolay yol yanlıştı. Hiç okumamak gerçek yordamların yarısından fazlasını görünmez bırakıyordu; boşluğu tahmin etmek yanlış harita çizerdi. **Kararın sonucu:** metnin bir kısmı bilinmiyorsa risk kuralı çalışmaz. `DELETE FROM Log ` + `@kosul` için "WHERE yok" demek bilinmeyeni yok saymaktır. **Nasıl sınandı:** 2.000 rastgele yordam üretilip küçük bir yorumlayıcıyla gerçekten çalıştırıldı, kurulan metin harfi harfine karşılaştırıldı; ayrıca açık kaynak depolardaki metin çalıştıran EXEC'ler sayıldı (sınama tablosunda).

**"Düzeltme önerisinin sorguyu bozmadığından nasıl eminsin?"** Önce yanlış bir ölçüt kullanmıştım: "öneri uygulanınca sorgu okunuyor ve bulgu kalkıyor mu?" 18 önerinin 18'i geçiyordu ama `COUNT(telefon)` → `COUNT(*)` sonucu değiştiriyordu. Şimdi (0.8.0) ölçüt sonucun kendisi: test, sorgunun önceki ve sonraki hâlini SQLite'ta küçük veriyle çalıştırıp satırları karşılaştırıyor. Sonucu değiştirmeyen üç yazım (paydaya `NULLIF`, `ORDER BY 2` → ad, türü şemada tarih olan sütunda `YEAR(x) = 2026` → aralık) tek düğmeyle uygulanıyor; ötekiler yalnız gösteriliyor. Tek tek doğru iki öneri birlikte sorguyu bozabildiği için (SELECT'teki ifade değişir, ORDER BY eskisi kalır) düğme, önerileri birlikte uygulanmış hâliyle yeniden çözümlüyor; yeni bulgu çıkarsa yalnız sınavı geçenleri yazıyor. SQLite bu bozuk sorguyu kabul ettiğinden aynı test PostgreSQL'de de koşuyor. Öneri, kuralın verdiği konumda birebir duruyorsa yazılıyor; aynı metnin başka yerdeki kopyasına dokunmuyor.

**"İki sürüm arasında anlam farkı yok demeyi nasıl göze alıyorsun?"** Yapı karşılaştırması (join, süzgeç, formül) yalnız benim düşündüğüm farkları görür; TOP 10 → TOP 5'i düşünmediğim için "fark yok" diyordu. Şimdi cümle kanıta bağlı: iki sürümün belirteçleri yorum, boşluk, ad harfi ve takma ad dışında birebir aynı olmalı. Aynı değilse fark ya sınıflanır ya da "sınıflanamayan değişiklik" diye eski ve yeni metniyle yazılır. Yeni bir SQL yazımı çıktığında araç susmaz, bilmediğini söyler.

**"LEFT JOIN'in INNER'a döndüğünü nasıl anlıyorsun?"** Eşleşmeyen satırda sağ tablonun bütün sütunları NULL'dur. Koşulu bu satır için üç değerli mantıkla (doğru, yanlış, bilinmeyen) hesaplıyorum (`nulls.js`); hiçbir zaman doğru olamıyorsa satır düşer. `COALESCE(k.durum,'YOK') = 'TESLIM'` yakalanır, `= 'YOK'` yakalanmaz. Test aynı 34 koşulu SQLite'a da sorar; iki cevap aynı olmalıdır.

**"Proje taramasında 'bu tablo değişirse ne etkilenir' nasıl hesaplanıyor?"** Her dosyanın okuduğu ve yazdığı kalıcı tabloları çıkarıp bir dizin kuruyorum. Etki, tablodan başlayan genişlik öncelikli bir arama: tabloyu okuyan dosyalar birinci halka; o dosyaların yazdığı tabloları okuyanlar ikinci halka… Her tablo ve dosya bir kez ziyaret edildiği için döngüler sorun olmuyor. Geçici tablolar (`#t`) dışarıda tutuluyor, çünkü dosyanın içinde kalıyorlar.

**"Kalite puanı neye yarar?"** Yüzlerce dosyada hangisine önce bakılacağını sıralamaya. Tek sorguda göstermiyorum: tabloyu boşaltan bir DELETE 80 alıyordu ve rakam, cümleden daha inandırıcı duruyordu. Şimdi tek sorguda en yüksek riski yazıyorum.

**"LEFT JOIN'den sonra COUNT(\*) neden yanlış?"** Karşılığı olmayan satır da sonuçta bir kez kalır; COUNT(\*) onu 1 sayar. Sağ tablonun bir sütununu saymak gerekir, çünkü o sütun boş gelir. Ama siparişten müşteriye gidiyorsan COUNT(\*) doğrudur; kural bu yüzden hangi tarafın çoğalttığına bakar.

**"Çift sayımı (fan-out) nasıl buluyorsun?"** Toplama yapan bir blokta, join koşulunun bir tarafı o tablonun anahtarıysa (ya da şema yoksa adı `id` ile bitiyorsa) o taraf "tek", öbür taraf "çok" sayılır. Toplanan sütun "tek" taraftaysa ve "çok" taraf join'le eklenmişse, tek taraftaki her değer eşleşen satır sayısı kadar tekrar toplanır. Kanıt için kontrol sorgusu, çok taraftaki anahtarı `GROUP BY … HAVING COUNT(*) > 1` ile sayar.

**"Jinja'lı dbt dosyasını nasıl okuyorsun?"** Jinja'yı çalıştırmıyorum, çünkü Python ortamı ve veritabanı bağlantısı ister. Her şablon parçasını aynı uzunlukta SQL'e çeviriyorum: `ref` model adı olur, `source` şema.tablo olur, bilinmeyen makro aynı adlı bir fonksiyon çağrısı olur, gövdeyi üreten makro içi bilinmeyen bir tablo fonksiyonu olur. Uzunluk aynı kaldığı için satır numaraları değişmiyor. Model sırasını ref'lerden çıkarıyorum; önceki modelin sütunları sonrakinin şeması oluyor ve sütun soyu modeller boyunca izleniyor.

**"SSIS paketinde nasıl gerçek bir hata buldun?"** Paketteki her SQL görevini adıyla birlikte ayrı bir parça olarak okudum. Bir adımın adında tablo adı geçiyor ama adım başka bir tabloya yazıyorsa (ve adındaki tablo projede varsa) bulgu veriyorum. Microsoft'un örneğinde "Truncate Purchase_Staging" adımı `Order_Staging`'i siliyordu; kopyala-yapıştır hatası. 66 adımda tek bulgu buydu, yani kural gürültü üretmiyor.

**".pbix dosyasını nasıl okuyorsun?"** `.pbix` bir ZIP. Kütüphane kullanmadan ZIP'in sonundaki merkezi dizini okuyorum: her girdinin adı, sıkıştırma yöntemi ve konumu orada. Deflate ile sıkıştırılmış girdiyi tarayıcının kendi `DecompressionStream('deflate-raw')` akışıyla açıyorum. Şablonda (`.pbit`) model JSON olarak duruyor. `.pbix`'te model Microsoft'un XPress9 sıkıştırmasıyla duruyor ve onu açmıyorum. Ama Power Query sorguları ayrı bir `DataMashup` girdisinde, onun içindeki ikinci bir ZIP'te bulunuyor ve onları okuyorum. Açamadığım dosyayı sessizce atlamıyorum; listede nedeni ve çözüm yolu (.pbit olarak dışa aktar) yazıyor.

**"dbt testleri neden kural motoruna giriyor?"** `unique` testi "bu sütun tekil" demenin dbt'deki yolu, yani bir birincil anahtar bildirimi. Çift sayım kuralı anahtarı bilince tahmin yerine kesin konuşuyor ve risk ortadan yükseğe çıkıyor. `not_null` testi olan bir sütunda `COUNT(sütun)` uyarısı anlamsız, o yüzden susuyor. Ekibin zaten yazdığı bilgiyi kullanmak yanlış alarmı azaltıyor.

**"Power BI'da bir ölçünün hangi görselde kullanıldığını nasıl buluyorsun?"** Rapor tanımı bir JSON; her görsel kullandığı alanları `Entity` (tablo) ve `Property` (ad) ikilisiyle yazar. Bazen tablo adı yerine sorgudaki bir takma ad (`Source: "s"`) geçer; önce `From` listelerinden takma ad eşlemesini çıkarıp sonra alanları çözüyorum. Ölçünün kullandığı alanları DAX'tan çıkarıyorum. Bunun için metinleri ve yorumları aynı uzunlukta boşlukla değiştiriyorum, `'Tablo'[Ad]` ve `[Ad]` desenlerini arıyorum. İkisini birleştirince "bu SQL sütunu → bu ölçü → şu sayfadaki şu grafik" zinciri çıkıyor.

**"Neden kullanılmayan ölçüleri otomatik silmiyorsun?"** Aynı anlam modeli başka raporlarca da kullanılıyor olabilir ve elimde yalnız verilen raporlar var. Yanlış silme, görmediğim bir raporu bozar. Ben listeyi ve Excel'i veriyorum; karar ve silme işlemi kullanıcıda.

**"Ekip ayar dosyasını kurallara nasıl uyguladın?"** Kurallar ayardan habersiz çalışıyor; ayar, bulgular üretildikten sonra tek bir yerde uygulanıyor (kapat ya da önem değiştir). Böylece web, CLI, MCP ve VS Code aynı sonucu veriyor, kural yazarken ayarı düşünmek gerekmiyor.

**"CI'da eski projeye kalite kapısı nasıl konur?"** İlk gün kapı her şeyi düşürür, kimse kullanmaz. Bu yüzden bir **temel** dosyası var: bugünkü bulgular kaydedilir, sonraki çalıştırmada yalnız temelde olmayanlar kapıyı düşürür. Bulgu anahtarında satır numarası yok (dosya + kural + ifade metni), böylece dosyanın üstüne satır eklemek eski bulguyu "yeni" yapmıyor.

**"Neden sunucu yok?"** Şirket sorgusu tablo adları ve iş kuralları taşır; dışarı çıkmaması gerekir. Okuma tamamen tarayıcıda, Web Worker'da yapılıyor. Aynı çekirdek MCP sunucusu olarak kullanıcının kendi bilgisayarında çalışıyor.

## 9. Kendini test et

<details><summary>1. <code>SELECT a.x FROM a LEFT JOIN b ON b.id = a.id WHERE b.id IS NULL</code> neden bulgu vermez?</summary>Bu bir "eşleşmeyenleri bul" (anti-join) kalıbıdır; WHERE NULL satırları elemez, tersine yalnız onları tutar. Kural <code>IS NULL</code> koşulunu istisna sayar. Ama b'nin hiçbir sütunu seçilmediği hâlde "kullanılmayan join" de demez, çünkü b WHERE'de kullanılıyor.</details>

<details><summary>2. <code>NOT IN (SELECT aid FROM b)</code> neden yüksek risk?</summary>Alt sorgu tek bir NULL döndürürse <code>x NOT IN (…, NULL)</code> hiçbir satır için doğru olmaz; sorgu hata vermeden boş döner. Alt sorguya <code>WHERE aid IS NOT NULL</code> eklenirse kural susar.</details>

<details><summary>3. Bir CTE'nin sütunu <code>SELECT *</code> ile geliyor ve şema yok. Dış sorguda <code>c.tutar</code> nasıl çözülür?</summary>CTE'nin "bilinmeyen yıldız" kaynağı kaydedilir; <code>c.tutar</code> istenince o kaynağın <code>tutar</code> sütunu oluşturulur ve köken "tahmini" diye işaretlenir.</details>

<details><summary>4. Haritada bir kenar neden kesik çizgi?</summary>Kesik çizgi dış join'dir (LEFT/RIGHT/FULL/OUTER APPLY): bu kaynaktan satır gelmeyebilir. Noktalı çizgi WHERE ya da SELECT içindeki alt sorgudur (IN, NOT IN, EXISTS).</details>

<details><summary>5. Betikte bir <code>EXEC(@sql)</code> var ve başka bulgu yok. Araç neden "Risk bulunmadı" demiyor?</summary>EXEC'in içi okunamadı; orada DROP bile olabilir. "Okunan kısımda risk yok, 1 parça okunamadı ya da atlandı" yazar.</details>

## 10. Elle yapılacak alıştırma

1. `web/js/rules.js` içinde `SELECT DISTINCT` bulunan bir blokta `GROUP BY` da varsa "gereksiz DISTINCT" bilgisi veren yeni bir kural yaz (`distinctGroupBy`, önem `info`).
2. `web/js/i18n.js`'e TR ve EN metnini ekle (başlık, neden, öneri).
3. `tests/core.test.mjs`'teki `CASES` listesine bir "bulmalı" ve bir "bulmamalı" örnek ekle; son satırdaki "örneği olmayan kural" listesine de kuralın adını yaz.
4. `cd mcp && npm test`.

**5 dakikalık demo:** Sayfayı aç (örnek yüklü) → özet cümlesini oku → kırmızı rozetli `hedefler`'e dokun, ayrıntıda LEFT JOIN koşulunu göster → Riskler'de ilk bulguyu oku, "satır 48"e tıklayıp SQL'de vurguyu göster → Sütun kökeni'nde `saatlik_verim`'i aç, COUNT(*) ve DATEDIFF zincirini göster → "Neyi etkiliyor?" ile `bitis_zamani`'nın üç çıktıyı ve WHERE'yi etkilediğini göster → Belge'den Markdown indir → "sorgu bu bilgisayardan çıkmadı" de.

**Bozarak öğren (yerel kopyada):** `score.js` içinde `highCap: 50` değerini 100 yap, `npm test` çalıştır; `puan-ve-sayim` testlerinin kızardığını gör, geri al.

### Kavram sözlüğü

| Terim | Sade anlamı |
|---|---|
| Diyalekt | SQL'in ağzı: SQL Server, PostgreSQL, Oracle aynı işi farklı yazar |
| CTE | Sorgunun başında adı konmuş ara adım (`WITH … AS`) |
| Sütun kökeni | Rapordaki sütunun kaynak tabloya kadar geri izi |
| Çift sayım (fan-out) | Bire-çok join yüzünden tutarın satır sayısı kadar toplanması |
| Dinamik SQL | Çalışırken metin olarak kurulan sorgu; metnin görünen parçaları okunur, görünmeyeni söylenir |
| Kontrol sorgusu | Bulgunun kaç satırı etkilediğini veride gösteren küçük sorgu |
| Yanlış alarm | Doğru sorguya verilen uyarı; çoğalınca kimse uyarıya bakmaz |
| CI | Her değişiklikte testleri GitHub'da çalıştıran düzen |

## 11. Değişiklik günlüğü

- **2 Ocak 2027 · 0.16.2:** Rakiplerin kendi sınama dosyaları ve bilinmeyen depolarla sınandı. Ders 1: kopyalanan okuyucu dosyalarının aynı olması iki ürünün aynı cevabı vereceği anlamına gelmez; dosyaların hangi modele ait sayıldığı ayrıydı. Ders 2: aynı betikte iki kez kurulan tablo, yalnız son tanımıyla okunursa önceki sorguda yanlış alarm verir. Ders 3: `IF @a = NULL` sorgunun içinde olmadığı için hiçbir kurala girmiyordu; Microsoft'un AdventureWorks örneğindeki gerçek hata böyle bulundu.
- **2 Ocak 2027 · 0.16.1:** Eklenti Windows'ta büyük gerçek dosyalarla denendi. Ders 1: VS Code bir dosya açılınca iki olay yollar (belge açıldı, düzenleyici değişti); ikisine de aynı iş bağlanırsa hesap iki kez yapılır. Sonuç metin ve ayarla birlikte saklanır, aynısı gelince yeniden hesaplanmaz. Ders 2: sınır aşılınca fırlatılan hata kodunu (`tooManyFiles`) web arayüzü çeviriyordu, eklenti ve komut satırı çevirmiyordu: aynı çekirdeği kullanan her yüz hatayı kendi kullanıcısına anlatmalı. Ders 3: uzun tarama ayrı iş parçacığında (`vscode/src/tara.mjs`) koşar; orada `vscode` modülü yoktur, bu yüzden ayrı paket dosyasıdır.
- **1 Ocak 2027 · 0.16.0:** Uyarının önemi sonuca etkisine göre yeniden kuruldu. Ders 1: aynı önemde duran yavaşlık ve yanlış sonuç uyarıları birbirini gizliyordu; 153 depoda 593 uyarının yarısı sonucu hiç değiştirmiyordu. Ders 2: kuralı okuduğun dosyalara göre ayarlayıp aynı dosyalarda ölçmek iyimser sayı verir (593 → 282); hiç bakılmamış dosyalarda ilk koşu %23 azalmaydı ve bir kural kötüleşmişti. Ders 3: `(?:--[^\n]*\s*)*` gibi iç içe tekrar, tire dolu açıklama satırında kilitlenir; yeni desenler kötü girdiyle süre testinden geçer (`tests/onem-016.test.mjs`). Ders 4: kısa örnekte kusursuz görünen kural uzun sorguda bozulabilir; join kuralı 100+ satırlık gerçek sorgularda yerleştirilen hataların yalnız %66'sını buluyordu. Her kural uzun sorguya hata yerleştirilerek de sınanır. Ders 5: iş hataları uzun sorguya yerleştirilince 0.15.0 yalnız %41'ini buluyordu; parantezsiz OR kısa örnekte bulunup uzun sorguda 25'te 1'e iniyordu. Yeni kural önce yerleştirilen hatayı bulmalı, sonra binlerce gerçek dosyada boşuna uyarmamalı: eksik join anahtarı kuralı ikisini de geçemediği için silindi. Kural sayfaları `tools/kural-sayfasi.mjs` ile yarış sorularından üretilir, elle yazılmaz.

- **28 Aralık 2026 · 0.9.0:** Yordam parametresi ve değişken sütun sanılmaz; aynı adda veritabanının kendi kuralı uygulanır (bölüm: "Yordam değişkeni mi, sütun mu"). Sürekli kontrol kuruldu: her PR ana dalla altın sorularda yarışır. Ders: veritabanının kuralı yalnız o adda sütun gerçekten varsa işler; şema yoksa karar söylenir.
- **27 Aralık 2026 · 0.8.6:** Lehçe bazında yeniden ölçüm (sqlfluff 1.643 dosya, sqlglot karşılaştırması): tablo düşüren dokuz yazım düzeldi, dinamik PIVOT'un okuduğu tablo haritaya girdi. Ders: bildirim çıkması yetmez; "şu ad çözülemedi" bildirimi tablonun düştüğünü söylemiyor.
- **24 Aralık 2026 · 0.8.5:** SQH-07: UPDATE/DELETE cümlesinde takma ad yerine tablo adı; MERGE'de ikinci kez yazılan sütun "Adet (INSERT)"; okunamayan sorgudan sonra "aşağıdaki harita" şeridi kalmaz (eski çizim koşulu `markStale`'e hiç varmadan dönüyordu); şema kutusunun etiketi var.
- **24 Aralık 2026 · 0.8.4:** LEFT JOIN + COUNT(\*) kuralı, yüksek riskte puan tavanı, okunamayan parçada dürüst cümle. Belge `PROJE_REHBERI.md` adından `PROJE.md`'ye geçti; veri modeli, değişiklik haritası, sorun giderme ve sözlük eklendi.

- **22 Aralık 2026 · ortak çatı:** Belge tarihi cihazın gününe göre (ortak tarih parçası): gece 00.00–03.00 arası bir önceki gün yazılıyordu.

- **17 Aralık 2026 · 0.8.0:** Çok gözlü tarama. Araç emin olmadığı yerde güven vermiyor: sürüm farkı belirteç kanıtına, güvenli öneri SQLite sonucuna dayanıyor; dış join ve çift sayım kuralları join yolunun tamamına bakıyor. İki yeni kural: şemada olmayan sütun, tutmayan sütun sayısı.
- **7 Aralık 2026 · 0.7.2:** Store Sales'te 13 yanlış "yüksek" bulgu: ölçüde tablo adsız sütun (`AVERAGE([SellingAreaSize])`) ölçünün kendi tablosunda aranmıyordu. Artık aranıyor; yerine bilgi düzeyinde "tablo adını yazın" önerisi (`pbiUnqualifiedCol`, 8. model kuralı). Aynı gün rapor özeti düzeltildi: "10 dosya temiz" yazarken 16 orta bulgu vardı; dosya tablosu yalnız SQL'i sayıyor, Power BI bulguları artık ayrıca söyleniyor. Windows'ta VS Code taraması ile CLI aynı sayıları verdi (0 yüksek, 16 orta, 26 bilgi). 91 test.

> 💡 **Bu sürümden ders:** Bir kuralın "yüksek" bulgusu, aynı raporun başka bir bölümüyle çelişiyordu: soy ağacı tablosu `Store[SellingAreaSize]` sütununu gösterirken kural "modelde yok" diyordu. Gerçek bir dosyada yeni yüksek bulgu çıkınca önce birini elle modelle (TMDL) karşılaştır. Kural motorunun "çözemedim" ile "yok" arasındaki farkı bilmesi gerekir.
>
> 🧪 **Bir test daha:** Bir ölçüyü tablo adsız sütunla yazıp başka tabloya taşı; Sorgu Haritası o zaman yüksek hata vermeli, Power BI de ölçüyü bozuk göstermeli.

- **2 Aralık 2026 · 0.7.0:** Measure Sieve ile ortak yapı. Power BI okuyucu ve "kullanılmıyor" kararı tek kaynaktan (Measure Sieve), kopya `web/js/ortak/` + `KAYNAK.json`; .pbix modeli okunuyor; "Measure Sieve'de temizle" bağlantısı; tek .pbix/.pbit "Dosya aç" hatası düzeltildi.
- **2 Aralık 2026 · 0.6.2:** Measure Sieve ile karşılaştırma: alt klasördeki PBIR sayfası okunuyor. Ders: aynı işi yapan iki araç birbirinin bağımsız referansıdır; farkı bulunca hangisinin haklı olduğu dosyaya bakılarak belirlenir.
- **2 Aralık 2026 · 0.6.1 (denetim):** tarayıcıda kural ayarı worker'a iletilmiyordu (düzeltildi), Türkçe İ katlaması (`fold.js`), BigQuery/Snowflake/Databricks `FOR … DO` döngüsü, `.pbix` sıkıştırma bombası sınırı, axe (main bölgesi, akış haritası rolü), klasör düğmesi açıklaması, ekip ayarı notu. Kayıt `docs/DENETIM.md`.
- **2 Aralık 2026 · 0.6.0:** Rakiplerin sunucusuz özellikleri eklendi:
  - Power BI anlam katmanı (ölçü/görsel soyu, kullanılmayanlar, 7 model kuralı)
  - akış haritası
  - ekip kural ayarı ve `noqa` uyumu
  - hazır şema sorgusu
  - Databricks
  - PR etkisi
  - açıklama mirası
  - VS Code eklentisi
  - MCP'de 10 araç

  Gereksiz bulunanlar gerekçeleriyle sürüm notlarında. 77 test.

> 💡 **Bu sürümden ders:** "Az bildirim" her zaman iyi haber değildir. Databricks dosyalarında bildirim sayısı bir ara birden 5'e indi ve iyi göründü. Oysa nedeni, `CREATE OR REFRESH STREAMING TABLE` ifadelerinin hiç okunmadan atlanmasıydı: okunmayan ifade bildirim de üretmez. Ölçerken iki sayıya birlikte bak: bildirim sayısı ve okunan ifade/tablo sayısı. Biri düşerken öbürü de düşüyorsa iyileşme değil kör nokta vardır.
>
> 🧪 **Bir test daha:** VS Code'u aç, `.vsix` dosyasını kur, bir rapor sorgusu yaz ve `WHERE x = NULL` ekle. Satırın kırmızı altı çizilmeli; Ctrl+. ile "Öneriyi uygula" `IS NULL` yapmalı.

- **2 Aralık 2026 · 0.5.1:** Eksikler kapatıldı:
  - `.pbit` tam, `.pbix`'te Power Query sorguları okunuyor (ZIP ve deflate kütüphanesiz).
  - dbt `schema.yml` açıklamaları sözlüğe, `not_null`/`unique` testleri şemaya giriyor; `{% docs %}` blokları çözülüyor.
  - Web, MCP ve CLI ortak dosya okuyucuyu kullanıyor.
  - Testler 60.

> 💡 **Bu sürümden ders:** "Okunamıyor" ile "okundu ama içinde aradığın yok" farklı şeylerdir; ikisi de kullanıcıya ayrı söylenmeli. Microsoft'un örnek .pbix dosyalarının hiçbirinde SQL kaynağı yoktu (Excel, OData). İlk denemede bunlar sessizce listeden düştü ve araç çalışmıyormuş gibi göründü. Şimdi iki ayrı not var: "model açılamadı" (çözüm: .pbit) ve "SQL kaynağı yok".
>
> 🧪 **Bir test daha:** Şirketteki bir raporu Power BI Desktop'ta **Dosya → Dışarı aktar → Power BI şablonu** ile .pbit olarak kaydet (veri içermez, yalnız model ve sorgular). SQL klasörünle birlikte tara. Rapor tablolarının "okuyan" listesinde görünüp görünmediğine bak.

- **2 Aralık 2026 · 0.5.0:** Dört aşama (kullanıcı ve BI uzmanı incelemesinden):
  - **Kullanıcı düzeltmeleri:** riskli dosya başlığı, sayfalama ve süzgeçler, sonuca kayma, bulgu başına uygula/yoksay.
  - **BI çekirdeği:** çift sayım kuralı, kontrol sorgusu, metrik tutarlılığı, sütun düzeyinde etki.
  - **Ekip ve rapor katmanı:** sürüm karşılaştırma, Excel, CI kapısı, Power BI/SSIS/SSRS, Snowflake, dbt, iş sözlüğü.
  - **Ölçümler:** aynı ölçümler yeniden çalıştırıldı. 38 kural, 7 diyalekt, MCP 8 araç, 55 test.

> 💡 **Bu sürümden ders:** "Yeni yapıyı ekle, testler geçsin" yetmiyor. Snowflake için eklenen dizi sabiti tek başına doğru çalışıyordu, ama bulanık test (rastgele bozulmuş 1000 sorgu) onu sonsuz döngüde yakaladı: `[` ile açılan dizide bir belirteç ifade olarak okunamayınca döngü hiç ilerlemiyordu. Döngü yazdığın her yerde iki soru sor: "her turda en az bir belirteç tüketiliyor mu?" ve "metin biterse çıkıyor muyum?". Bir de: `x::DATE < '2026-03-01'` içindeki `<`, `ARRAY<INT>` gibi tür parametresi sanılıyor ve sorgunun gerisini yutuyordu. Aynı işaretin iki anlamı olunca bağlama bak.
>
> 🧪 **Bir test daha:** Elinde bir Power BI raporu varsa PBIP olarak kaydet, `.tmdl` klasörünü SQL klasörünle birlikte "Klasör tara"ya ver. Tablolar sekmesinde en çok kullanılan tabloya dokun; "okuyan dosyalar" listesinde Power BI tablolarını gör. İş bilginle kontrol et: eksik bir rapor var mı?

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

### Eklentinin dili neden ayrı bir ayar? (4 Aralık 2026, Windows denemesi)

Eklenti dilini `vscode.env.language` değerinden alıyordu. Windows denemesinde VS Code İngilizce kurulduğu için bulgular İngilizce geldi. Kurumda bu sık görülür: geliştirici arayüzü İngilizce kullanır ama ekibin raporu Türkçe olmalıdır. Bu yüzden `sorguHaritasi.dil` (`auto` / `tr` / `en`) eklendi; `auto` eski davranışı korur. Ayar değişince `onDidChangeConfiguration` ile açık dosyalar yeniden denetlenir, kullanıcı yeniden başlatmak zorunda kalmaz. Test: `tests/vscode.test.mjs` sahte VS Code API'siyle dili değiştirip mesajın "Öneri:"den "Suggestion:"a döndüğünü doğrular.

**Mülakat sorusu:** "Eklentin hangi dilde konuşuyor, nasıl karar veriyor?" — Varsayılan arayüz dili; kullanıcı ayarı ondan önce gelir; ayar canlı uygulanır.

### Sessiz kayıp: ayrıştırıcının en pahalı hatası (0.8.3, 22 Aralık 2026)

"Tanımadığım parçayı atlar ve bildiririm" ilkesi vardı, ama ölçümümüz yalnız **bildirim sayısıydı**. Bildirim az olunca iyi sanıyorduk. 2.605 sorguda bulunan tabloları bağımsız bir ayrıştırıcıyla (sqlglot) yan yana koyunca 99 sorguda tablonun **bildirim de olmadan** düştüğü çıktı. Tipik neden: `FROM islem ASOF JOIN kotasyon` ifadesinde `ASOF` takma ad sanılıyor, ardından gelen bölüm yeni ifade gibi atlanıyordu.

- **Karar:** Takma ad okurken "bu sözcüğün ardından ne geliyor" bakılıyor (`notAlias`); CREATE TABLE seçenekleri tek tek tanınmıyorsa `AS SELECT` aranıyor (`jumpToQuery`), yeni satırda başlayan ifade sınırı geçilmiyor.
- **Alternatif:** sqlglot'u ürüne koymak. Python ister, tek hatada bütün sorguyu bırakır; ama **sınamada hakem** olarak çok değerli.
- **Mülakat sorusu:** "Ayrıştırıcının kaçırdığını nasıl anlarsın?" Kendi uyarı sayım yetmez, çünkü fark etmediğimi bildiremem. Bağımsız ikinci bir okuyucuyla sonucu karşılaştırırım.
