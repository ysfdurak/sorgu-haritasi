# Sürekli kontrol: fark taraması ve altın sorular

Her PR'da PR'ın kodu ile ana daldaki kod aynı girdilerle koşar (`.github/workflows/surekli-kontrol.yml`). İki bakış var:

- **Fark taraması:** 20.000'den çok girdide çıktının tamamı karşılaştırılır. Beklenen cevap gerekmez. Davranış değiştiyse ve PR bunu yazmadıysa kırmızı.
- **Altın sorular:** doğru cevabı uygulamadan **bağımsız** bulunan 1.857 soru. Doğru yapılan bir soru yanlışa dönerse kırmızı.

Fark taraması değişikliği görür, doğru mu yanlış mı olduğunu söylemez. Onu altın sorular ve PR'ı okuyan söyler.

| Dosya | İş |
|---|---|
| `model.py` | Sorguyu yapı olarak kurar; SQL metnini de beklenen cevabı da bu yapıdan çıkarır |
| `kur.py` | Rastgele ama sahici sorgular ve bilerek konan 22 risk |
| `kalip.py` | Zor yazımlar, hata defterinden sorular, bozuk girdi. Beklenen cevap elle yazıldı |
| `bi.py` | Power BI projesi, SQL ve dbt klasörü, iki sürüm farkı, öneri uygulama, MCP reddi |
| `kural.py`, `kural2.py` | Kural envanteri: her kuralın tetikleyen (+) ve tetiklemeyen (−) örnekleri, lehçeye bağlı kuralın öteki lehçelerdeki hâli, açıklamanın yönü (`SOZ`) |
| `cikti.py` | MCP araçlarının her parametresi, komut satırının eşiği, çıkış kodu, seçenekleri |
| `birlesik.py`, `yapi.py` | Bir araya gelince karışan yapılar; ekranın öteki alanları; sürüm farkı çiftleri |
| `yazimlar.json` | Birim testlerindeki ve sürüm notlarındaki gerçek yazımlar. `kaynak`: beklenen elle mi yazıldı, sqlglot'tan mı geldi |
| `envanter.py` | Sorusu olmayan kural, MCP parametresi ya da komut satırı seçeneği varsa kırmızı (CI) |
| `mutasyon.mjs` | Çekirdekteki koşulları tek tek ters çevirip setin ne kadarını gördüğünü ölçer (elle koşulur) |
| `uret.py` | `altin.json`'u yazar (sabit tohum). `--denetle` · `--tohum N --cikti dosya` |
| `dogrula.py` | Beklenenleri uygulama dışındaki üç kaynakla karşılaştırır |
| `uyarlayici.mjs` | Bir soruyu uygulamaya sorar |
| `yaris.mjs` | Karşılaştırma, karar, özet. Ortak dosya (`ysfdurak.com/sablonlar/surekli-kontrol`), burada değişmez |
| `bilinen.json` | `acik`: iki sürümün de yanlış yaptığı sorular. `kabul`: gerekçeli gerileme (gündelikte geçmez). `eskiKayit`: gerekçeli eski kayıt farkı |
| `fark.mjs` | Fark taraması: iki sürüm, bütün çıktı, karar, özet |
| `anlam.mjs` | Çıktıyı anlam birimlerine ayırır; neyin fark sayıldığı yalnız burada yazılıdır |
| `fark-topla.mjs`, `fark-turev.mjs` | Girdiler: birim testleri koşarken uygulamaya verilen her SQL; her birinin 18 tür türevi ve öteki lehçeleri |
| `fark-aciklama.json` | PR'ın bilerek yaptığı davranış değişiklikleri |
| `eski-kayit/` | v0.8.0, v0.8.3, v0.8.5, v0.8.6 kodunun yazdığı komut satırı temelleri (`eski-kayit-uret.mjs`) |

```bash
a=tests/altin   # ana dalın kodu ../ana klasöründeyse; iki kopyada da mcp/node_modules kurulu olmalı
node $a/yaris.mjs --uyarlayici $a/uyarlayici.mjs --sorular $a/altin.json --bilinen $a/bilinen.json --eski-kayit $a/eski-kayit --yeni . --eski ../ana --ayrintili 1
```

