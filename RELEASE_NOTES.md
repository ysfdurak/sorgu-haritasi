# Sürüm notları

## 0.4.0 · 2 Aralık 2026

Sorgu Haritası okumanın ötesine geçti: hatayı bulmakla kalmıyor, düzeltilmiş yazımı öneriyor ve tek dosya yerine bütün bir SQL projesini birlikte okuyor.

**12 yeni kural (toplam 36).** Raporlarda en sık sessiz hata üreten kalıplar:
- Şemasız (9): sıfıra bölme (`SUM(a)/SUM(b)`), tamsayı bölmesi (`SUM(iade)/COUNT(*)` → hep 0), NULL ile metin birleştirme (`ad + ' ' + ikinci_ad`), `LAST_VALUE … ORDER BY` çerçevesiz, AND/OR önceliği (`a = 1 OR a = 2 AND b = 3`), `COUNT(sütun)` boşları saymaz, `GROUP BY` varken `DISTINCT`, `ORDER BY 2`, koşulda/gruplamada `FORMAT()`.
- Şema türüyle (3): tamsayı sütunun `AVG`'si (T-SQL/SQLite), gizli tür dönüşümü (metin sütunu = sayı, varchar = `N'…'`, farklı türde iki sütun), `ROW_NUMBER` sırasının tekil olmaması (anahtar ORDER BY'da yok).
- Şema artık sütun türünü, `NOT NULL` ve birincil/tekil anahtarları da okur (`CREATE TABLE` ya da `INFORMATION_SCHEMA.COLUMNS` + `DATA_TYPE`, `IS_NULLABLE`). Şema verilince belirsiz bilgi notları kesinleşir: NOT NULL sütunda NULL birleştirme notu susar, boş olabilen sütunda orta riske çıkar.
- Yanlış alarm ölçümü: 395 gerçek dosya ve 103 TPC-DS sorgusunda her yeni kuralın örnekleri tek tek incelendi. Sabite bölme (`DATEDIFF(...)/365`) bilgi düzeyine, gruplu `COUNT(*)` paydası (kökeni izlenerek, CTE üzerinden bile) sıfır sayılmayacak biçimde ayarlandı. WideWorldImporters'ta `DeliveryAddressLine1 + N', ' + DeliveryAddressLine2` gerçek bir hata olarak yakalandı.

**Düzeltme önerisi.** 18 durumda bulgunun yanında önce/sonra SQL: `NULLIF` ile payda koruması, `1.0 *`, `ISNULL/COALESCE`, `IS NULL`, `YEAR(x) = 2026` → tarih aralığı, `BETWEEN` → `< ertesi gün`, `LAST_VALUE` çerçevesi, AND/OR parantezi, `ORDER BY 2` → sütun adı, `AVG(CAST(… AS decimal))`, tırnaklı sabit, `N` önekinin kaldırılması, `ROW_NUMBER`'a anahtar. "Önerileri SQL'e uygula" hepsini tek seferde uygular, geri alınabilir. Test: her öneri uygulanınca sorgu hatasız okunur ve aynı bulgu kalkar.

**Kalite puanı.** İfade ve dosya başına 0–100: 100 − 20·yüksek − 7·orta − 2·bilgi; dosyada okunamayan her parça −2 (en çok −20).

**Proje taraması.** "Klasör tara" ya da birden çok `.sql` seçmek/bırakmak: dosyalar birlikte okunur, tablo tanımları bütün dosyalara şema olarak verilir. Sekmeler: Dosyalar (puana göre), Tablolar ve etki (kim yazıyor, kim okuyor, değişirse dolaylı olarak ne etkilenir), Bulgular (kurala göre sayı, yüksek riskli bulgulardan dosyaya ve satıra geçiş), Rapor (Markdown). Bir dosyaya dokununca tek sorgu görünümünde proje şemasıyla açılır; "Proje taramasına dön" ile geri dönülür. WideWorldImporters (336 dosya, 58.610 satır, 5.397 ifade) ~2 saniye.

**Proje taramasının ortaya çıkardığı eski yanlış alarmlar:**
- `UPDATE dbo.T … FROM dbo.T t JOIN …` hedef adı FROM'daki takma adlı tabloyla aynı sayılmıyor, kartezyen çarpım deniyordu.
- `UPDATE … FROM OPENJSON(@json)` (yalnız parametre alan tablo fonksiyonu) kartezyen sayılıyordu.
- Geçici tablo/tablo değişkeni üzerinde WHERE'siz UPDATE/DELETE yüksek risk sayılıyordu; artık bilgi. WideWorldImporters'ta yüksek riskli bulgu 40 → 9.

**MCP:** `duzeltilmis_sql`, `proje_tara` (isteğe bağlı Markdown rapor), `tablo_etkisi`; `riskleri_listele` öneriyi ve puanı da yazar.

**Testler:** 33 (önceden 27): 12 kuralın bulmalı/bulmamalı örnekleri, `turler.test.mjs` (şema türü), `duzeltme.test.mjs` (18 öneri uygulanır, bulgu kalkar), gerçek MCP çağrısıyla proje taraması ve dolaylı etki.

