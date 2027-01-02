# Sürüm notları

## 0.16.2 · 2 Ocak 2027

**Rakip araçların kendi sınama dosyaları ve hiç bakmadığımız depolarla sınandı, çıkan eksikler giderildi.**

- **Yordamda `= NULL` söylenir.** `IF @a = NULL`, `ELSIF v <> NULL THEN`, `WHILE x != NULL` hiç doğru olmaz ve o dal hiç çalışmaz. Artık SQL Server, PostgreSQL, MySQL, Oracle ve ötekilerde uyarı çıkar, `IS NULL` önerilir. Oracle'da `= ''` de böyledir.
- **Power BI kullanım kararı raporun gerçekten bağlı olduğu modele göre.** Rapor klasörünün adı modelden farklıysa bağlantı `definition.pbir` dosyasından okunur. Önceden, birden çok modelli klasörde yalnız böyle bir raporda kullanılan ölçüye "kullanılmıyor" denebiliyordu. Aynı modele bağlı raporlar ayrı ayrı okunur; yer imi, rapor düzeyi ölçü ve Copilot yanıtı da kullanım sayılır. Aynı klasördeki `Satis.pbix` ile `Satis.pbit` ayrı modellerdir. Sonuç artık Measure Sieve ile aynıdır.
- **Lehçe daha doğru tahmin edilir.** Cevabı bilinen 374 sorguda doğru tahmin 189'dan 330'a çıktı; BigQuery'nin ve Snowflake'in tam tablo adları tanınıyor.
- **Daha az yersiz uyarı.** `NOT IN` alt sorgusunda sütun zaten karşılaştırılıyorsa (`WHERE id > 0`) NULL uyarısı çıkmaz; `<> ALL` ise artık denetlenir. Aynı betikte silinip başka sütunlarla yeniden kurulan tablo doğru okunur. Tek satırlık CTE'den okuyan alt sorguyla virgüllü join çarpım sayılmaz. dbt makrosunun ürettiği sütunlar sayılmaz.
- **Yapıştırılan şema.** Çift tırnaklı sütun adları MySQL, BigQuery ve Databricks'te de okunur.

- **English.** We ran Query Map on other tools' own test files and on repositories we had not seen before, and fixed what came up. `IF @a = NULL` and similar conditions in procedures are now reported in every dialect, because that branch never runs. In Power BI projects a report is matched to its model through `definition.pbir` instead of the folder name, each report is read on its own, and bookmarks, report-level measures and Copilot answers count as usage, so the unused list now matches Measure Sieve. Dialect detection is right for 330 of 374 queries with a known answer, up from 189. A `NOT IN` subquery that already compares its column no longer gets a NULL warning, `<> ALL` is now checked, and a table that a script drops and creates again with other columns is read correctly.

## 0.16.1 · 2 Ocak 2027

**VS Code eklentisi büyük dosyada ve büyük klasörde sınandı, bulunan eksikler giderildi.**

- **Büyük klasör taranır.** VS Code'da ve komut satırında sınır 2.000 dosyadan 20.000'e çıktı; önceden tarama açıklama yapmadan duruyordu. Tarama artık arka planda yürür, kaçıncı dosyada olduğunu yazar ve iptal edilebilir. Sınır yine aşılırsa dosya sayısı ve ne yapılacağı söylenir. Web uygulamasında sınır 2.000 dosyadır.
- **Dosya açılınca bir kez denetlenir.** Aynı dosya açılışta iki kez hesaplanıyordu; 41 bin satırlık bir betikte puan ikinci hesabı bekliyordu. Açık dosyaya dönünce yeniden hesaplanmaz. Uzun süren denetimde durum çubuğunda "denetleniyor" yazar.
- **2–10 MB dosyalar da denetlenir.** Açınca ve kaydedince; yazarken denetlenmediği durum çubuğunda yazar. 10 MB üstü dosyada denetim yapılmadığı açıkça söylenir, bulgusuz dosya temiz sanılmaz.
- **Veri yükleme betiğinde liste okunur kaldı.** Aynı tabloya sütun adı yazılmamış `INSERT`'ler tek bulguda toplanır, öteki satırlar yanında yazar (Northwind betiğinde 2.374 bulgu 27'ye indi). Yüksek önemdeki bulgular toplanmaz.
- **Üç yersiz "yüksek" uyarı düştü.** Sistem görünümünden adıyla seçilen sayaç satırı bilgi notudur. Aynı tablonun sabitle süzülüp ikinci kez eklenmesi (toplam satırı) ve aynı betikte `GROUP BY` ile doldurulmuş tabloyla birleşim orta önemdedir. Unutulmuş join koşulu yine yüksektir.
- **Power BI okuyucusu güncel.** Ortak okuyucu Measure Sieve 1.12.0 ile aynıdır; klasör taramasındaki ölçü ve rapor uyarıları oradaki yeni kuralları da içerir.

- **English.** The VS Code extension and the command line now scan up to 20,000 files (2,000 before, where the scan stopped without an explanation). The scan runs in the background, shows progress and can be cancelled. A file is checked once when it opens instead of twice, and not again when you return to its tab. Files of 2–10 MB are checked on open and save; over 10 MB the extension says that the file was not checked. Repeated `INSERT` statements without a column list are grouped into one note per table. Three needless high warnings are lower: a counter row picked by name from a system view, a table joined to itself with only a constant filter, and a join to a table that the same script fills with `GROUP BY`. The shared Power BI reader matches Measure Sieve 1.12.0.

## 0.16.0 · 1 Ocak 2027

**Uyarının önemi artık sonuca etkisine göre. Her kuralın örnekli sayfası var. VS Code eklentisi günlük kullanıma hazırlandı.**