## Fark taraması

**Girdi:** birim testlerin uygulamaya verdiği her metin kendiliğinden toplanır (yeni test yazan ayrıca bir şey yapmaz), altın sorular, bunların türevleri: harf büyüklüğü, takma ad, yorum, boş satır, CRLF, tek satır, tanımı başka ya da iki şemada olan tablo, alt sorguya, CTE'ye, görünüme ya da eklemeye sarma, kesik metin, başka lehçe. 8.000'den az girdi kırmızıdır.
**Karşılaştırılan:** harita, köken, birleşim, bulgu ve satırı, bildirim, puan, belge, MCP, komut satırı, Excel hücreleri, TR ve EN metin.
**Neyin fark olduğu:** yazılı çıktı ve sonuç nesnesi `anlam.mjs`'te anlam birimlerine ayrılır (bölüm, madde, tablo hücresi, kod, sözcük dizisi). Altın soruların uyarlayıcısı da fark taraması da yalnız bu birimleri okur; metne doğrudan desen yazılmaz.

| Fark değil (biçim) | Fark (anlam) |
|---|---|
| Başlık düzeyi, başlığın tek başına kalın satır olması, kalın yazı, "·", madde imi, boş satır, ayırma ve tablo çizgisi | Eklenen, silinen, değişen sözcük ve sayı; `>=` yerine `=` |
| Satırın ya da paragrafın nereden bölündüğü | Bölünürken düşen ya da yer değiştiren sözcük |
| Bölümlerin sırası (metnin sonundaki başlıksız kapanış cümleleri yerinde kalırken); aynı bölümde maddelerin, kaynakların, tablo satırlarının sırası | Çıktı sütunlarının, ara adımların, köken adımlarının, betikteki ifadelerin, kodun ve numaralı maddelerin sırası |
| Aynı önemdeki, aynı puandaki, aynı sayıdaki maddelerin kendi arasındaki sırası | Önem sırası (Yüksek, Orta, Bilgi), "en düşük önce" puan sırası, "en sık" sayı sırası; Excel'de dosya dosya önem ve puan sırası |
| JSON alan sırası ve girintisi; sonuca eklenen yeni alan (özette bilgi) | Kaybolan alan, başka bölüme geçen madde ya da cümle (belgenin tarih satırını sona, raporun kapanış cümlesini başa almak da), kayan hücre, ters dönen ok |

Kullanıcının hiçbir yerde görmediği iç kimlik ve metin konumu gibi alanlar aynı dosyada `GORUNMEZ` listesinde nedeniyle yazılıdır. Listede olmayan her alan karşılaştırılır. Kuralların örnekleri `anlam.test.mjs`'te.

**Bilinen gevşeklik:** haritada katmanların soldan sağa yönü (ekran çizimi), "en çok kullanılan tablolar" listesinin sırası, dolaylı etkide halkaların sırası (halka numarası yazıyla karşılaştırılır), yalnız adlardan oluşan bir hücredeki ya da maddedeki adların sırası.
**Girdi sayısı:** ana dalın kendi testleri ve kendi türevleri de toplanır. Testlerden gelen, sorgu, klasör ya da sürüm çifti sayısı ana dala göre %2'den çok azalırsa iş kırmızı. Kanca uygulamanın giriş noktasını bulamazsa da kırmızı. `altin.json`, `anlam.mjs`, `fark*.mjs` ya da `uyarlayici.mjs` değiştiyse özette başlık olarak yazar.

Değişiklik bilerek yapıldıysa `fark-aciklama.json`'a yazılır. İş kırmızıyken hazır taslağı `yakalanan-sorular` ekinde verir; nedenleri siz doldurursunuz:

```json
[{ "tur": "bulgu − notInNull", "sayi": 23, "ozet": "3f9c1a0b7d2e", "neden": "COALESCE sabit yedekli alt sorgu NULL döndüremez" }]
```