## 0.3.1 · 2 Aralık 2026

SQL bağlantısı olmadan uçtan uca deneme: Microsoft Learn'deki iki `sp_executesql` örneği ve depo işine uygun yazılmış bir günlük sevkiyat raporu yordamı (`tests/ornek-depo-rapor-yordami.sql`: dinamik SQL, INSERT…EXEC, geçici tablolar, MERGE, OUTPUT INTO).

- **`INSERT INTO #t … EXEC sp_executesql @sabitMetin` / `EXEC('…')` okunuyor.** Önceden bilinmeyen bir yordam sayılıyor, geçici tablonun hangi tablodan dolduğu kayboluyordu. Artık metindeki SELECT kaynak olur, sütun kökeni geçici tablodan asıl tabloya kadar izlenir; listede "dinamik SQL metninden" yazar.
- **Yanlış alarm:** SQL Server'da `CAST(tarihsaat AS date) = @Tarih` (ve `CONVERT(date, …)`) dizin aramasını bozmaz; "dizin kullanılamaz" bulgusu artık çıkmıyor. Diğer dönüşümler ve diğer diyalektler için kural aynı.
- Denemenin yakaladığı gerçek riskler: süzülmüş kaynaklı MERGE'ün diğer günlerin özetini silmesi (`WHEN NOT MATCHED BY SOURCE THEN DELETE`) ve `WHERE m.Aktif = 1`'in LEFT JOIN'i INNER'a çevirmesi.

## 0.3.0 · 2 Aralık 2026

Üç aşamalı genişletme: bilinen eksikler kapatıldı, günlük raporlama/ETL'de sık yazılan 65 yapıyla kullanım taraması yapıldı, sonra 395 gerçek iş SQL dosyasıyla (Microsoft WideWorldImporters ve AdventureWorks, PostgreSQL pagila, MySQL sakila, Oracle örnek şemaları, Google bigquery-utils; 7.336 ifade) sınandı. Gerçek dosyalarda "okunamayan parça" bildirimi **~925'ten 63'e** indi; kalan 63'ün hepsi gerçekten okunamaz (değişkenle kurulan dinamik SQL, `<tablo>` gibi şablon yer tutucuları) ya da kaynaktaki gerçek bir hatadır (`FROM FROM`). Çökme 0.

**Artık okunanlar**
- **Sabit dinamik SQL:** `EXEC('…')`, `EXEC sp_executesql N'…'`, `EXECUTE IMMEDIATE '…'` ve önce sabit metinle doldurulan değişken (`DECLARE @s = N'…'; EXEC(@s)`). İçteki ifadeler listede "dinamik SQL metninden" etiketiyle görünür. Metin değişkenle birleştiriliyorsa eskisi gibi "dinamik SQL" bildirilir.
- **PostgreSQL `$$` gövdesi** (LANGUAGE sql / plpgsql) ve `DO $$ … $$` blokları; PL/pgSQL `SELECT … INTO değişken` tablo sanılmaz.
- **İmleç ve döngüler:** T-SQL `DECLARE c CURSOR … FOR SELECT`, Oracle `CURSOR c IS SELECT`, PL/SQL `FOR r IN (SELECT …) LOOP` (döngü değişkeni `r.tutar` çözülemedi sayılmaz), `FORALL`, `BULK COLLECT INTO`.
- **PIVOT / UNPIVOT çıktı sütunları ve kökeni:** `IN` listesindeki her değer bir sütun olur, kökeni toplanan sütun + `FOR` sütunudur (T-SQL, Oracle, BigQuery). Dinamik pivot (`IN (ANY)`, `IN (SELECT …)`) bildirilir.
- **Oracle `INSERT ALL / FIRST`** her `INTO` için ayrı INSERT; `sira.NEXTVAL`, `LEVEL`/`ROWID` sözde sütunları, `ORDER SIBLINGS BY`, `AS OF TIMESTAMP`, `LISTAGG … ON OVERFLOW`.
- **T-SQL:** `OUTPUT … INTO kayıt_tablosu` haritada ikinci hedef; `INSERT … EXEC yordam`; `NEXT VALUE FOR`; `FOR SYSTEM_TIME AS OF`; `WITH EXECUTE AS OWNER` ve parantezsiz parametreli yordam başlıkları; `BEGIN ATOMIC WITH (…)`; `SET kolon.modify(…)`, `@xml.value(…)`; `CONTAINSTABLE/FREETEXTTABLE(tablo, …)` tablo okuması; `c.Konum.Lat` (geography özelliği); MERGE `SET x += y`; tablo değişkeni şeması (`DECLARE @t TABLE (…)`).
- **PostgreSQL:** CTE içinde DML (`WITH silinen AS (DELETE … RETURNING *) INSERT …`), JSONB işleçleri (`?`, `?|`, `#>>`, `@>`), `WITH ORDINALITY`, `COPY (SELECT …) TO`, `OPERATOR(pg_catalog.||)`, adlı bağımsız değişken (`p := 'x'`).
- **MySQL:** `UPDATE a JOIN b … SET`, `@rn := @rn + 1`, `_utf8'metin'`, tetikleyicide `NEW.`/`OLD.`, yordam değişkenleri.
- **BigQuery:** `ARRAY(SELECT AS STRUCT …)`, `WITH OFFSET`, `CREATE TABLE … PARTITION BY … AS`, seçim listesinin sonundaki virgül (`SELECT a, b, FROM`), `ARRAY_AGG(x IGNORE NULLS ORDER BY … LIMIT n)`, `ANY_VALUE(x HAVING MAX y)`, `DECLARE` betik değişkenleri ve geçici işlev parametreleri.
- SSDT'nin kaydettiği **BOM'lu dosyalar** (ilk sözcük `CREATE` tanınmıyordu) ve uzun `0x…` ikili sabitler.