- **Yüksek ve orta, yanlış sonuç demektir.** Yavaşlık uyarıları (sütun üzerinde işlev, join'de `OR`) bilgi notudur; şemada o sütunla başlayan bir dizin varsa orta olur. Okunmayan CTE ve LEFT JOIN de sonucu değiştirmediği için bilgi notudur.
- **Dizinler okunur.** `CREATE INDEX`, tablo içindeki `INDEX` / `KEY` ve `LOWER(ad)` gibi ifade dizinleri şemadan öğrenilir. Uygulamadaki hazır şema sorgusu SQL Server, PostgreSQL, MySQL, Oracle ve SQLite'ta dizini de getirir.
- **"Böyle bir sütun yok" uyarısı yazım hatasını arar.** Klasörden toplanan şema eksik olabilir: tabloda yakın adlı bir sütun varsa uyarı çıkar ve adı önerilir, yoksa bilgi notudur. Şemayı siz verdiyseniz uyarı olarak kalır.
- **Yersiz yüksek uyarılar kapatıldı.** Tablonun kendi kimliğiyle yapılan join'e "çift sayım" denmez; tek satırlık geçici tabloyla çarpım, `UPDATE … FROM` adımı, ClickHouse `TTL … DELETE` ve dbt şablonundaki değer de uyarı üretmez. dbt projesinde şablona özel susturmalar klasör taramasında çalışmıyordu; çalışıyor.
- **İş hayatındaki hatalar.** Yedi yeni kural: UNION kolunda ya da INSERT'te karışan sütun sırası, aynı hesabı yapan iki sütun (kopyalanıp değiştirilmemiş koşul), unutulan `rn = 1`, `PARTITION BY` yazılmamış numara, LIKE yerine eşittir, alt sorguda dıştaki tablonun sütunu. Uzun WHERE'de parantezsiz OR, CASE içindeki çelişki, kopya WHEN dalı ve `i.id = id` diye bağlanmayan alt sorgu da söyleniyor. Hiç bakılmamış 110 karmaşık sorguya yerleştirilen 572 hatanın 395'i bulunuyor; 0.15.0'da 236'ydı.
- **Zor sorgularda sınandı.** 51 depodan en az 100 satırlık, 8+ join'li 140 gerçek sorguda uyarılar, köken ve yakalama ölçüldü. Join'in iki yanına aynı tablo yazılması artık uzun sorguda da bulunuyor (195 denemede 129 yerine 193). PostgreSQL'de `WITH … UPDATE … RETURNING` adımları birbirine bağlanıyor, sütun kökeni kopmuyor. Oracle'da `&degisken` satırından sonra virgülsüz gelen sütun okunuyor; önceden sorgunun kalanı kayboluyordu.
- **Kural sayfaları.** [Kurallar](https://sorgu-haritasi.ysfdurak.com/kurallar): 116 kuralın her birinde neden, uyarı çıkan ve çıkmayan yazım, öneri. Web'deki karttan, VS Code'daki kural adından ve GitHub taramasından açılır.
- **VS Code.** Altı çizilen yer artık satırın tamamı değil, hatalı parçadır. Ctrl+. menüsünde önce düzeltme gelir; kuralı çalışma alanında kapatma ve yersiz uyarı bildirme eklendi (bildirime sorgunuz yazılmaz). Örnek sorgu, başlangıç rehberi ve `queryMap.minSeverity` ayarı yeni. Bozuk ayar dosyası ve bulunamayan şema dosyası artık söylenir. Tarama raporu okunur biçimde açılır. Büyük dosyada bekleme kendiliğinden uzar.

- **English.** Severity now follows the effect on the result: high and medium mean a wrong or probably wrong result. Speed warnings are notes, and become medium only when your schema has an index that starts with that column. Indexes are read from `CREATE INDEX`, inline `INDEX` / `KEY` and expression indexes, and the ready schema query returns them for SQL Server, PostgreSQL, MySQL, Oracle and SQLite. A missing column is a warning when a similar name exists in the table, otherwise a note, unless you gave the schema yourself. Several needless high warnings are gone, including double counting on joins by a table's own id. Seven new rules catch everyday mistakes: swapped columns in a UNION branch or INSERT, two columns with the same copied calculation, a forgotten `rn = 1`, a row number without `PARTITION BY`, `=` instead of LIKE, and a subquery that selects the outer table's column. An OR without parentheses in a long WHERE is now reported too. Of 572 such mistakes planted in 110 complex queries from repositories we had not looked at, 395 are found (236 in 0.15.0). We also tested 140 real statements with at least 100 lines and 8 joins from 51 repositories: a join that compares a table with itself is now found in 193 of 195 planted cases (129 before), `WITH … UPDATE … RETURNING` steps in PostgreSQL keep their lineage, and Oracle queries with a `&variable` line in the select list are read to the end. Every rule has a page with an example that triggers it and one that does not: [Rules](https://sorgu-haritasi.ysfdurak.com/rules). In VS Code the underline covers the faulty part instead of the whole line, fixes come first in the Ctrl+. menu, and you can turn a rule off for the workspace or report a false warning without sending your query. New: a sample query, a short walkthrough and `queryMap.minSeverity`. Broken settings files and missing schema files are now reported.

## 0.15.0 · 1 Ocak 2027

**Klasör taramasında gereksiz uyarı yarıya indi, tarama hızlandı, hangi tablonun neyi beslediği tek tabloda görünüyor.**

- **Tekrarlanan uyarı bir kez sayılır.** Aynı sütundaki aynı uyarı dosyada kırk yerde çıkıyorsa tek satırdır; öteki satırlar altında yazar. Yüksek önemdeki bulgular birleştirilmez. Kalite kapısı, Excel ve komut satırı da böyle sayar.
- **Dosyanın işine bakılır.** Geçiş (migration) klasöründe yavaşlık ve "böyle bir sütun yok" uyarısı, test ve örnek veri klasöründe WHERE'siz silme ve kilit uyarıları bilgi notuna iner. Ayar dosyasında önemi yazılmış kural değişmez.
- **Şema daha doğru.** `ALTER TABLE … ADD` ile başka dosyada eklenen sütunlar tanınır. Aynı tablo iki yerde ayrı kurulmuşsa sütunları birleştirilir. Karışık klasörde MySQL ve PostgreSQL dosyaları kendi lehçesiyle okunur. Snowflake dosyaları artık PostgreSQL sanılmaz.
- **Tablo matrisi.** "Tablolar ve etki" sekmesinde Matris: satırdaki tablo sütundakini besler. Ada ya da klasöre göre süzülür; kutuya basınca bağı kuran dosyalar açılır.
- **Hız.** Aynı şema her dosyada yeniden okunmuyor: 522 dosyalık gerçek bir klasör 31 saniye yerine 10 saniyede bitiyor.
- **Üç yeni kural.** PostgreSQL'de iç içe `BEGIN`, silinen sütun, kapatılıp geri açılmayan tetikleyici (SQL Server'da da). Kapanmayan işlem ve türe eklenen kısıt artık PostgreSQL'de de söylenir; `SET NOT NULL` yalnız o sütun doğrulandıysa susar. Toplam 109 SQL kuralı.

- **English.** Folder scans give about half as many needless warnings. The same warning on the same column is counted once per file, with the other lines listed under it; high findings are never merged. In migration folders slow-query and missing-column warnings, and in test or seed folders full-table deletes and lock warnings, become notes unless your settings file sets their level. Columns added by `ALTER TABLE … ADD` in another file are known, two different definitions of one table are merged, and mixed folders are read file by file in their own dialect. New matrix view in "Tables and impact" shows which table feeds which, with search and folder filters. A real folder of 522 files now takes 10 seconds instead of 31. Three new rules: nested `BEGIN` in PostgreSQL, dropped columns, and triggers switched off and not back on. 109 SQL rules in total.

## 0.14.0 · 1 Ocak 2027

**Sorgu solda, bulgular sağda; düzeltme önerisi iki katına çıktı, gereksiz uyarı azaldı. Altı aracın kendi dosyalarıyla sınandı, çıkan eksikler kapatıldı.**

- **Yeni ekran düzeni.** Geniş ekranda sorgu ile sonuç yan yana durur, bulguyu okurken satırını görmek için kaydırmak gerekmez. Yapıştırılan sorgu düğmeye basmadan okunur; sorun varsa önce bulgular açılır. Biraz taşan harita ekrana sığdırılır.
- **Daha çok düzeltme.** Bulguların yaklaşık %28'i hazır düzeltmeyle gelir (önceden %13). Her öneri yeniden okunur; sorguyu bozan ya da yeni bulgu doğuran öneri gösterilmez.
- **Daha az gereksiz uyarı.** Hiç bakılmamış 83 depodaki 1.775 dosyada yüksek ve orta uyarı 563'ten 365'e indi; o uyarılar okunup yersiz çıkan kalıplar da kapatıldı. Yüksek ya da orta bulgu varken bilgi notları katlı durur. MySQL dosyası artık e-posta adresleri yüzünden T-SQL sanılmaz.
- **Dört yeni T-SQL kuralı.** `WITH LOG` yazılmamış yüksek düzeyli `RAISERROR`, `GO` unutulduğu için yordamın içinde kalan `GRANT`, `AUTO_SHRINK` / `AUTO_CLOSE` / `PAGE_VERIFY NONE` ve aynı sütunlara iki kez kurulan dizin.
- **Ekip kuralları (isteğe bağlı).** Hız, tasarım, ad ve biçim için 106 kural daha; çoğu başka araçlarda bulunan alışkanlık kurallarıdır. Hata sayılmaz, puana girmez, kapalı gelir. Kural ayarlarından, ayar dosyasında `"ek"`, komut satırında `--ek`, VS Code'da `queryMap.teamRules` ile açılır; uygun olanları tek tıkla düzeltilir.
- **PostgreSQL geçiş betikleri.** Tabloyu kilitleyen `CREATE INDEX`, `ALTER … TYPE`, doğrulanarak eklenen kısıt ve benzerleri, işlem içinde `CONCURRENTLY`, yeniden adlandırma, `DROP … CASCADE` ve 63 baytı aşan ad. Aynı betikte kurulan tabloda söylenmez.
- **İki genel kural daha.** `UPDATE`'te iki kez atanan sütun ve `sp_` ile başlayan yordam. Kendisiyle karşılaştırılan sütun ve hep doğru koşul (`OR 1 = 1`) artık bütün lehçelerde bulunur. Toplam 106 SQL kuralı.
- **Boru yazımı** (`FROM t |> WHERE … |> AGGREGATE …`) BigQuery ve Databricks'te okunur; harita ve sütun kökeni çıkar.
- `SEMI` ve `ANTI JOIN`, tek değer olarak kullanılan satır (`row_to_json(t)`), `USING (id) AS j`, çok tablolu `DELETE` ve elliye yakın yazım daha okunur.
- **Belgede Mermaid haritası.** GitHub ve Notion'da çizim olarak açılır. Tablo kuran betiklerin bulguları da artık belgeye yazılır; önceden sayılıyor ama listelenmiyordu.
- **Düzeltme: `YEAR(bitis) = 9999` önerisi sorguyu bozmuyor.** `< '10000-01-01'` yazılıyordu; böyle bir tarih olmadığı için SQL Server hata verir. Artık yalnız `>= '9999-01-01'` önerilir. `BETWEEN … AND '9999-12-31'` ve `smalldatetime` sütununda 2079 için de aynı.
- Sınav sonuçları ve sınırları: `docs/DESTEK_MATRISI.md`.

- **English.** Query on the left, findings on the right on wide screens. A pasted query is read without pressing a button, and findings open first when there are any. About 28% of findings now come with a ready fix (13% before); a fix that breaks the query or adds a finding is not shown. On 83 repositories we had not looked at (1,775 files), high and medium warnings fell from 563 to 365, and the needless patterns we then read in them were closed too. Info notes are folded while there is a high or medium finding. Four new T-SQL rules: `RAISERROR` at a high level without `WITH LOG`, `GRANT` left inside a procedure, `AUTO_SHRINK` and similar database options, and the same index built twice. Team rules are new and off by default: 106 optional rules for speed, design, naming and layout, turned on in the rule settings, with `"ek"` in the settings file, `--ek` on the command line or `queryMap.teamRules` in VS Code. New PostgreSQL migration rules cover locking changes, `CONCURRENTLY` inside a transaction, renames, `DROP … CASCADE` and names over 63 bytes. Two more rules: a column assigned twice in `UPDATE`, and procedures named `sp_`. 106 SQL rules in total. Pipe syntax is read for BigQuery and Databricks, as are `SEMI` and `ANTI JOIN`, whole-row values, multi-table `DELETE` and about fifty other forms. The exported document has a Mermaid map and lists findings of table-creating scripts. The "safe" suggestion for `YEAR(end_date) = 9999` no longer writes the non-existent date 10000-01-01.

## 0.13.2 · 1 Ocak 2027

**Sütunun nereden geldiği daha doğru. Köken çıkaran üç açık kaynak aracın kendi sınavları ilk kez koşuldu; çıkan hatalar kapatıldı.**

- **`UNION ALL BY NAME`** (Snowflake, BigQuery `CORRESPONDING`): sütunlar ada göre eşlenir. Önceden sıraya göre eşleniyor ve köken uyarısız yanlış çıkıyordu. BigQuery'de `ON (…)` listesi ve `INNER` hangi sütunların döneceğini belirler.
- **Dosya ve tablo taşıma haritada.** `COPY`, `BULK INSERT`, `UNLOAD`, `COPY INTO @aşama`, `ALTER TABLE … RENAME / SWAP / SWITCH / EXCHANGE` ve `RENAME TABLE` artık kaynak ile hedefi bağlar; yeniden adlandırılan tabloda zincir kopmaz.
- **`SET a = DEFAULT`** sütun sayılmaz. **`SELECT … INTO … UNION`** hedefi bulunur. **`INSERT ALL`** her hedefin sütununu ve `WHEN` koşulundaki tabloyu gösterir; koşulu olan join'e "koşulsuz" denmez.
- Spark'ta `AS` yazılmamış `WITH`, `{'a': sütun}`, `EXCEPT (yapı.alan)`, Trino ve DuckDB'de `x -> …`, Redshift `#geçici`, aynı adlı iç içe CTE okunur.
- **İki kural.** Tablo sütununda uzunluğu yazılmamış `varchar` (tek karakter tutar) ve aynı işlemde iki veritabanına yazma. Toplam 95 SQL kuralı.
- Power BI tarafı Measure Sieve 1.10.0 ile aynı. Veri gösteren görseli olmayan dosya (birçok raporun bağlandığı ortak model) rapor yok sayılır, ölçülerine "kullanılmıyor" denmez.

- **English.** Column lineage is more accurate. We ran the test suites of three open-source lineage tools for the first time and fixed what they showed. `UNION ALL BY NAME` and `CORRESPONDING` now match columns by name; before, they were matched by position without a warning. File loads and unloads, table renames, swaps and partition switches now link source and target. `SET a = DEFAULT`, `SELECT … INTO … UNION`, `INSERT ALL`, struct `EXCEPT`, object literals, lambdas and nested CTEs with the same name are read correctly. Two new rules: a `varchar` column without a length, and one transaction writing to two databases.

## 0.13.1 · 1 Ocak 2027

**Power BI tarafı Measure Sieve 1.9.0 ile eşitlendi.**

- **Görselden tabloya zincirde yıl uyarısı.** Görselin sayfası ya da raporu süzgeç bölmesinde eski bir yıla sabitlenmişse görselin yanında yazar. Sayı doğru formülle geçen yılı gösteriyor olabilir.
- **Değişen kaynak adresi** yalnız web adresinde değil, dosya, klasör ve OData kaynağında da bulunur.

T-SQL kuralları, SSMS paneli ve VS Code eklentisi 0.13.0 ile aynıdır.

- **English.** The Power BI part now matches Measure Sieve 1.9.0. In the chain from a visual to its tables you now see when the page or report filter is held to a past year: the formula can be right and still show last year. Changing source addresses are also found for files, folders and OData. T-SQL rules, the SSMS panel and the VS Code extension are the same as in 0.13.0.

## 0.13.0 · 31 Aralık 2026

**SSMS'in içinde panel.** Bulgular, harita ve sütunların kaynağı sorgunun yanında durur, yazmayı bırakınca kendiliğinden yenilenir. Kaydetmek ya da tarayıcıya geçmek gerekmez.

- **Liste düzeni.** Her bulgu tek satır; önem, ad ya da satıra göre sıralanır, düzeyler gizlenebilir. Seçilenin ayrıntısı ayrı yerde açılır, liste kaymaz. Ok tuşlarıyla gezilir; düzeltince sıradakine geçer.
- **SQL enjeksiyonunda kaçak kapandı.** Parametre artık `CONCAT`, `UPPER`, ara değişken, `DECLARE @sql … =` ya da `REPLACE` yoluyla çalıştırılan metne ulaşsa da bulunur. Yaygın bir aracın kendi 10 örneğinde 5'ten 9'a çıktı; `QUOTENAME` ile sarılan yine söylenmez.
- **Yaygın bir aracın kendi test dosyalarından dört kural daha.** Hep doğru çıkan `EXISTS (SELECT COUNT(*) …)`, geçici tabloda adlı kısıt (aynı anda ikinci oturum hata alır), etkisi olmayan yazım (`SET @x = @x`, `NOT NOT`), zayıf özet (`MD5`, `SHA1`). Koda yazılmış parola değişkende de aranır.
- **16 yeni T-SQL kuralı (bu sürümle toplam 94).** Yordam çağrısında eksik, fazla ya da yanlış parametre, tanımsız ya da açılmamış imleç, varsayılansız zorunlu sütun, kaldırılmış yazım, kullanılmayan değişken, başkasının işlemini geri alma, anahtarsız tablo ve ötekiler.
- **Gereksiz uyarılar azaldı.** 425 açık kaynak depo tarandı, 400 uyarı tek tek okundu. Orta ve yüksek uyarılarda gereksiz olanların payı, hiç bakılmamış dosyalarda %45'ten %13'e indi (son ölçüm: 95 depo, 40 örnek). Boşaltıp yeniden doldurma, `TOP (0)`, süzgeç olarak yazılan `INNER JOIN`, sistem görünümleri ve benzerleri artık söylenmez ya da bilgi düzeyindedir.
- **İki şemada aynı adlı tablo.** `satis.Siparis` ile `arsiv.Siparis` takma ad verilmeden birleştirilince sütun yanlış tabloya bağlanıyor, sağlam sorguya "yüksek" uyarı çıkıyordu. Sütun açıklamaları da artık karışmaz.
- **Son seçtiğin dosya açılır.** Büyük dosya okunurken başka dosya seçilirse eskisi geç gelip ekranı ezmez.
- **`TOP (SELECT …)` okunur.** Eskiden aynı ifadedeki CTE'lere yanlışlıkla "kullanılmıyor" deniyordu.
- **GitHub eylemi.** `uses: ysfdurak/sorgu-haritasi@v0.13.0` bulguyu PR'da satırın yanında gösterir. Alt klasör taranınca satır notunun yanlış dosyayı göstermesi düzeltildi. SARIF çıktısı eklendi.
- **Görselden tabloya zincir.** Power BI görselindeki sayının geçtiği ölçü, görünüm ve tablolar tek ekranda.
- Neyimiz eksik: [kural karşılaştırması](docs/KURAL_KARSILASTIRMASI.md).

SSMS 21 ve 22: `sorgu-haritasi-0.13.0-ssms-panel.zip` içindeki `.vsix`. SSMS 18, 19, 20: aynı zip'teki klasörde `kur.ps1`. SSMS 18 ve 22'de denendi; 19, 20 ve 21'de henüz denenmedi. Microsoft üçüncü taraf SSMS eklentilerini desteklemez ama engellemez.

- **English.** A panel inside SSMS shows findings, the query map and column sources next to your query and refreshes when you stop typing; no saving, no browser. Findings are one line each, sortable, with details in a separate area. 16 new T-SQL rules (90 in total), including wrong or missing procedure parameters, undeclared or unopened cursors, required columns without a default and removed syntax. Fewer unhelpful warnings: we scanned 425 open-source repositories and read 400 warnings one by one, and on files we had never looked at the share of unhelpful medium and high warnings fell from 45% to 13% (last check: 95 repositories, 40 samples). `TOP (SELECT …)` is now read. New GitHub Action (`ysfdurak/sorgu-haritasi@v0.13.0`) and SARIF output. Package: `sorgu-haritasi-0.13.0-ssms-panel.zip` (`.vsix` for SSMS 21/22, folder with `kur.ps1` for 18-20). Tested in SSMS 18 and 22.

## 0.12.0 · 30 Aralık 2026

**SQL Server Management Studio (SSMS) menüsünden çalışır.** Sorguyu kaydedin, Tools menüsünden "Sorgu Haritası"nı seçin: bulgular Output penceresinde satır numarasıyla çıkar, çift tıklayınca o satıra gider. Haritayı tarayıcıda açan ikinci komut isteğe bağlıdır.

- SSMS'e eklenti kurulmaz, yönetici yetkisi gerekmez. Paketi (`sorgu-haritasi-0.12.0-ssms.zip`) açın, `KURULUM.html` sayfasındaki değerleri Tools → External Tools penceresine yapıştırın.
- Veritabanına bağlanmaz, internete çıkmaz. Açılan harita sayfası da ağa kapalıdır. İsteğe bağlı şema dosyası (`sema.csv`) verilirse `SELECT *` ve tür uyarıları da çalışır.
- SSMS 18'de denendi. Aynı menü yeni sürümlerde de var ama SSMS 21 ve 22'de henüz denenmedi. Kaydedilmemiş değişiklikler okunmaz.
- Web, komut satırı ve MCP: SSMS'in "Unicode" (UTF-16) kaydettiği `.sql` dosyaları artık doğru okunur.

- **English.** Runs from the SQL Server Management Studio (SSMS) menu: save the query, choose Tools → Query Map, and findings appear in the Output window with line numbers (double-click to jump). A second, optional command opens the map in your browser. Nothing is installed into SSMS and no administrator rights are needed: unzip the package and follow `KURULUM.html` (it has an English view). It does not connect to your database or the internet. Tested in SSMS 18; not yet tested in SSMS 21 and 22. `.sql` files saved as Unicode (UTF-16) are now read correctly everywhere.

## 0.11.0 · 30 Aralık 2026

**"Yüksek" artık yalnız hata olduğu sorgudan anlaşılan yerde çıkar.** Açık kaynak kodda 240 yüksek uyarıyı tek tek okuduk: %14'ü yanlış alarm, %81'i doğru ama zararsızdı. Kurallar buna göre düzeltildi ve hiç kullanılmamış depolarda yeniden denendi. 7.752 dosyalık son grupta yüksek uyarı sayısı 1.844'ten 491'e indi. Uyarılar silinmedi, kanıtı sorguda olmayanlar "Orta"ya geçti.

- `LEFT JOIN` sonrası `WHERE` süzgeci: boş satır beklendiği sorgudan belliyse yüksek (o tablonun sütunu `COALESCE` ile dolduruluyor, `FULL JOIN` ile iki liste karşılaştırılıyor, `n.ad IS NULL OR …` yazılmış). Değilse orta.
- `NOT IN (SELECT …)`: sütunun NULL olabildiği şemadan ya da dış birleşimden biliniyorsa yüksek, değilse orta.
- `JOIN sozluk v ON v.sozluk_id = 'L'` gibi tek kayıt alan bağ orta. `ON v.sirket_id = 1` yüksek kalır.
- `WHERE`'siz `UPDATE` ve `DELETE` yüksek kalır.
- "GROUP BY'da yok" yanlış alarmları azaldı: tablo adıyla ve adsız yazılan aynı sütun, coğrafi toplamalar (`ST_UNION`), Oracle'da `SELECT DISTINCT ad … ORDER BY LOWER(ad)`.
- `ON 1 = 0`, alt sorgudan kurulan bağ, `LIMIT 1` ve `TOP 1` alt sorguları "tablolar bağlı değil" uyarısı vermez.
- Artık okunan yazımlar: Oracle `JOIN TO ONE (…)`, `XMLELEMENT("AD", …)`, SQL*Plus kısa komutları; PostgreSQL `SET dizi[2] = NULL` ve `CREATE TABLE a (LIKE b)`.
- Dosya puanları yükselebilir: yüksek uyarısı ortaya inen sorgu daha az puan kaybeder.

- **English.** "High" now means the query itself shows the mistake. We read 240 high warnings in open-source code one by one: 14% were false alarms and 81% were correct but harmless. After the fix, high warnings in 7,752 files from repositories we had never used fell from 1,844 to 491. Nothing was removed for lack of proof: those warnings are now Medium. UPDATE and DELETE without WHERE stay High. Quality scores may go up. Newly read syntax: Oracle `JOIN TO ONE`, `XMLELEMENT("NAME", …)`, PostgreSQL array assignment and `CREATE TABLE a (LIKE b)`.

## 0.10.2 · 30 Aralık 2026

**Yanlış alarmlar ve okunamayan yazımlar düzeltildi.** Mozilla, Fivetran, MIMIC, Dune, Spark ve Microsoft örneklerinin de aralarında olduğu açık kaynak projelerden ve Kaggle'ın resmi SQL derslerinden 38.841 SQL örneği tarandı (8 veritabanı, başlangıçtan ileri düzeye). Bir parçası okunamayan örnek 3.124'ten 632'ye, önemli uyarı (WHERE'siz silme ve güncelleme dışında) 5.079'dan 2.001'e indi.

- "GROUP BY'da yok" uyarısı, gruplanan ifade seçilenle aynıysa çıkmaz: `lower(eposta) AS eposta … GROUP BY lower(eposta)`.
- "Tablolar bağlı değil" uyarısı `UNNEST`, yapı alanı, alt sorguyla kurulan bağ, SQL Server `MATCH` ve MySQL `UPDATE a JOIN b` için çıkmaz. `FROM siparis s, musteri m WHERE s.durum = 'A'` gibi unutulmuş birleştirme yine önemli uyarıdır.
- `USING (id)` sütunu soldaki tablodan sayılır; "LEFT JOIN fiilen INNER" yanlış alarmı düştü.
- Artık okunan yazımlar: BigQuery `r"…"`, `'''…'''` ve `STRUCT<…>(…)`; psql `:'degisken'`; T-SQL `geometry::Method()` ve `$` para değeri; Oracle `PREDICTION` ailesi; dbt'de `post_hook`, `{% set %}…{% endset %}`, CTE listesinden sonra makro ve `{% if is_incremental() %}` dalları.
- dbt değişkeni (`{{ var('yil') }}`) artık NULL sayılmaz; "= NULL hiç doğru olmaz" uyarısı yalnız dosyada NULL yazıyorsa çıkar.
- BigQuery ve Databricks'te yapı alanları ayrı sütundur: `uygulama.ad = 'A' AND uygulama.kanal = 'B'` çelişki sayılmaz.
- Büyük/küçük harfi ayıran veritabanlarında `WHEN 'i'` ile `WHEN 'I'` ayrı daldır. SQL Server ve MySQL'de uyarı sürer.
- `LAST_VALUE(… IGNORE NULLS)` ve tablo değişkeniyle yazılan `EXISTS (SELECT … FROM @liste)` için uyarı verilmez.
- Aynı tablo içeride takma adla yeniden kullanılınca dıştaki sütun doğru tabloya bağlanır.
- Uzun şablon listesi olan dbt dosyası 33 saniye yerine bir saniyenin altında okunur.

- **English.** Fewer false alarms and fewer unread parts, found by scanning 38,841 SQL samples from open-source projects and Kaggle's SQL courses (8 databases, beginner to advanced): samples with an unread part fell from 3,124 to 632, high-severity warnings (excluding UPDATE/DELETE without WHERE) from 5,079 to 2,001. dbt variables are no longer treated as NULL, STRUCT fields are separate columns, CASE labels are case-sensitive where the database is, and LAST_VALUE … IGNORE NULLS is not reported. A dbt file with a long Jinja list that took 33 seconds now takes under a second.

## 0.10.1 · 30 Aralık 2026

**VS Code eklentisi mağazaya hazır, adı "Query Map" oldu.**

- Komutlar ve ayarlar VS Code'un diline göre İngilizce ya da Türkçe görünür. Önceden yalnız Türkçeydi.
- Ayar adları değişti: `sorguHaritasi.dil` → `queryMap.language`, `etkin` → `enabled`, `diyalekt` → `dialect`, `semaDosyasi` → `schemaFile`, `gecikmeMs` → `delay`.
- **Eski .vsix'i kurduysan** önce onu kaldır: `code --uninstall-extension ysfdurak.sorgu-haritasi`. İkisi birden kuruluysa her bulgu iki kez çıkar.
- İngilizce kullanımda yoksay yorumu `-- query-map: ignore kural` olarak yazılır. `-- sorgu-haritasi: yoksay kural` da geçerli kalır.

- **English.** The VS Code extension is now called Query Map; commands and settings follow the VS Code display language. Setting names changed (see above). If you installed an older .vsix, uninstall it first: `code --uninstall-extension ysfdurak.sorgu-haritasi`. The ignore comment can be written as `-- query-map: ignore rule`.

## 0.10.0 · 30 Aralık 2026

**Sekiz yeni kural: sorgu hata vermez ama sonuç yanlıştır.** SQL kuralı sayısı 49 oldu.

- `COUNT(CASE WHEN … THEN 1 ELSE 0 END)` her satırı sayar; 0 da bir değerdir. Düzeltmesiyle birlikte gösterilir.
- Hiçbir satırın sağlayamayacağı koşul: `durum = 'A' AND durum = 'B'`, `t > 100 AND t < 10`.
- Her satırın sağladığı koşul: `durum <> 'A' OR durum <> 'B'`.
- Uçları ters `BETWEEN 100 AND 10`.
- `CASE`'te sıra gelmeyen dal: önce `x > 0`, sonra `x > 100`.
- `SUM(DISTINCT tutar)`: aynı tutardaki iki kayıt bir kez toplanır.
- Dıştaki sorguya bağlanmayan `EXISTS`.
- Ay var, yıl yok: `GROUP BY MONTH(tarih)`. Yıl ya da tarih süzülüyorsa söylenmez.

**Eski raporlarında ne değişir?** Aynı sorgu yeni bulgu gösterebilir, puanı düşebilir. CI'da kalite kapısı kullanıyorsan önce bir kez elle çalıştır; istemediğin kuralı `.sorgu-haritasi.json` ile kapat.

- **Power BI okuyucusu Measure Sieve 1.6.0 ile eşitlendi:** Copilot'un doğrulanmış yanıtlarında kullanılan ölçü kullanılmış sayılır.

- **English.** Eight new rules for queries that run without an error but return wrong results: `COUNT(CASE … ELSE 0 END)` counting every row, conditions that can never or always be true, reversed `BETWEEN`, unreachable `CASE` branches, `SUM(DISTINCT x)`, `EXISTS` not tied to the outer query, and months grouped without the year. An unchanged query may show new findings and a lower score; if you use the CI gate, run it once by hand first.

## 0.9.0 · 28 Aralık 2026

- **Yordam parametresi ve yerel değişken sütun sanılmaz.** Tek tablolu yordamda `s.tutar * p_oran` için köken `satis.p_oran` diye, uyarısız yazılıyordu. Parametre, `DECLARE` ile tanımlanan değişken, imleç parametresi ve döngü sayacı artık SQL Server'daki `@p` gibi okunur. Şemada ya da betikte aynı adlı sütun görünüyorsa, ad GROUP BY'da, SUM/COUNT içinde ya da karşılaştırmanın iki yanında geçiyorsa sütun kalır. Şema da kanıt da yoksa veritabanının kuralı uygulanır: MySQL'de değişken; Oracle, Databricks, BigQuery ve PostgreSQL SQL işlevinde sütun. Bu lehçelerde `p_`, `v_` önekli ya da değer atanan ad (`DECLARE baslangic DATE DEFAULT …`, `SET ad = …`) değişken kalır; değer atanan ad koşulda yalnız sabitle karşılaştırılıyorsa (`WHERE durum = 'A'`) sütun sayılır. Yalnız başka adlı bir sütunla karşılaştırılan öneksiz parametre (`WHERE year = y`) da değişkendir. BigQuery ve Databricks'te `FOR r IN (…)` kaydının ve STRUCT değişkeninin alanı (`r.id`) da tabloya sütun yazmaz. Kurallar üreticilerin belgelerinden okundu, yalnız PostgreSQL veritabanında denendi. Kesin olmayan karar ekranda, belgede, MCP yanıtında ve proje taramasında yazılır. *English: procedure parameters, local variables, cursor parameters and loop counters are no longer shown as table columns; a real column with the same name is kept. Without a schema or evidence the database's own rule applies (MySQL: variable; Oracle, Databricks, BigQuery and PostgreSQL SQL functions: column). In the latter, prefixed names and names that are assigned a value stay variables, unless the condition only compares them with a constant (`WHERE status = 'A'`). An unprefixed parameter that is only compared with a column of another name (`WHERE year = y`) is a variable too. Fields of `FOR r IN (…)` records and STRUCT variables are not columns either (BigQuery, Databricks). The rules come from the vendors' documentation; only PostgreSQL was tested on a live database. Every uncertain name is listed.*
- **Bitişik yazılan `oran<@k` doğru okunur.** SQL Server, MySQL, BigQuery ve SQLite'ta `<@` PostgreSQL işleci sanılıyor, olmayan `k` sütunu uyarısız haritaya giriyordu. PostgreSQL'de `oran=@k` ve `vektor@@to_tsquery(…)` için de düzeltildi. *English: `rate<@k` written without spaces no longer adds a non-existent column `k`.*
- **Özyinelemeli CTE'nin kendine bağı görünür.** `JOIN agac g ON g.id = c.ust_id` bağı haritada kendine dönen ok, belgede koşuluyla yazılır. Bu bağ artık "kullanılmayan join" diye önerilmez; silinirse özyineleme biterdi.
- **SQL Server'da tek satırlık sorgu doğru okunur.** `WHERE x < 5 GROUP BY a, b, c HAVING SUM(x) > 10` yazımında `<` ile `>` arası SSMS şablon değişkeni sanılıyor, sorgunun ortası okunmadan yanlış yüksek bulgu çıkıyordu.
- **Kapanmayan kesme işareti söylenir.** Sonrasındaki tablolar bildirimsiz kayboluyordu; artık işaretin satırıyla "okunamayan parça" yazılır.
- **MySQL ve SQLite'ta tırnaklı takma ad.** `SELECT s.b 'Soyad' FROM satis s` yazımında tablo haritaya girmiyordu. *English: quoted aliases without AS are read in MySQL and SQLite.*
- **Power BI: sabite bölen ölçü uyarı almaz.** `[Toplam] / 2` için boşluk yüzünden "DIVIDE kullan" deniyordu. *English: measures dividing by a constant are no longer flagged.*
- **Üç yanlış uyarı kalktı.** `COUNT(1)` ile sayılan join "kullanılmıyor" denmez (kaldırılırsa sayı değişirdi); `NOT IN (SELECT COALESCE(x, 0) …)` NULL dönemez; `GROUP BY ROLLUP` varken DISTINCT "gereksiz" denmez. *English: three false warnings removed (joins counted with `COUNT(1)`, `NOT IN` over `COALESCE(x, 0)`, DISTINCT with ROLLUP).*
- **`GO 5` sonrası boşuna "okunmadı" denmez.** Tekrar sayısı ayrı ifade sanılıyordu. *English: the repeat count in `GO 5` is no longer listed as an unread statement.*
- **Kapanmayan parantez "temiz" sayılmaz.** Metnin sonunda eksik kalan `)` için "Risk bulunmadı" yazıyordu; artık okunamayan parça olarak söylenir. *English: a missing closing parenthesis is reported instead of "No risks found".*
- **Daha az yanlış uyarı ve fark.** `SELECT s.tutar … ORDER BY tutar` belirsiz sütun sayılmaz (SQLite dışında; orada veritabanı da hata verir). BigQuery'de küçük harfli sütunu tırnağa almak sürüm farkında değişiklik sayılmaz.
- **English.** The self-join of a recursive CTE is shown on the map and no longer reported as unused; one-line T-SQL queries with `<` and `>` are read correctly; an unclosed quote is reported; `ORDER BY` on an unaliased output column is not ambiguous; backticks around a lower-case BigQuery column are not a change.
- **Yanlış uyarı kaldırıldı: tamsayı ortalaması.** SQLite'ta `AVG(tamsayı)` için "kesir atılır" deniyordu; SQLite kesirli sonuç verir. Uyarı artık yalnız SQL Server'da çıkar. Tamsayı bölme uyarısı değişmedi. *English: the integer-average warning no longer appears for SQLite, only for SQL Server.*
- **dbt şablonları her konumda okunur.** `tutar * {{ var('kur') }} * 1.0`, `where a {{ islec }} b`, `stg_{{ m() }}_x`, `k_{% if g %}yeni{% endif %}.tablo` gibi yazımlarda tablolar ve birleşimler artık düşmez.
- **Databricks ölçü görünümleri.** `source:` altındaki SELECT'in tabloları ve `joins:` kaynakları, koşullarıyla haritada görünür; kaynak okunamazsa söylenir. `${a}_${b}` biçimindeki bitişik değişkenler adı bölmez.
- **Snowflake `//` yorumu** tanınır; içindeki kesme işareti sonraki ifadeleri yutmaz. Oracle `MODEL`, satırlara bölünmüş `GRANT SELECT (sütun)`, T-SQL `UPDATETEXT` ve `JSON_OBJECT('a': x)`, SQLite `UPDATE OR REPLACE`, "top" adlı takma ad gereksiz bildirim vermez.
- **English.** Jinja expressions are read in any position (operand, operator, part of a name), Databricks metric views show the tables behind `source:` and `joins:`, and Snowflake `//` comments are recognised.
- **Oracle betikleri.** Satırda tek başına `/` artık ifade sonudur: ardından gelen `CREATE INDEX`, `DROP TABLE`, `GRANT`, `PROMPT` önceki ifadeye karışmaz, silinen tablo "okunan" görünmez. Satırlara bölünmüş bölme (`a ⏎ / ⏎ b`) bölme olarak kalır. `serial#`, `file#` gibi `#` içeren adlar, `&degisken`, SQL*Plus satır devamı (`-`), `INSERT INTO hedef t SELECT …` ve `INSERT INTO (SELECT … FROM hedef) SELECT …` okunur.
- **Gereksiz bildirimler ve bulgular azaldı.** MySQL `LIKE BINARY`, T-SQL `(SELECT … FOR XML …).value(…)` ve `WITH XMLNAMESPACES`, PostgreSQL `TABLESAMPLE`, Databricks `MERGE WITH SCHEMA EVOLUTION` ve `VERSION AS OF`, BigQuery `#` yorumu okunur; `EXPLAIN SELECT …` içindeki tablolar haritaya girer. `CLONE`, `COPY` ve sütunları yazılmış `INSERT ALL` için "SELECT *" bulgusu verilmez.
- **Eksik kalan bağlar.** `a LEFT JOIN (b JOIN c ON …) ON …` ve `a JOIN b JOIN c ON … ON …` yazımında dış birleşimin türü ve koşulu haritada görünür. Snowflake `COPY INTO`, T-SQL `FROM (DELETE … OUTPUT …)`, SQLite `x IN tablo`, `INTERVAL n + 1 DAY`, `((SELECT …) - x)` ve Snowflake'te FROM'dan önceki virgül okunur.
- **Gerçek betik biçimleri okunur.** Databricks defterinde hücre satırı (`-- COMMAND ----------`) ifade sonudur. MySQL `CREATE … SQL SECURITY INVOKER VIEW` ve öteki bütün önekler görünümün adını düşürmez; mysqldump'ın `/*!50001 … */` satırları okunur. SQL Server, PostgreSQL ve Databricks'te iç içe yorum. Oracle paket gövdesi, `PROMPT` satırları, `&değişken` anahtarları; T-SQL satır içi işlev ve SSMS şablonları; Snowflake `CREATE TASK … AS`, anlamsal görünüm; BigQuery `ASSERT` ve `EXPORT DATA`; PostgreSQL özel işleçleri (`<->`); `@sema.tablo` ve psql değişkenleri.
- **dbt modelleri.** Sütun listesini makroyla üreten modellerde son CTE artık tablo sanılmaz; `{{ proje }}.{{ sema }}.tablo` adları "NULL" yerine değişkenin adıyla görünür. `ref('a') if koşul else ref('b')` yazımında ilk seçenek gösterilir.
- **Power BI modeli tam okunamadıysa Excel ve komut satırı da söyler.** Excel'de "Kullanılıyor mu" sütunu "evet" yerine "hesaplanamadı" yazar, Özet sayfası ve komut satırı okunamayan dosyayı gösterir; ekran, MCP ve Markdown özetinde "kullanılmayan: 0" yazmaz.
- **English.** In Oracle scripts a `/` alone on its line now ends the statement, so a following `CREATE INDEX` or `DROP TABLE` is no longer mixed into the previous query; names with `#`, `&variables` and `INSERT INTO (SELECT …)` are read. Fewer false notices (`LIKE BINARY`, `FOR XML … .value()`, `XMLNAMESPACES`, `CLONE`). If a Power BI model cannot be read in full, Excel and the command line say "could not be computed" as well.
- **Power BI modeli tam okunamadığında artık söyleniyor.** TMDL dosyasında çözülmemiş birleştirme çakışması, boş ya da yarım içerik varsa hangi dosya ve satırın okunamadığı yazılır ve hiçbir ölçü ya da sütun "kullanılmıyor" sayılmaz. Okuyucu Ölçü Eleği ile eşitlendi (yanlış "kullanılmıyor" düzeltmeleri).
- **English.** When a Power BI model cannot be read in full (merge conflict, empty or truncated TMDL), the file and line are listed and nothing is marked unused. The shared reader is in sync with Measure Sieve.
- **Yazan ifadelerde hedef ve kaynak düşmüyor.** Snowflake `INSERT ALL` / `INSERT FIRST` hedefi "all" diye yazıyor, gerçek hedefleri ve kaynağı göstermiyordu. Spark / Databricks `INSERT INTO hedef TABLE kaynak`, `INSERT INTO hedef FROM kaynak SELECT …` ve `FROM kaynak INSERT INTO hedef SELECT …` yazımlarında kaynak tablo haritada yoktu. Artık hepsi okunur. PostgreSQL / MySQL `TABLE t`, `IDENTIFIER('vt.sema.tablo')` ve `CREATE TABLE … CLONE / COPY kaynak` da okunur.
- **Okunamayan kaynak söylenir.** INSERT ya da CREATE TABLE AS tanınıp kaynağı okunamazsa, tablo adı çalışırken belirleniyorsa (`IDENTIFIER(:ad)`) ya da boru yazımı (`FROM t |> …`) varsa "okunamayan parça" bildirimi çıkar; sessiz kalmaz.
- **İfadenin ortasında kalan parça sessizce atılmıyor.** Okuyucu bir koşulda durursa (yazım hatası ya da tanımadığı işleç) sonrası, içindeki tablolarla birlikte bildirimsiz düşüyordu; artık "okunamayan parça" diye satırıyla yazılır. Geçerli olan şu yazımlar ise okunur: `!>`, `!<`, `OVERLAPS`, `SOUNDS LIKE`, `MEMBER OF`, `LIKEC`, `JSON '…'`, `?1`, `==`, `@@`, `SELECT @t += x`, `LATERAL VIEW`, `INSERT … WITH (TABLOCK)`.
- **Aynı sorgu tek satırda ve çok satırda aynı bulguyu verir.** Aynı satıra düşen iki ayrı bulgu (iki UNION, iki bölme) teke iniyor, puan yazım düzenine göre değişiyordu. Aynı satırda birden çok bulgusu olan betiklerde bulgu sayısı artar, puan düşebilir.
- Hayalet adlar gitti: `WITH w … FROM w INSERT …` yazımında w, `… WITH NO DATA` sonunda NO, `UPDATE STATISTICS` yazımında STATISTICS tablo ya da CTE sayılmıyor.
- **Çakışma yan tümcesi ayrı UPDATE sanılmıyor.** `ON CONFLICT … DO` ya da `ON DUPLICATE KEY` satırından sonra `UPDATE` alt satırdaysa "set" adlı uydurma tablo ve "WHERE'siz UPDATE" uyarısı çıkıyor, puan 50'ye düşüyordu.
- **Yordamdaki alt sorgular haritada.** `SET @x = (SELECT …)`, `DECLARE @x int = (SELECT …)`, `DEFAULT (SELECT …)`, `IF EXISTS (SELECT …)` ve `WHILE (SELECT …) > 0` içindeki tablolar görünmüyordu. Bu alt sorgular ayrı ifade olarak listelendiği için betiğin ifade sayısı ve ortalama puanı değişebilir.
- **Sabit yazılan tablonun kökeni boşalmıyor.** Aynı betikte `INSERT … VALUES` ya da `UPDATE … SET x = NULL` sonrası okunan kalıcı tabloda sütunun kaynağı boş çıkıyordu; artık tablonun kendi sütunu yazar.
- T-SQL'de noktalı virgülsüz `OPEN c`, `CLOSE c`, `WAITFOR …` ardından haksız "okunamayan parça" bildirimi çıkmaz.
- Nereden bulundu: sqlfluff dosyalarından INSERT, MERGE ya da CREATE TABLE AS içeren 75'inde okunan ve yazılan tablolar sqlglot ile karşılaştırıldı (önce 52, sonra 56 dosya birebir; kalan 19'un nedeni `docs/DESTEK_MATRISI.md`'de).
- **English.** Snowflake multi-table inserts, Spark `INSERT INTO t TABLE s` / `FROM s INSERT INTO t SELECT …`, PostgreSQL `TABLE t`, `IDENTIFIER('…')` and `CREATE TABLE … CLONE` now show their real targets and sources. If the reader stops in the middle of a statement, the unread rest is reported with its line instead of being dropped, and the same query gives the same findings on one line or many. When the source of an INSERT or CREATE TABLE AS cannot be read, the tool says so instead of staying silent. An upsert split across lines is no longer read as a separate UPDATE, tables read inside `SET` / `DECLARE` assignments and `IF` / `WHILE` conditions appear on the map, and a permanent table written with constants keeps its own columns as the source.

## 0.8.6 · 27 Aralık 2026

- **Tablo düşüren dokuz yazım düzeldi.** Aşağıdaki yazımlarda kaynak tablo haritada görünmüyordu; BigQuery örneğinde bir sütun tablo sanılıyordu:
  PostgreSQL / SQLite `x ISNULL`, `x NOTNULL` · Snowflake `ham:alan::array[0]::string`, yol içinde anahtar sözcük (`kayit:nokta:from:enlem`), tırnaklı adlı bağımsız değişken (`FLATTEN("outer" => TRUE)`) · Databricks `sutun?::INT`, `SELECT TRANSFORM (…) USING '…'`, `DISTRIBUTE BY` / `CLUSTER BY` / `SORT BY` · BigQuery `EXTRACT(WEEK(MONDAY) FROM tarih)`.
- **Dinamik PIVOT'un okuduğu tablo artık haritada.** `PIVOT (… FOR c IN (SELECT … FROM tablo))`: sütunlar yine çalışmadan bilinemez ve bildirilir, ama alt sorgunun tablosu kaynak olarak görünür.
- Nereden bulundu: sqlfluff projesinin dokuz lehçedeki 1.643 sınama dosyası okundu, yalnız sorgu içeren 274 dosyada tablolar bağımsız bir ayrıştırıcıyla karşılaştırıldı. Lehçe bazında sonuç ve kalan sınırlar `docs/DESTEK_MATRISI.md`'de; ölçüm betikleri `tools/lehce-olcum/`.
- **English.** Nine syntaxes that silently dropped the source table from the map are fixed (PostgreSQL `ISNULL`/`NOTNULL` postfix, Snowflake path-cast-index chains and keyword path parts, Databricks `?::`, `TRANSFORM … USING`, `DISTRIBUTE BY`, BigQuery `EXTRACT(WEEK(MONDAY) FROM …)`, which used to show a column as a table). The table read by a dynamic `PIVOT … IN (SELECT …)` now appears on the map.

- **Uygulama olarak yüklenir, internetsiz çalışır.** Chrome ve Edge'de adres çubuğundaki "Yükle" ile kendi penceresinde açılır; ilk açılıştan sonra internet olmadan da çalışır (klasör taraması ve Power BI kullanım listesi dahil). Yönetici izni istemez. Sorgular ve dosyalar önbelleğe girmez. Kurum paketinde alt klasöre kurulduğunda da aynıdır.
- **Açılış sayfası üç kullanım yoluyla başlıyor:** Dene, Kendi bilgisayarında çalıştır (tarayıcı uygulaması, VS Code eklentisi ya da komut satırı; hangisini kullanabiliyorsan), Kurumda kur.
- **English.** Installable from the browser (Chrome, Edge) and works offline after the first visit, including folder scans; no administrator rights. The README now opens with three ways to use it: try it, run it on your own computer, deploy it in your organisation.

## 0.8.5 · 24 Aralık 2026

- **Cümlede tablo adı.** `UPDATE s … FROM dbo.Satir s` artık "dbo.Satir tablosunu güncelliyor" diyor, "s tablosunu" değil. DELETE, ifade listesi, belge ve MCP yanıtı da aynı.
- **MERGE sütunları okunur.** Aynı sütunu hem UPDATE hem INSERT yazınca ikincisi "Adet~2" yerine "Adet (INSERT)". Sütun listesi olmayan INSERT'te "(1. değer)" yerine iki dilde de "(VALUES 1)".
- **Okunamayan sorguda yanlış şerit yok.** Altta harita yokken "Aşağıdaki harita önceki sorguya ait" yazmıyor.
- Şema kutusu ekran okuyucuda adıyla okunur.
- **English.** Summaries name the table instead of its alias, MERGE output columns read "Qty (INSERT)", the "map below belongs to the previous query" bar no longer appears without a map, and the schema box has a label.

## 0.8.4 · 24 Aralık 2026

- **LEFT JOIN + COUNT(\*) tuzağı.** Siparişi olmayan müşteri raporda 0 yerine 1 siparişli görünür; araç artık bunu söyler ve COUNT(s.MusteriId) yazımını önerir. Siparişten müşteriye giden sözlük join'inde susar, çünkü orada COUNT(\*) doğrudur. SQL kuralı sayısı 41.
- **Puan artık yanıltmıyor.** Tabloyu boşaltan WHERE'siz DELETE 80/100 alıyordu. Yüksek riskli bulgu varken puan 50'yi geçmez; tek sorguda puan yerine en yüksek risk yazar.
- **"Risk bulunmadı" yalnız her şey okunduysa yazar.** Okunamayan parça varsa "Okunan kısımda risk yok, 2 parça okunamadı ya da atlandı" denir. Proje taramasında böyle dosya "temiz" sayılmaz.
- **Alt sorguda takma ada göre gruplama** (`GROUP BY h`) tek satır sayılır; çift sayım kuralı burada boşuna uyarmaz.
- **English.** COUNT(\*) after a LEFT JOIN is flagged when unmatched rows would count as 1. Scores never exceed 50 with a high risk finding, single queries show the highest risk instead of a score, and "no risks" is only said when everything was read.

- **Yer imi olan yeni biçim (PBIR) rapor okunuyor.** Yer imi dosyası eski düzen sanılıyor, "rapor okunamadı" deyip kullanılmayan ölçü listesi kapanıyordu.
- **Rapor düzeyi ölçü** (`reportExtensions.json`) artık "modelde yok, görsel boş kalır" diye hata sayılmıyor.
- **MCP: okunamayan SQL "temiz" değil.** Dinamik ya da bozuk SQL'de `riskleri_listele` hata döner; bir parça atlandıysa cevapta yazar.
- **English.** PBIR reports with bookmarks are read, report-level measures are recognised, and unreadable SQL is no longer reported as having no risks.

## 0.8.3 · 22 Aralık 2026

- **Kaynak tablo artık sessizce düşmüyor.** Başka projelerin (sqlfluff, sqlglot) 2.600 sorgusu okundu ve bulunan tablolar bağımsız bir ayrıştırıcıyla karşılaştırıldı. 99 sorguda en az bir tablo, uyarı da verilmeden haritadan düşüyordu; hepsi incelendi, gerçek hatalar düzeltildi. Yeni okunanlar: BigQuery'de tırnaksız tireli proje adı (`sirket-veri.satis.siparis`), Snowflake `DYNAMIC TABLE`, `ASOF JOIN`, `DIRECTED JOIN`, `* ILIKE / RENAME`, `AT (…)`; Spark `INSERT … PARTITION / BY NAME / REPLACE WHERE`, `${katalog}.sema.tablo`; PostgreSQL `ONLY`, `ON COMMIT … AS`; MySQL `FORCE INDEX`, `MATCH … AGAINST`; Oracle `BULK COLLECT INTO`; T-SQL `$PARTITION`.
- **Yapı (struct) alanının kökeni düzeldi.** BigQuery ve Databricks'te `t.adres.il` yazılınca köken "t sütunu" görünüyordu; artık `adres` sütunu.
- **Uydurma sütunlar kalktı.** `DATE_PART(YEAR, tarih)` içindeki `YEAR` ve lambda parametresi (`x -> x + 1`) artık sütun sayılmıyor.
- **English.** Source tables no longer disappear silently: 2,600 third-party queries were compared with an independent parser. New syntax is read in all eight dialects, struct-field lineage points to the right column, and date parts and lambda parameters are no longer reported as columns.

## 0.8.2 · 20 Aralık 2026

- **MCP: her parametrenin açıklaması ve araçlar arası yönlendirme.** Açıklamasız kalan ortak parametreler açıklandı; her araç ne zaman, hangisinden önce ya da yerine kullanılacağını söylüyor. Yapay zekâ doğru aracı daha az denemeyle seçer.
- **English.** Every MCP parameter now has a description, and each tool says when to use it and which tool comes before or instead of it.

## 0.8.1 · 19 Aralık 2026

- **MCP araç açıklamaları İngilizce.** Yapay zekâ aracı açıklamaya bakarak seçer; dizinlerde (Glama) İngilizce kullanan da ne yaptığını görür. Araç adları ve yanıt dili (`dil`) değişmedi.
- **English.** MCP tool and parameter descriptions are now in English; tool names and the answer language are unchanged.

- **Ortak motor yoksa "hesaplanamadı".** Power BI'da kullanılmayan ölçü ve sütun kararı Measure Sieve motorundan gelir. Motor yüklenemez (ağ, içerik engelleyici) ya da raporu çözemezse liste artık Sorgu Haritası'nın basit hesabından gösterilmiyor (KPI hedefi, bütün tablo, gizli sayfa, yer imi bilmez); ekran, Markdown raporu, Excel ("Kullanılıyor mu" sütunu), MCP ve komut satırı "hesaplanamadı" yazıyor. Motor yüklenemediğinde tarama önceden sessizce boş kalıyordu; artık geri kalan sonuçlarla açılıyor.
- **English.** If the shared Measure Sieve engine cannot be loaded or cannot read the report, the unused list is no longer taken from the simple fallback; every output says it could not be computed, and the scan no longer stays blank.

## 0.8.0 · 17 Aralık 2026 · Emin olmadığında söyler

Kodu görmeyen bir inceleme 100'e yakın sorguyu çalıştırdı ve aracın yanlış güven verdiği yerleri buldu. İlke: "fark yok", "güvenli" ve 100/100 yalnız kanıtlanınca yazılır.

- **Sürüm karşılaştırma.** CTE içindeki formül, TOP/LIMIT, sıralama yönü, UNION ↔ EXCEPT, UNION'ın ikinci kolu ve metin sabitindeki harf farkı görülüyor. Sınıflanamayan fark da eski ve yeni metniyle yazılıyor. Yalnız takma ad değişirse fark sayılmıyor.
- **Öneriler.** Tek düğme yalnız sonucu değiştirmeyen önerileri uyguluyor. `= NULL` → `IS NULL`, `COUNT(x)` → `COUNT(*)`, NULL ile birleştirme, AND/OR parantezi gibi sonucu değiştirebilenler gösteriliyor, uygulanmıyor (web, MCP, VS Code). GROUP BY'da aynen geçen ifadeye yarım öneri verilmiyor. Jinja şablonlarında öneri artık gerçekten kapalı.
- **LEFT JOIN → INNER.** Sonraki INNER JOIN, `NOT (…)`, `COALESCE(…) = 'X'` ve dıştaki sorgunun süzgeci de yakalanıyor. FULL JOIN'de sonuç doğru söyleniyor (LEFT ya da RIGHT). `CONCAT` gibi NULL'u yutan işlevlerde yanlış alarm yok.
- **Çift sayım.** Aynı tabloya bağlı iki detay (müşteri ← sipariş, müşteri ← ödeme) ve CTE'den gelen detay bulunuyor. `SUM(CASE … THEN 1 ELSE 0 END)` sayım olduğu için sayılmıyor.
- **Köken.** `CROSS APPLY (VALUES …)`, `LATERAL (VALUES …)`, `UNNEST(ARRAY[…])`, isimli pencere (`OVER w`) ve Snowflake `d.$1` çözülüyor. EXCEPT/MINUS'un ikinci kolu değer kaynağı sayılmıyor.
- **İkinci bakış.** Düzeltmeleri kırmaya çalışan ayrı bir denetimden sonra: isteğe bağlı parametre (`@d IS NULL OR k.durum = @d`) ve MySQL `ISNULL(x)` yanlış alarm vermiyor; güvenli öneriler birlikte uygulanmış hâliyle sınanıyor ve testte PostgreSQL'de çalıştırılıyor; dbt/Jinja parçalarındaki değişiklik de fark sayılıyor; çift sayım çoğul tablo adlarında, `USING`, ara adım, `COUNT(kimlik)` ve `CROSS JOIN`'de bulunuyor. Şema olmadan anlaşılamayan join'de tam puan yerine "çift sayım denetlenemedi" yazıyor. LEFT → INNER kuralı `EXISTS` ve `HAVING`'i de görüyor.
- **Yeni kurallar.** Şemada olmayan sütun (alt sorguda dıştaki tabloya kayan ad dahil) ve tutmayan INSERT/UNION sütun sayısı. SQL kuralı sayısı 38'den 40'a çıktı.
- **Kural düzeltmeleri.** `NOT IN (1, NULL)`; NOT NULL sütunda `NOT IN` susuyor; şemada DATE olan sütunda gün sonu uyarısı yok; PostgreSQL'de birincil anahtara göre gruplama geçerli; Oracle `(+)`, `ROWNUM … ORDER BY` ve `= ''`; UNION'a uygulanan LIMIT; tek satırlık toplamada LIMIT uyarısı yok.
- **Ekran.** SQL değişince eski sonuç işaretleniyor ve belgesi indirilemiyor; örnek açılınca, kutu temizlenince ya da dosya seçilince yazdığın sorgu geri getirilebiliyor; sayfadan çıkarken tarayıcı soruyor. TRUNCATE ve DROP TABLE atlananlar kutusunda. `SELECT *` için sütun sayısı uydurulmuyor. Telefonda ayrıntılar açılınca ekran taşmıyor. İngilizcede tekil/çoğul ve kontrol sorgusu adları düzeldi.

## 0.7.4 · 8 Aralık 2026 (erişilebilirlik)

- **Harita düğümleri.** Ekran okuyucu adı görünen metni aynen içeriyor (kısaltılmış ad, alt satır, gerekiyorsa tam ad ve "· 1 risk"). Rozet düğme grubunun dışında, tıklamayı engellemez (axe: label-content-name-mismatch, 4 düğüm).
- **Dokunma alanı.** Başlık bağlantıları telefonda 44 px.

## 0.7.3 · 7 Aralık 2026 · Rapor özeti

- **Proje raporunun özeti Power BI bulgularını ayrıca söylüyor.** Store Sales taramasında özet "10 dosya temiz" derken aynı raporda 16 orta bulgu vardı: dosya tablosu yalnız SQL dosyalarını sayıyor, bulgular Power BI modelindendi. Özet artık "Power BI modelinde N bulgu (Y yüksek); dosya tablosu yalnız SQL'i sayar" diyor. Power BI dosyası varsa başlık "SQL ve Power BI proje taraması".

## 0.7.2 · 7 Aralık 2026 · Store Sales'te yanlış alarm

Windows'ta 0.7.1 denendi: kısıtlı modda (güvenilmeyen klasör) bulgular geliyor, `sorguHaritasi.dil` klasör ayarından `en` ve `tr` iki yönde çalışıyor. Aynı gün Microsoft'un Store Sales örneği (.pbix ve PBIP) tarandığında bir hata bulundu.

- **"Modelde olmayan alana başvuru" yanlış alarmı.** Ölçülerde tablo adı yazılmadan kullanılan sütun (`AVERAGE([SellingAreaSize])`) ölçünün kendi tablosunda aranmıyordu. Power BI bu yazımı ölçünün tablosunda çözer ve ölçü çalışır. Store Sales'te 13 "yüksek" bulgu yanlıştı. Şimdi sütun kendi tablosunda bulunursa hata yerine **bilgi** düzeyinde yeni bir öneri çıkıyor: "Ölçüde tablo adı yazılmamış sütun" (`pbiUnqualifiedCol`). Başka tablonun sütunu tablo adsız yazılırsa yine yüksek hata.
- Power BI model kuralı sayısı 7'den 8'e çıktı.

## 0.7.1 · 4 Aralık 2026 · Windows denemesinden çıkanlar

Gerçek bir Windows bilgisayarda .vsix kurulup örnek sorguyla denendi; üç sorun bulundu ve düzeltildi.

- **Sürüm paketi derlemeden paketliyordu.** `vsce package` eklentinin derlenmiş dosyası (`dist/extension.cjs`) olmadan çalışıyor ve iş akışı düşüyordu. `vscode:prepublish` betiği eklendi; paketlemeden önce derleme kendiliğinden yapılıyor.
- **Güvenilmeyen klasörde eklenti kapalı kalıyordu.** VS Code kısıtlı modda yeteneğini bildirmeyen eklentileri kapatır. Sorgu Haritası sorgu çalıştırmadığı ve ağa çıkmadığı için artık kısıtlı modda da çalışıyor. Güvenlik için şema dosyası yolu orada klasörün kendi ayarından okunmuyor.
- **Dil ayarı.** Bulgular VS Code arayüz diliyle geliyordu; arayüz İngilizce olunca Türkçe görmenin yolu yoktu. `sorguHaritasi.dil` (`auto` / `tr` / `en`) eklendi; değişince açık dosyalar hemen yeniden denetleniyor.

## 0.7.0 · 2 Aralık 2026 · Measure Sieve ile ortak yapı

İki araç ayrı kalıyor, Power BI tarafı ortak oldu. Tek kaynak Measure Sieve: Sorgu Haritası onun okuyucusunu ve "kullanılıyor mu" kararını kopya olarak taşıyor (`web/js/ortak/`, `tools/ortak-esitle.mjs`, `KAYNAK.json`).

- **.pbix modeli okunuyor.** Önceden yalnız rapor görselleri okunuyor, model için .pbit ya da PBIP isteniyordu. Store Sales örneğinde artık 7 tablo, 32 ölçü, 5 ilişki görünüyor ve SQL kaynağına bağlanıyor.
- **Kullanılmayan ölçü ve sütun kararı Measure Sieve'den.** Sorgu Haritası'nın kendi hesabı şunları kaçırıyordu: hiyerarşi düzeyiyle görsele konan alan, tablo anahtarı ve tablo adı yazılmadan başvurulan sütun. Store Sales'te 9 sütun yanlışlıkla "kullanılmıyor" görünüyordu. 12 gerçek dosyada iki aracın listeleri birebir aynı.
- **"Measure Sieve'de temizle" bağlantısı.** Liste yerinde kalıyor; silmek ve rakamları doğrulamak için kardeş araca bağlantı var. Ölçüler "zincir" etiketiyle ayrılıyor. Measure Sieve de Kaynaklar sekmesinden Sorgu Haritası'na bağlanıyor.
- **Hafif ilk açılış.** Ortak modül (≈390 KB) yalnız Power BI dosyası verilince yükleniyor.
- **Kullanıcı gözüyle:** "Dosya aç" ve sürükle-bırak tek bir .pbix/.pbit/.tmdl dosyasına "yalnız .sql ve .txt okunur" hatası veriyordu; artık klasör taraması gibi okunuyor. İlk ekranın açıklaması Power BI'ı da anlatıyor.

## 0.6.2 · 2 Aralık 2026

- **PBIR'de alt klasördeki sayfalar.** Power BI bazı sayfaları `pages/<sayfa>/<alt sayfa>/visuals/` altına koyuyor (Microsoft'un Adventure Works örneğinde 12 görselin 4'ü). Bu görseller okunmuyordu; kullandıkları 5 sütun yanlışlıkla "kullanılmıyor" görünüyordu. Measure Sieve ile aynı dosyalarda yapılan karşılaştırmada bulundu (`tests/denetim.test.mjs` DEN-09). Şimdi iki araç PBIP, PBIR ve .pbit biçimlerinde aynı kullanılmayan ölçü ve sütun listesini veriyor.

## 0.6.1 · 2 Aralık 2026 · denetim sürümü

0.6.0 denetmen gözüyle (16 bakış) ve kullanıcı gözüyle yeniden incelendi. Kayıt: `docs/DENETIM.md`. Her bulgu önce başarısız olan bir testle kanıtlandı, sonra düzeltildi (`tests/denetim.test.mjs`, 8 test).

**Düzeltilen gerçek hatalar**
- **Tarayıcıda kural ayarları hiç uygulanmıyordu.** Web Worker `config` alanını çekirdeğe iletmiyordu; "Kural ayarları" kutusunda bir kuralı kapatmak ya da önemini değiştirmek sonucu değiştirmiyordu (CLI, MCP ve VS Code etkilenmedi). İş `web/js/job.js` modülüne alındı ve testle bağlandı.
- **Türkçe büyük İ.** JavaScript'te `'İ'.toLowerCase()` iki karakter (`i̇`) verir. Bu yüzden `İSİM` ile `isim` aynı sütun sayılmıyor, `dbo.SİPARİŞ` ile `dbo.Sipariş` iki ayrı tablo görünüyordu (yazan ve okuyan dosya bağlanmıyordu). Bütün çekirdekte tek bir katlama (`web/js/fold.js`) kullanılıyor.
- **Betik döngüsü.** BigQuery, Snowflake ve Databricks'te `FOR r IN (SELECT …) DO … END FOR` içindeki okunan tablo kayboluyordu. sqlglot ile karşılaştırmada bulundu.
- **Sıkıştırma bombası.** `.pbix/.pbit` içindeki bir girdinin açılmış boyutu artık en çok 120 MB. Hem ZIP'te yazan boyut hem akışta gerçekten açılan bayt denetleniyor; boyutunu küçük gösteren dosya da kesiliyor.
- **Erişilebilirlik (axe):** sayfada `main` bölgesi yoktu; akış haritası `role="img"` olduğu hâlde içinde tıklanan kutular vardı. İkisi de düzeltildi; axe 390 ve 1280 px'te 5 ekranda 0 ihlal.

**Kullanıcı gözüyle**
- "Klasör tara" düğmesinin açıklaması yalnız `.sql` diyordu (İngilizcesinde Power BI hiç yoktu). Artık okunan her biçimi sayıyor: dbt, `.pbit/.pbix/PBIP`, SSIS, SSRS ve ekip ayarı.
- Ekip ayarı bir bulgunun önemini değiştirdiyse bulgunun yanında "(ekip ayarı; kural: Orta)" yazıyor. Kodun verdiği önem gizlenmiyor.

**Kanıtla doğrulananlar (değişiklik gerekmedi)**
- Saldırgan adlar (`<img onerror>` içeren tablo, ölçü, sayfa ve dosya adları): HTML, SVG ve Markdown çıktısında kaçışlanıyor. Tarayıcıda diyalog açılmadı.
- sqlglot ile tablo düzeyi okuma/yazma karşılaştırması: TPC-DS 103 sorguda 103 aynı.
- 400 dosyalık (≈32.000 satır) proje yaklaşık 0,5 sn'de okunuyor; CI bütçesi 5 sn.
- README ve DURUM'daki sayılar koddan denetleniyor (38 + 7 kural, 8 diyalekt, 10 MCP aracı). Eklenti lisansı depo lisansıyla aynı, sürümler eşit.

## 0.6.0 · 2 Aralık 2026

Rakip ürünlerin (Measure Killer, Gudu SQLFlow, dbt Catalog, Datafold, SQLFluff, Redgate SQL Prompt) sunucu gerektirmeyen güçlü özellikleri aynı çekirdeğe eklendi. Gereksiz bulunanlar en altta, gerekçeleriyle yazılı.

**1. Power BI anlam katmanı (Measure Killer'ın karşılığı, artı SQL tarafı).** Model okunuyor: tablolar, sütunlar, ölçüler (DAX), hesaplanmış sütunlar ve ilişkiler. Okunan biçimler:
- PBIP `.tmdl` ve `model.bim`
- `.pbit`
- rapor düzeni: `.pbix`/`.pbit` içindeki `Report/Layout`, PBIP `report.json`, PBIR `pages/*/visuals/*/visual.json`; `.pbix` içindeki PBIR dahil

Bunlarla şimdi yapılabilenler:
- **Zincir uçtan uca:** SQL sütunu → Power BI sütunu (`sourceColumn` ile) → ölçü → ölçüyü kullanan ölçüler → sayfa ve görsel. "stg.siparis.net değişirse" sorusunun cevabı artık "Özet sayfasındaki kart" da içeriyor.
- **Kullanılmayan ölçü ve sütunlar:** Hiçbir görselde, filtrede, ölçüde, ilişkide ya da sıralama sütununda geçmeyenler listeleniyor. Silmeyi bilerek araca bırakmadık.
- **7 model kuralı:**
  - olmayan alana başvuru (yeniden adlandırma sonrası kırık ölçü)
  - görselde olmayan alan
  - ölçüde `/` ile bölme (DIVIDE önerisi)
  - IFERROR/ISERROR
  - tablonun tamamında FILTER
  - çift yönlü ilişki
  - çoka-çok ilişki
- **Gerçek dosyalarla sınandı:** Microsoft powerbi-desktop-samples'tan 4 dosya ve alisonpezzott/pbi_file_formats deposunun 4 biçimi (pbit, PBIP-TMSL, PBIP-TMDL, PBIR). Hepsinde aynı 7 tablo, 1 ölçü ve 7 ilişki okundu. COVID örneğinde 10 ölçünün 1'i kullanılmıyor.
- İlk denemede `.pbix`'ten yalnız Power Query sorguları okunduğunda (sütunsuz model) her görsel "olmayan alan" sayılıyordu. Eksik modelde alan denetimi artık yapılmıyor.

**2. Proje akış haritası (SQLFlow'un grafiği).** Tablolar sekmesinde seçilen tablo için beş katman çiziliyor: kaynak tablolar → yazan dosyalar → tablo → okuyan dosyalar → sonraki tablolar ve Power BI sayfaları. Kutuya dokununca o tablo ya da dosya açılıyor; klavyeyle de çalışıyor. Telefonda yatay kaydırılıyor, sayfa taşmıyor.

**3. Ekip kural ayarı (SQLFluff `.sqlfluff`, SQL Prompt kural yönetimi).**
- `.sorgu-haritasi.json` ile kural kapatılıyor, önem değiştiriliyor, dosya deseni yok sayılıyor; CI eşiği ve diyalekt de buraya yazılabiliyor.
- Web'de "Kural ayarları" kutusu var (tarayıcıda saklanır, dosya olarak indirilir). CLI `--ayar` alıyor ya da klasör kökündeki dosyayı okuyor; MCP de klasör kökünü okuyor.
- SQLFluff'ın `-- noqa` ve `-- noqa: kural` yorumları da tanınıyor, iki araç aynı depoda birlikte kullanılabiliyor.

**4. Hazır şema sorgusu (rakiplerin veritabanı bağlantısının yerine).** 8 diyalekt için tek sorgu hazır: sütun, tür, boş olabilirlik, birincil anahtar ve açıklama (MS_Description / COMMENT). Kullanıcı kendi veritabanında çalıştırıp sonucu yapıştırıyor; bağlantı gerekmiyor. Şema okuyucu artık `IS_KEY` sütununu anahtar, `DESCRIPTION` sütununu sözlük olarak alıyor. Ayraç başlık satırından seçildiği için virgüllü açıklama sütunları kaydırmıyor. Bu sorguların hepsi kendi okuyucumuzla hatasız okunuyor (test).

**5. Databricks / Spark SQL (8. diyalekt).** Okunan yapılar:
- Lakeflow/DLT: `CREATE OR REFRESH STREAMING TABLE/MATERIALIZED VIEW`, `CONSTRAINT … EXPECT … ON VIOLATION`, `STREAM(live.x)`, `live.` öneki
- tablo seçenekleri: `USING DELTA`, `PARTITIONED BY`, `TBLPROPERTIES`
- struct alanı ve struct yıldızı (`a.usage_metadata.*`)
- yazımlar: `raw:a.b::string`, `GROUP BY ALL` / `ORDER BY ALL`, `MERGE … UPDATE SET * / INSERT *`
- değişkenler: `DECLARE VARIABLE`, `${var}`
- sütun adı olarak `start`

Databricks'in iki örnek deposundaki 82 dosyada okunamayan parça **156 → 5** oldu. Kalan 5'i, tanımı YAML olan metric view sütunları. İlk ölçümde `CREATE OR REFRESH` ifadeleri sessizce atlanıyordu; sayı bu yüzden yanıltıcı biçimde iyi görünüyordu.

**6. Rakiplerden alınan diğer özellikler**
- **PR'da değişikliğin etkisi (Datafold/Paradime "lineage diff"):** `--degisen a.sql,b.sql` (ya da `@liste.txt`) ile değişen dosyanın yazdığı tablolar, onları okuyan dosyalar (halka halka) ve etkilenen Power BI sayfaları çıkıyor. `--pr-yorum` bu bölümü PR yorumu olarak yazıyor. MCP `proje_tara` aynı bilgiyi `degisen` parametresiyle veriyor.
- **Açıklama mirası (dbt Catalog):** Değiştirilmeden taşınan sütun kaynağın açıklamasını alıyor; hesaplanan sütun almıyor.
- **VS Code eklentisi (SQL Prompt'un "yazarken" deneyimi):**
  - yazarken bulgu (kırmızı/sarı/mavi)
  - Ctrl+. ile güvenli öneri, "bu satırda yoksay" ve kontrol sorgusunu kopyala
  - belge, sütun kökeni ve çalışma alanı taraması komutları
  - durum çubuğunda kalite puanı
  - `.sorgu-haritasi.json` ve şema dosyası ayarı

  Aynı çekirdek esbuild ile tek dosyaya paketleniyor (`vscode/`, .vsix 104 KB).

**MCP:** 10 araç. Yeniler: `powerbi_etkisi` (ölçü/sütun → sayfa ve görsel; özet, kullanılmayanlar, bulgular) ve `sema_sorgusu`. `tablo_etkisi` Power BI etkisini de veriyor.

**Aynı kontroller yeniden:** 395 gerçek dosya ve 103 TPC-DS değişmedi; Snowflake 68 → 67; 122 kontrol sorgusu geçerli. Başsız Chrome 390/1280 px'de denenen akışlar:
- kural ayarı
- şema sorgusu
- Power BI sekmesi (PBIR + .pbit)
- akış haritası
- WideWorldImporters taraması

Konsol hatası yok, taşma yok. Testler 60 → 77, buna paketlenmiş VS Code eklentisinin sahte API'yle duman testi de dahil.

**Yapılmayanlar ve nedenleri**
- **Biçimlendirme ve girinti düzeltme (SQLFluff, SQL Prompt):** Bu iki araç bu işi zaten iyi yapıyor. Bizim hataya dayanıklı okuyucumuz bütün sözdizimi ağacını tutmuyor, bu yüzden yeniden biçimlendirme kodu bozma riski taşır. Odağımız stil değil anlam hatası. Yerine `noqa` uyumu eklendi; iki araç birlikte çalışıyor.
- **Veriyi çalıştırıp karşılaştırma (Datafold data diff), veritabanına bağlanma (SQLFlow):** Sunucu ve veritabanı erişimi ister; "sorgu bilgisayardan çıkmaz" ilkesine de aykırı. Yerine kontrol sorgusu ve hazır şema sorgusu var: kullanıcı çalıştırır, sonucu bize verir.
- **Kullanılmayan ölçüyü otomatik silme ve Power Query kodu üretme (Measure Killer "kill"):** Paylaşılan anlam modelini başka raporlar da kullanabilir; yanlış silme raporu bozar. Liste ve Excel veriyoruz, silme kararı ve işlemi Power BI Desktop'ta kullanıcıda.
- **Power BI Service kiracı taraması (Measure Killer):** Kurum hesabıyla oturum ve API anahtarı ister; sunucu kapsamı dışında.
- **Otomatik tamamlama ve kod parçacıkları (SQL Prompt):** SSMS ve VS Code'da zaten var; aracın değeri bu değil.
- **Katalog, sahiplik, yorum, ekip geçmişi (Atlan, DataHub, dbt Catalog):** Kalıcı veri ve oturum demek, yani sunucu. İstenirse VPS projesi olarak ayrıca planlanmalı.
- **Sıkıştırılmış .pbix modelini açmak (XPress9):** Microsoft'un sıkıştırma algoritmasını tarayıcıda yeniden yazmak gerekir. Power BI Desktop'ta tek tıkla .pbit ya da PBIP almak çok daha ucuz. Yeni .pbix dosyalarında rapor düzeni yine okunuyor.

## 0.5.1 · 2 Aralık 2026

0.5.0'da "eksik" diye yazılan iki şey kapatıldı. Üçüncüsü bu ortamda kapatılamaz; nedeni aşağıda.

**Power BI dosyasının kendisi okunuyor (`.pbit` ve `.pbix`).** İkisi de ZIP'tir. Kütüphane kullanılmadı: ZIP dizini elle okunuyor, sıkıştırılmış parça tarayıcının ve Node'un yerleşik `DecompressionStream` akışıyla açılıyor.
- **`.pbit` (şablon) tam okunur.** İçindeki `DataModelSchema`, `model.bim` ile aynı JSON'dur (UTF-16). Power BI Desktop'ta **Dosya → Dışarı aktar → Power BI şablonu** ile alınır.
- **`.pbix` kısmen okunur.** Çoğu dosyada `DataMashup` girdisinin içinde ikinci bir ZIP ve onun içinde Power Query sorguları (`Formulas/Section1.m`) bulunur; bunlar okunur. Yeni `.pbix` dosyalarında model yalnız Microsoft'un XPress9 sıkıştırmasıyla saklanıyor ve tarayıcıda açılamıyor. Bu durumda dosya listede "model açılamadı" diye görünür. Yanında .pbit ya da PBIP olarak kaydetme yolu yazar; dosya sessizce atlanmaz.
- **Gerçek dosyalarla sınandı.** Microsoft'un powerbi-desktop-samples deposundan 7 dosya kullanıldı. Hiçbiri çökmedi.
  - 2019 tarihli 3 `.pbix` ve 1 `.pbit`: sorguları okundu.
  - 2020 sonrası 3 `.pbix`: model sıkıştırılmış, "açılamadı" notu çıktı.
  - Bu örneklerin kaynakları Excel, OData ve gömülü tablo; listede "SQL kaynağı yok" diye görünürler.

**dbt `schema.yml` ve `{% docs %}` okunuyor.**
- Model, kaynak, seed ve snapshot açıklamaları iş sözlüğüne giriyor. `{{ doc('ad') }}` başvuruları `.md` dosyalarındaki docs bloklarından çözülüyor.
- `not_null` ve `unique` testleri (ve `constraints`) şemaya `NOT NULL` ve tekil anahtar olarak ekleniyor. Bu iki kuralı keskinleştiriyor:
  - Çift sayım: anahtar artık ad tahminiyle değil testle biliniyor, bu yüzden risk orta yerine yüksek oluyor.
  - `COUNT(sütun)`: sütun NOT NULL ise uyarı susuyor. jaffle-shop'taki tek orta bulgu tam da buydu: `count(order_item_id)` ve o sütunun `not_null` testi var.
- jaffle-shop sonucu: 23 test şemaya, 23 sütun açıklaması ve 18 tablo açıklaması sözlüğe girdi. `orders.order_total`'ın etki panelinde "The total amount of the order in USD including tax." yazıyor.
- YAML için kütüphane yok. dbt dosyalarında kullanılan alt küme (girintili eşlem, `- ` listeleri, tırnak, `>`/`|` blokları, satır içi liste) okunuyor. dbt dışı `.yml` dosyaları (`dbt_project.yml`, CI dosyaları) ve docs bloğu olmayan `.md` dosyaları alınmıyor.

**Ortak okuma kuralı.** Tarayıcı, MCP ve CI komutu dosyaları aynı `readers.js` ile okuyor. Önceden üç ayrı kopya vardı ve CLI `.rdlc` uzantısını kaçırıyordu.

**Kapatılamayan: gerçek BigQuery ve Snowflake sunucusunda doğrulama.** Bunun için o hizmetlerde bir hesap ve bağlantı gerekir. Bu çalışma ortamı yalnız paket depolarına ve GitHub'a çıkabiliyor. Yerine yapılan sınamalar:
- BigQuery için Google'ın bigquery-utils deposu ve 103 TPC-DS sorgusu
- Snowflake için Snowflake'in kendi 194 quickstart dosyası

Gerçek sunucuda doğrulama hesabı olan birinin yapacağı adımdır; DURUM'da açık kalıyor.

**Aynı kontroller yeniden:** 395 gerçek dosya ve 103 TPC-DS değişmedi; Snowflake 68; 122 kontrol sorgusu geçerli. Başsız Chrome 390/1280 px'de dbt klasörü, `.pbit` ve `.pbix` birlikte açıldı: konsol hatası yok, taşma yok. Testler 55 → 60.

## 0.5.0 · 2 Aralık 2026

0.4.0 bir sorgunun hatasını buluyordu. 0.5.0 iş zekâsı ekibinin sorularına da cevap veriyor: "bu sayı neden iki raporda farklı", "bu sütunu değiştirirsem hangi rapor bozulur", "sorguda ne değişti", "hatayı nasıl kanıtlarım". Dört aşamada yapıldı, her aşamadan sonra aynı ölçümler yeniden çalıştırıldı.

**1. Kullanıcı düzeltmeleri**
- Proje başlığı ortalama puan yerine riskli dosya sayısını söylüyor ("7 dosyada yüksek, 16 dosyada orta risk; 308 dosya temiz"). Ortalama 99 iken 7 dosyada yüksek risk olabiliyordu; ortalama kötü haberi saklıyordu.
- Dosya tablosunda sayfalama (50'şer), klasör süzgeci ve risk süzgeci var; telefonda gereksiz sütunlar gizli. WideWorldImporters (331 dosya) telefonda **35.531 px → 3.305 px** uzunlukta.
- Çalıştırınca telefonda sonuç özetine kayıyor. Proje modunda tek sorgu giriş alanı gizli, üstte "Proje taraması açık" çubuğu var.
- Her bulguda "Bu öneriyi uygula" ve "Yoksay" düğmesi var. Yoksay, satıra `-- sorgu-haritasi: yoksay kural` yorumu ekler. Yorum aynı satırda ya da bir alt satırda geçerlidir; `dosyada yoksay` ile dosyanın tamamında geçerlidir.
- Örnek sorguda "bu tuzaklar bilerek konuldu" notu var.

**2. İş zekâsı çekirdeği**
- **Çift sayım (fan-out) kuralı (37. kural).** Toplama yapan bir sorguda bire-çok join satırları çoğaltıyorsa uyarır. Şemada anahtar varsa yüksek risk, yalnız ad sezgisiyle bulunduysa orta risk verir. 395 gerçek dosyada ve 103 TPC-DS sorgusunda yanlış alarm çıkmadı.
- **Kontrol sorgusu.** Dokuz kuralda bulgunun yanında, sorunu veride gösterecek hazır bir sorgu var. Örnek: "LEFT JOIN'de kaç satır kaybolur", "kaç satırda payda 0", "NOT IN listesinde kaç NULL var". Üretilen 122 kontrol sorgusunun hepsi hatasız okunuyor.
- **Metrik tutarlılığı.** Aynı adlı metrik farklı dosyalarda farklı formülle ya da farklı kaynaktan hesaplanıyorsa ayrı bir sekmede gösterilir. İlk denemede WideWorldImporters'ta 49 bulgu çıktı ve çoğu gürültüydü. Ölçüm yalnız toplama sütunlarına daraltıldı, genel adlar dışarıda bırakıldı; geriye 1 gerçek kaynak farkı kaldı.
- **Sütun düzeyinde etki.** Tablolar sekmesinde bir sütuna dokununca etki gösterilir: o sütunu okuyan dosyalar, ondan türeyen sütunlar ve bunların dolaylı zinciri.

**3. Ekip ve rapor katmanı**
- **Sürüm karşılaştırma.** "Önceki sürümle karşılaştır" alanına eski sorgu yapıştırılır. Fark anlamsal olarak, etkisiyle birlikte verilir: satır sayısı değişir (join türü, filtre), değer değişir (ifade, toplama) ya da yalnız biçim değişir.
- **Excel.** Tek sorgu ve proje raporu `.xlsx` olarak indirilir. Ek kütüphane yoktur, dosya tarayıcıda üretilir. Projede 6 sayfa vardır, açıklama varsa Sözlük sayfası eklenir.
- **CI kalite kapısı.** `node mcp/cli.mjs klasör --esik yuksek` komutu bir eşik ve temel (`--temel`) ile çalışır. Yalnız yeni bulgular kapıyı düşürür. GitHub'da bulgular satır notu olarak görünür. Çıktı biçimleri: `--json`, `--md`, `--xlsx`.
- **Rapor katmanındaki SQL.** Şu dosyalar SQL ile birlikte okunur:
  - Power BI (`.tmdl`, `model.bim`: Power Query `Sql.Database(…, [Query=…])`, `Value.NativeQuery`, `Schema/Item` ile tablo seçimi)
  - SSIS (`.dtsx`: SQL görevleri, veri akışı kaynağından hedefine)
  - SSRS (`.rdl` veri kümeleri)

  "Bu tabloyu değiştirirsem hangi Power BI tablosu ya da SSIS adımı etkilenir?" sorusunun cevabı da artık bu dosyaları kapsıyor.
- **Gerçek bir hata bulundu.** Microsoft'un WideWorldImporters `DailyETLMain.dtsx` paketinde "Truncate Purchase_Staging" adlı adım aslında `DELETE FROM Integration.Order_Staging` çalıştırıyor. Bu kopyala-yapıştır hatasıdır: satın alma ara tablosu hiç boşaltılmıyor. Yeni kural (adım adı ile yazılan tablo uyuşmuyor) paketteki 66 SSIS adımı içinde yalnız bunu buldu.
- **Snowflake diyalekti (7. diyalekt).** Okunan yapılar:
  - `payload:user.name::STRING` yol erişimi
  - `:bind` değişkenleri ve `$1`
  - `@aşama/yol`
  - `$$` gövdesi
  - dizi ve nesne sabiti
  - parantezsiz `FROM VALUES (…), (…)`
  - `SEMANTIC_VIEW(…)`

  Snowflake'in 194 quickstart dosyasında bildirim **496 → 68**'e indi. Kalanlar `<your db>` gibi doldurulmamış şablon yer tutucuları.
- **dbt.** `{{ ref() }}`, `{{ source() }}`, makrolar, `{% if %}` ve `{# #}` aynı uzunlukta SQL'e çevrilir, böylece satır numaraları dosyayla aynı kalır. Dosya adı modelin tablosu sayılır, modeller ref sırasıyla okunur ve her modelin sütunları bir sonrakine şema olur. jaffle_shop'ta 13 model hatasız okundu; `stg_orders.order_total → orders.order_total → customers.lifetime_spend` zinciri izleniyor. dbt'nin `select * from {{ ref() }}` deyimi bulgu sayılmıyor.
- **İş sözlüğü.** Veritabanındaki açıklamalar okunur:
  - SQL Server `MS_Description` (adlı, sıralı ve köşeli parametreli)
  - `COMMENT ON COLUMN/TABLE`
  - satır içi `COMMENT '…'`
  - BigQuery `OPTIONS(description=…)`

  Açıklamalar sütun kökeninde, belgedeki çıktı tablosunda, etki panelinde, proje raporunda ve Excel'in Sözlük sayfasında görünür. AdventureWorks kurulum betiğinden 528 açıklama çıktı.

**Aynı kontroller, yeniden (2 Aralık 2026)**
- 395 gerçek dosyada çökme 0, bildirim değişmedi (63). 103 TPC-DS sorgusu PostgreSQL ve BigQuery'de hatasız. 65 yaygın yapıda ayrıştırma hatası yok.
- Başsız Chrome 390 ve 1280 px'de şunlar denendi, konsol hatası çıkmadı, yatay taşma yok, CSP temiz:
  - çalıştır, yoksay ve tek öneri
  - WideWorldImporters proje taraması
  - dbt projesi ve sütun etkisi
  - AdventureWorks sözlüğü
  - Excel indirme
- Testler 33 → 55: ekip, BI, sürüm, Excel, CLI, rapor katmanı, dbt/Snowflake/sözlük ve MCP'de 8 araç.

**Bulunup düzeltilen kendi hatalarım**
- Snowflake'te `x::DATE < '2026-03-01'` karşılaştırmasındaki `<` genel tür parametresi (`ARRAY<…>`) sanılıyor, sorgunun geri kalanı yutuluyordu. Artık yalnız kapsayıcı türlerde böyle okunuyor.
- Dizi sabiti döngüsü ilerlemeyen bir belirteçte sonsuza kadar dönüyordu; bulanık testte (fuzz) yakalandı, ilerleme koruması eklendi.
- Proje görünümünde dosyaya dokununca açılan dosya bazen başka bir dosyaydı. Sonuç sırası, gömülü parçalar ve dbt sıralaması yüzünden girdi sırasından farklıydı. Dosya artık adıyla bulunuyor; gömülü parçada çıkarılan SQL açılıyor.
- Tek tek seçilen farklı dosya grupları aynı "önceki tarama" kaydına yazılıyordu. Kayıt artık dosya adlarının özetiyle ayrılıyor.

**MCP:** 8 araç. `surum_karsilastir` yeni. `tablo_etkisi` sütun düzeyinde de çalışıyor ve açıklamayı gösteriyor. `proje_tara` dbt, Power BI, SSIS ve SSRS dosyalarını okuyor.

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