- `sayi` ve `ozet` (değişen girdilerle farkların karması) açıklamayı o farka bağlar. Kod ya da girdiler sonradan değişir de fark başkalaşırsa açıklama düşer ve iş yeniden kırmızı olur. Yeni taslakta o türün nedeni boş, eskisi `eski_neden` alanındadır.
- Her tür ayrı yazılır, yıldız geçmez. Neden en az üç sözcüktür.
- Özet açıklanan her türden bir örnek gösterir. Örneklere bakmadan doldurmayın: araç nedenin doğru olduğunu denetleyemez.
- Açıklama yalnız o PR içindir. Ana dalda zaten duran satır sayılmaz; sonraki PR dosyayı boşaltıp kendi satırlarını yazar.

## Sorular

| Küme | Soru | İçinde |
|---|---|---|
| Gündelik | 295 | Sekiz lehçede liste, toplama, CTE, alt sorgu, iki kol, pencere; 22 risk her lehçede; Power BI; SQL ve dbt klasörü; sürüm farkı; öneri |
| Zor | 1434 | Kural envanteri ve dalları, satır numarası, birleşik durumlar, 257 gerçek yazım, sürüm farkı, MCP ve komut satırı soruları, yazan ifadeler, yordamlar, ekip ayarı |
| Bozuk | 48 | Yarım ve hatalı SQL, çakışma işareti, okunamayan Power BI görseli, sınırı aşan metin |
| Defterden | 80 | Hata defterindeki sonuç hataları. Konu adı kaydın kısa adıyla başlar |

**Her soruda sorulan:** okunan ve yazılan tablolar, ara adımlar, birleşimler (tür, tablo, koşul), her çıktı sütununun kaynağı, bulgular (kural, satır, düzey), kalite puanı, okunamayan parça, önerilen yazım, sütun sayısı ve hedef cümlesi, "risk yok" cümlesi, bulgu açıklamasının yönü (TR, EN).
**Nerelerde:** ekranın hesabı, sorgu belgesi (TR, EN), MCP yanıtı (TR, EN; gerçek sunucu süreci), proje taraması, Excel (TR, EN), Markdown raporu (TR, EN), komut satırı (gerçek süreç).

## Beklenen cevap nereden

1. **Yapı.** Üreteç hangi tabloyu nereye bağladığını bilir. Köken: ifadede adı geçen her sütun, ara adımlardan geçerek tabloya kadar izlenir. `COUNT(*)` ve sabit için kaynak sütun yoktur.
2. **Üç dış kaynak** (`dogrula.py`): sqlglot (tablo, hedef, birleşim, köken), SQLite (motorun gerçekten okuduğu sütunlar), PostgreSQL (görünümün katalogdaki bağımlılıkları). Kaynaklardan biri ayrışırsa denetim kırmızıdır; haftalık taze sorularda o soru sayılmaz.
3. **Veriyle kanıt:** `NOT IN` ve NULL, `= NULL`, INNER'a dönen LEFT JOIN, ALL'sız UNION iddiaları SQLite'ta doldurulmuş tablolarda denenir. GROUP BY eksiğini PostgreSQL kendisi reddeder.

1.519 SQL sorusunun 734'ünde okunan ve yazılan tabloları, birleşimi ya da kökeni en az bir dış kaynak onaylıyor. Kalan 785'inde (çoğu yalnız bulgu soran kural sorusu) beklenen elle yazıldı. Dış kaynakla elle yazılanın ayrıştığı 33 yazım sete alınmadı. Beklenen yalnız sqlglot'tan gelen yazımlarda da uygulamayla ayrışan alan alınmadı (70'i okundu, hepsi sqlglot'un okuyuşundan ya da bozuk girdidendi); orada iki kaynağın birlikte yanıldığı bir yer varsa görünmez. Power BI, klasör, sürüm farkı, MCP ve komut satırı sorularında ikinci kaynak yok.

**Lehçe dayanağı.** Kuralın hangi lehçede geçerli olduğu `kural.py` → `DAYANAK` tablosundadır: `denendi` (veritabanında koşuldu), `başlık` (belge ya da soru başlığında görüldü, metni okunmadı), `bilgi` (yalnız genel bilgi). Dayanağı olmayan lehçe soru yapılmaz; `envanter.py` denetler. Sütunu işleve sokma uyarısı dizini olmayan Snowflake, BigQuery ve Databricks'te sorulmaz (`DIZINSIZ`). PostgreSQL ve SQLite dışındaki lehçeler burada koşulamadı.