**Yanlış uyarılar giderildi**
- Aynı tabloya art arda iki UPDATE: ilk UPDATE'in değiştirdiği 2 sütun tablonun tamamı sanılıyor, sonraki WHERE sütunları "çözülemedi" çıkıyordu (WideWorldImporters'ta 120+ yanlış bildirim).
- `ALTER TABLE … WITH CHECK ADD` ve `CREATE INDEX … WITH (…)` sonraki satırdaki `WITH`'i CTE sanıp ifadeyi bölüyordu.
- CTE'ye UPDATE (`WITH x AS (… WHERE …) UPDATE x SET …`) "WHERE'siz UPDATE" sayılıyordu.

**Yeni risk kuralı:** `MERGE … WHEN NOT MATCHED BY SOURCE THEN DELETE` — kaynakta olmayan her hedef satırı silinir. Kaynak WHERE ile süzülmüşse **yüksek** (süzgeç dışındaki satırlar da gider), değilse orta risk; `AND koşul` eklenmişse bulgu yok.

**Testler:** 26 test (önceden 16). Yeni: `tests/kullanim.test.mjs` (65 yaygın yapı, özetleri sabit), `tests/gercek.test.mjs` (gerçek dosyalardan çıkan kalıpların kısa yeniden yazımı), 0.3.0 kapsam testleri. TPC-DS 103/103 yine sorunsuz.

## 0.2.0 · 2 Aralık 2026

Gerçek ve karmaşık sorgularla zorlama testi: Apache Spark deposundaki 103 TPC-DS kıyaslama sorgusunun hepsi (en uzunu 120 satır, 13 tablo, 2 CTE) çökme ve ayrıştırma uyarısı olmadan okundu. İki eksik bulundu ve düzeltildi:

- **MERGE okunuyor.** Önceden "okunmadı" diye atlanıyordu; ETL betiklerinde en sık görülen T-SQL yapılarından biri. Artık hedef, `USING` kaynağı, `ON` koşulu, `WHEN … AND` koşulları ve `UPDATE SET` / `INSERT (…) VALUES (…)` sütunları haritada; özet hangi işlemlerin yapıldığını yazar (UPDATE / INSERT / DELETE). T-SQL, Oracle (`UPDATE … DELETE WHERE`), PostgreSQL ve BigQuery biçimleri sınandı.
- **Şemasız çok tablolu sorguda harita şişmiyor.** Tablo adı yazılmamış bir sütun önceden her aday tabloya ekleniyordu (q64'te 13 tablonun her biri ~29 sütun görünüyordu). Sütun adı tablonun baş harfleriyle başlıyorsa (`ss_` → `store_sales`, `d_` → `date_dim`) yalnız o tabloya **tahmini** bağlanır; uymayan sütun eskisi gibi tüm adaylarda kalır. Risk notu kaç sütunun tahmin edildiğini söyler; Sütun kökeni sekmesi "tahmini" yazar.

## 0.1.0 · Kasım 2026 (ilk sürüm)

- Hataya dayanıklı SQL okuyucu: SELECT, WITH (özyinelemeli dahil), alt sorgular, tüm JOIN türleri, APPLY/LATERAL, UNION/INTERSECT/EXCEPT, pencere fonksiyonları; INSERT … SELECT, CREATE VIEW, CREATE TABLE AS, SELECT INTO, UPDATE ve DELETE hedefleri. Altı diyalekt ve diyalekt tahmini.
- Harita (katmanlı SVG ve liste görünümü), ayrıntı paneli, SQL'de satır vurgusu.
- İki yönlü sütun kökeni; geçici tablolar ifadeler arasında bağlanır; isteğe bağlı şema.
- 23 risk kuralı, her biri bulmalı/bulmamalı örnekleriyle test edildi.
- Markdown belge ve SVG harita indirme, TR/EN arayüz, koyu tema, Web Worker.
- MCP: `sorgu_haritasi`, `sutun_kokeni`, `riskleri_listele`, `belge_kaydet`.
- Testler: 43 sorguluk diyalekt seti (tablo, sütun ve 30 köken beklentisi), 1000 bozuk sorguda çökme yok, 2.000 satırlık betik ~120 ms, HTML/betik kaçışlama.