## Uygulamanın kararı olan yerler

Soru uygulamanın bu kararı uyguladığını gösterir; kararın iyi olduğunu göstermez.

- Puan: ifade = 100 − 20 · yüksek − 7 · orta − 2 · bilgi, yüksek varsa en çok 50; dosya = ortalama − 2 · okunamayan parça (en çok 20).
- Bulguların düzeyi. `kayit_tarihi` gibi adından saat tuttuğu anlaşılan sütunda ay sonu uyarısı orta, ötekinde bilgi.
- Bulgu satırı: ifadeye ya da birleşime aitse onun satırı; sorgunun bütününe aitse (sırasız TOP, virgüllü FROM, DISTINCT, ORDER BY 2, GROUP BY eksiği) SELECT'in satırı.
- UPDATE ve DELETE hedefi okunan tablo da sayılır. Betikte kurulan geçici tablo okunan sayılmaz.
- Oracle'da `tablo@bağ` yazımında bağ adı gösterilmez: uzaktaki ve yereldeki aynı adlı tablo bir sayılır.
- Birleşimin hangi UNION kolunda olduğu ("2. dal") sorulmaz.
- En dıştaki `SELECT *` bulgu değildir; görünüm ve ara adımdaki öyledir.
- Yalnız kullanılmayan ölçünün andığı sütun da kullanılmıyor sayılır.

## Eski kayıtlar

Uygulama sorgu ya da sonuç saklamaz. Yeniden açtığı tek dosya, ekibin depoda tuttuğu komut satırı temelidir (`--json` çıktısı, sonra `--temel`). Dosyalar değişmediği hâlde yeni sürüm "yeni bulgu" derse ekibin kapısı nedensiz kapanır. 32 temelin 8'inde bu var: 0.8.5'te eklenen kural; bulgu doğru, ama komut satırı "yeni kural" diye ayırmıyor. Excel ve Markdown raporunu uygulama açmaz; onların eski biçimi sorulmaz.

## Kırmızı olunca

Fark taraması kırmızıysa: değişiklik istenmeden olduysa düzeltin, bilerek yapıldıysa `fark-aciklama.json`'a yazın (yukarıda). Altın sorular kırmızıysa:

1. Hata sizdeyse düzeltin.
2. Davranış bilerek değiştiyse beklenen kuralı (`model.py`, `kur.py`, `kalip.py`, `bi.py`) değiştirip `python3 -B uret.py` koşun. PR özeti bunu büyük yazar. `altin.json` elle düzenlenmez.
3. Gündelik dışı bir soruda gerileme kabul edildiyse `bilinen.json` → `kabul`: `{"soru": "zor-012", "neden": "..."}`.
4. Yeni hata düzeltildiyse sorusunu `kalip.py` → `DEFTER` listesinin sonuna ekleyin (kimlik sıra numarasıdır).

Haftada bir (pazar 03:47) aynı üreteç yeni sorular kurar; ana dal son sürüm etiketiyle yarışır.

## Bakılmayan

Ekranın kendisi (düğme, harita çizimi, süzgeç), VS Code eklentisi, `.pbix` ve `.pbit` dosyası, SSIS ve SSRS, sürüm farkındaki satır metinleri, kontrol sorgularının metni, önerilen yazımın üç kural dışındakileri. Defterdeki sonuç hatası olmayan kayıtlar (kayma, saat dilimi, yayın, ortak motorun yüklenememesi: `tests/motor-yok.mjs`) ve süre hataları soru yapılmadı.

## Yeni kural, yeni araç

Yeni bulgu türü ya da MCP parametresi eklenince `envanter.py` kırmızı olur: `kural.py`'ye bir + ve bir − satırı, `SOZ`'a açıklamanın yönü, `cikti.py`'ye parametrenin sorusu yazılır. Beklenen bulguyu uygulamayı çalıştırıp kopyalamayın.
