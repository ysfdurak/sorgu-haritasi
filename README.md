# Sorgu Haritası · Query Map

**Read any SQL query without running it.** See how tables join, where every output column comes from, and which patterns silently drop or double-count rows. Runs in your browser: no database connection, no server.

| | Three ways to use it |
|---|---|
| **1. Try it** | Open [sorgu-haritasi.ysfdurak.com](https://sorgu-haritasi.ysfdurak.com/?lang=en) and press **Open the sample query**: nothing to install, no account. |
| **2. Run it on your own computer** | Whichever you can use; they read queries the same way. **Browser app:** open the same address in Chrome or Edge and choose **Install** (icon in the address bar, or menu → *Install*). It gets its own window and keeps working without internet; no administrator rights needed. **VS Code:** the [extension](vscode/README.md). **Command line / CI:** the [CLI](docs/MCP.md). Your query is read on your machine and is never uploaded. To check: load the page once, switch off the network, paste a query. |
| **3. Deploy it in your organisation** | Packages for your own intranet web server, the VS Code extension and the CLI, with checksums: [docs/KURULUM.md](docs/KURULUM.md). |

[![Live demo](https://img.shields.io/badge/live%20demo-try%20it-0f766e)](https://sorgu-haritasi.ysfdurak.com/?lang=en)
[![VS Code extension](https://img.shields.io/badge/VS%20Code-extension-007acc)](vscode/README.md)
[![MCP server](https://img.shields.io/badge/MCP-server-6b46c1)](docs/MCP.md)
[![Tests](https://github.com/ysfdurak/sorgu-haritasi/actions/workflows/test.yml/badge.svg)](https://github.com/ysfdurak/sorgu-haritasi/actions/workflows/test.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

[![Sorgu Haritası (Query Map) MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/ysfdurak/sorgu-haritasi/badges/card.svg)](https://glama.ai/mcp/servers/ysfdurak/sorgu-haritasi)

![Query Map: join map of a query with CTEs, flow map and Power BI impact](docs/media/demo.gif)

| Column lineage | Risks with a reason and a fix |
|---|---|
| ![Column lineage](docs/media/lineage.webp) | ![Risk findings](docs/media/risks.webp) |

**8 dialects** (T-SQL, PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Databricks, SQLite) · [**109 SQL rules**](https://sorgu-haritasi.ysfdurak.com/rules) **+ 8 Power BI model rules** · dbt · Power BI, SSIS, SSRS · project scan · CI quality gate · VS Code · MCP

**→ [Full description in English](#english)** · Türkçe açıklama aşağıda.

---

Uzun bir SQL sorgusunu ya da `.sql` betiğini çalıştırmadan okur ve üç şeyi gösterir: tabloların, CTE'lerin ve alt sorguların hangi join'lerle bağlandığını (harita), her çıktı sütununun hangi kaynak sütunlardan geldiğini (sütun kökeni) ve satırları sessizce kaybettirebilecek ya da çoğaltabilecek kalıpları (riskler).

**Canlı:** https://sorgu-haritasi.ysfdurak.com · [English](#english)

| | Üç kullanım yolu |
|---|---|
| **1. Dene** | [sorgu-haritasi.ysfdurak.com](https://sorgu-haritasi.ysfdurak.com/) adresini aç, **Örnek sorguyu aç**'a bas: kurulum yok, hesap yok. |
| **2. Kendi bilgisayarında çalıştır** | Hangisini kullanabiliyorsan; sorguyu aynı şekilde okurlar. **Tarayıcı uygulaması:** aynı adresi Chrome ya da Edge'de aç, **Yükle**'yi seç (adres çubuğundaki simge ya da menü → *Yükle*). Kendi penceresinde açılır ve internetsiz de çalışır; yönetici izni istemez. **VS Code:** [eklenti](vscode/README.md). **Komut satırı / CI:** [CLI](docs/MCP.md). Sorgun kendi bilgisayarında okunur, hiçbir yere yüklenmez. Sınamak için: sayfayı bir kez aç, interneti kapat, sorgunu yapıştır. |
| **3. Kurumda kur** | Kendi iç ağ sunucun için paket, VS Code eklentisi, CLI ve özet değerleri: [docs/KURULUM.md](docs/KURULUM.md). |


- **Sorgu bilgisayarından çıkmaz.** Veritabanına bağlanmaz, sorguyu çalıştırmaz; okuma tarayıcıda yapılır, sunucu yoktur.
- **Sekiz diyalekt:** SQL Server (T-SQL), PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Databricks/Spark SQL, SQLite; dbt modelleri (Jinja) ve `schema.yml` (açıklamalar, `not_null`/`unique` testleri) de okunur. Diyalekt kendiliğinden tahmin edilir, değiştirilebilir.
- **Harita:** kaynak tablolar → CTE ve alt sorgular → sonuç; kenarda join türü, ayrıntıda koşul. Bir kutuya dokununca SQL'deki yeri açılır. Telefonda liste görünümü.
- **Sütun kökeni, iki yönlü:** "Net Tutar nereden geliyor?" sorusuna kaynak sütunlara kadar adım adım zincir; "bu sütunu değiştirirsem ne etkilenir?" sorusuna etkilenen çıktılar ve koşullar (WHERE, JOIN, GROUP BY).
- **Riskler (109 SQL kuralı + 8 Power BI model kuralı; [örnekli liste](https://sorgu-haritasi.ysfdurak.com/kurallar)):** yüksek ve orta yanlış sonuç demektir, yavaşlık ve okunurluk bilgi notudur; koşulsuz join, WHERE, sonraki join ya da dıştaki sorgu yüzünden INNER'a dönen LEFT JOIN, NULL dönen `NOT IN`, `= NULL`, GROUP BY eksiği, sıfıra bölme, tamsayı bölmesi (oran hep 0), NULL ile metin birleştirme, `LAST_VALUE` çerçevesi, AND/OR önceliği, `YEAR(tarih) = 2026` gibi indeks kullanamayan filtre, tarih `BETWEEN` gün sonu, MERGE'ün kaynakta olmayanı silmesi, bire-çok join'in toplamı çoğaltması (çift sayım), tutmayan sütun sayısı, her satırı sayan `COUNT(CASE … ELSE 0 END)`, hiç sağlanamayan ya da hep sağlanan koşul, uçları ters `BETWEEN`, `CASE`'te sıra gelmeyen dal, yılsız ay gruplaması … Şema verilince türe dayananlar da: şemada olmayan sütun, tamsayı ortalaması, gizli tür dönüşümü, tekil olmayan `ROW_NUMBER` sırası. Her bulguda neden ve öneri; dokuz kuralda sorunu veride gösterecek hazır **kontrol sorgusu**. Kurallar veriyi görmez; "olabilir" diye konuşur. Bir bulgu bilerek kabul edildiyse satıra `-- sorgu-haritasi: yoksay kural` (İngilizcesi `-- query-map: ignore kural`) yazılır (düğmeyle de eklenir).
- **Düzeltme önerisi:** 18 durumda önce/sonra SQL. "Güvenli önerileri SQL'e uygula" yalnız sonucu değiştirmeyenleri yazar (`SUM(a)/SUM(b)` → `SUM(a)/NULLIF(SUM(b), 0)`, `ORDER BY 2` → ad, şemada tarih olan sütunda `YEAR(t) = 2026` → aralık) ve geri alınabilir; önceki ve sonraki sorgu testte SQLite'ta çalıştırılıp karşılaştırılır. Sonucu değiştirebilenler (`= NULL` → `IS NULL`, `COUNT(x)` → `COUNT(*)` …) yalnız gösterilir, karar senindir.
- **Kalite puanı:** ifade ve dosya başına açıklanabilir 0–100 puan (100 − 20·yüksek − 7·orta − 2·bilgi; yüksek riskli bulgu varken en çok 50). Tek sorguda puan yerine en yüksek risk yazılır; okunamayan parça varken "risk yok" denmez.
- **Proje taraması (klasör):** bir klasördeki yüzlerce `.sql` dosyası birlikte okunur; tablo tanımları dosyalar arasında paylaşılır. Dosya puanları, tablo → yazan/okuyan dizini, dosyalar arası besleme ve "bu tablo değişirse hangi dosyalar etkilenir" (dolaylı etki dahil). Sütun düzeyinde etki (o sütundan türeyen sütunlar dahil), aynı adlı metriğin dosyalar arasında farklı formülle hesaplanması ve iş sözlüğü (veritabanındaki `MS_Description` / `COMMENT` açıklamaları). Microsoft WideWorldImporters'ın 336 dosyası ~2-3 saniyede.
- **Power BI anlam katmanı:** model (ölçüler/DAX, ilişkiler) ve rapor görselleri okunur. Zincir SQL sütunundan Power BI sütununa, ölçüye ve sayfadaki görsele kadar izlenir. Kullanılmayan ölçü ve sütunlar listelenir; kırık başvuru, görselde olmayan alan, `/` ile bölme, çift yönlü ve çoka-çok ilişki için 8 model kuralı var.
- **Tek zincir (Zincir sekmesi):** SQL klasörünü ve Power BI dosyasını birlikte ver, rapordaki bir görsele bas: sayı ölçüden, Power Query adımlarından, görünüm, yordam ve SSIS paketlerinden geçip kaynak tabloya kadar durak durak izlenir; yoldaki hatalar ait olduğu durakta yazar. Yeniden adlandırılan, birleştirilen ve başka sorgudan gelen sütunlar izlenir. İzlenemeyen sütun "kaynak" sayılmaz, izlenemediği söylenir.
- **Akış haritası:** seçilen tablonun kaynak tabloları, yazan ve okuyan dosyaları, sonraki tabloları ve Power BI sayfaları tek grafikte.
- **Ekip ayarı:** `.sorgu-haritasi.json` ile kural kapatma, önem değiştirme ve dosya yok sayma (web, CLI, MCP, VS Code ortak). SQLFluff'ın `-- noqa` yorumu da tanınır.
- **Hazır şema sorgusu:** 8 diyalekt için tek sorgu (tür, boş olabilirlik, birincil anahtar, açıklama). Kendi veritabanınızda çalıştırıp sonucu yapıştırırsınız; bağlantı gerekmez.
- **SSMS paneli:** bulgular, harita ve sütunlar sorgunun yanında; yazdıkça yenilenir ([kurulum](docs/KURULUM.md)).
- **SSMS menüsü:** Tools → Sorgu Haritası; bulgular Output penceresinde, harita isteğe bağlı ikinci komutla ([kurulum](docs/KURULUM.md)).
- **VS Code eklentisi:** yazarken bulgu, hızlı düzeltme, yoksay, belge, köken ve çalışma alanı taraması ([vscode/README.md](vscode/README.md)).
- **Rapor katmanı:** Power BI (`.tmdl`, `model.bim`, `.pbit`, `.pbix` içindeki sıkıştırılmış model dahil; kullanılmayan ölçü ve sütun kararı kardeş araç [Measure Sieve](https://measure-sieve.ysfdurak.com/)'in motoruyla), SSIS (`.dtsx`) ve SSRS (`.rdl`) içindeki SQL de okunur; "bu tablo değişirse hangi Power BI tablosu ya da SSIS adımı etkilenir" sorusu bu dosyaları kapsar.
- **Sürüm karşılaştırma:** eski ve yeni sorgu arasındaki anlamsal fark ve etkisi (satır sayısı mı, değer mi, yalnız biçim mi değişir).
- **Tablo matrisi:** klasör taramasında hangi tablonun hangisini beslediği tek tabloda; ada ve klasöre göre süzülür, kutudan dosyaya gidilir.
- **Ekip kuralları (isteğe bağlı, 106):** hız, tasarım, ad ve biçim alışkanlıkları. Kapalı gelir, hata sayılmaz, puana girmez; "Kural ayarları" kutusundan grup grup açılır, uygun olanlar tek tıkla düzeltilir.
- **Excel ve CI:** tek sorgu ve proje raporu `.xlsx`; `node mcp/cli.mjs klasör --esik yuksek` komutu CI'da kalite kapısı olarak çalışır; `--degisen` ile PR'daki değişikliğin aşağı akış etkisini (okuyan dosyalar, Power BI sayfaları) PR yorumu olarak yazar ([MCP.md](docs/MCP.md#ci-kalite-kapisi)).
- **Hataya dayanıklı:** tanımadığı bir parçayı atlar, "okunamayan parçalar" listesine yazar, kalanı gösterir. SQL Server'da parça parça kurulan dinamik SQL (`SET @sql += …`) çalıştırılmadan okunur; çalışırken belli olan yer işaretlenir, tahmin edilmez. Prosedür gövdesindeki sorgular tek tek okunur; `#gecici` tablolar ifadeler arasında bağlanır.
- **Şema (isteğe bağlı):** `CREATE TABLE` betikleri ya da `INFORMATION_SCHEMA.COLUMNS` çıktısı yapıştırılırsa `SELECT *` ve tablo adı yazılmamış sütunlar da çözülür. Şema yoksa bu sütunlar tahmin edilmez, "belirsiz" diye işaretlenir.
- **Belge:** özet, kaynak tablolar, ara adımlar, köken tablosu ve risklerden oluşan Markdown; harita SVG olarak.
- Aynı çekirdek bir MCP sunucusu olarak da çalışır: Claude'a "bu view'daki saatlik_verim nereden geliyor?" diye sorduğunda tahmin değil hesap döner ([MCP.md](docs/MCP.md)).

## Neden kendi okuyucumuz?

Hazır SQL ayrıştırıcıları (örneğin node-sql-parser) tanımadığı tek bir sözdiziminde sorgunun tamamı için hata verir; devralınmış rapor sorgularının neredeyse hepsinde böyle bir parça olur. sqlglot en güçlü seçenek ama Python'dur, tarayıcıda onlarca MB indirmek gerekir. Bu yüzden haritalama için yeterli olan kısmı okuyan, hataya dayanıklı, bağımlılıksız bir okuyucu yazıldı. Bedeli: her diyalektin her özelliği okunmaz; hedef, gerçek rapor sorgularında kullanılan kısımdır.

## Klasör yapısı

```
web/                 Tarayıcı sürümü (Cloudflare'de sorgu-haritasi.ysfdurak.com)
  js/lexer.js        Belirteçlere ayırma, diyalekt farkları, diyalekt tahmini
  js/parser.js       Hataya dayanıklı özyinelemeli iniş ayrıştırıcı
  js/analyze.js      Ad çözümleme (takma ad, CTE, korelasyonlu alt sorgu), harita, sütun kökeni
  js/rules.js        Risk kuralları
  js/project.js      Proje taraması, sütun etkisi, metrik tutarlılığı, iş sözlüğü
  js/embedded.js     Power BI / SSIS / SSRS dosyalarından SQL çıkarma
  js/jinja.js        dbt Jinja ön işleme (satırlar korunur)
  js/describe.js     MS_Description / COMMENT açıklamaları
  js/dbtyml.js       dbt schema.yml ve {% docs %} (küçük YAML okuyucu)
  js/pbix.js         .pbit / .pbix (ZIP) içinden model ve Power Query; sıkıştırılmış .pbix modeli ortak okuyucuyla
  js/pbiusage.js     Power BI "kullanılıyor mu" kararı (Measure Sieve motoru; Power BI dosyası varsa yüklenir)
  js/ortak/          Measure Sieve'den kopya: core.js, health.js, health-metin.js, redact.js, pbix.js, xpress9.js + KAYNAK.json (elle değiştirilmez)
  js/readers.js      Web, MCP ve CLI'nin ortak dosya okuma kuralı
  js/powerbi.js      Power BI modeli, DAX başvuruları, rapor görselleri, kullanılmayanlar, model kuralları
  js/mquery.js       Power Query (M) izleyicisi: sütun hangi kaynağın hangi sütunundan geliyor
  js/zincir.js       Görselden kaynağa geriye yürüyüş ve duraklar; zincir-ekran.js ekranı, zincir-metin.js MCP metni
  js/ornek-proje.js  Zincir için örnek proje (SQL + PBIP, iki dilde)
  js/flowmap.js      Proje akış haritası (SVG)
  js/config.js       .sorgu-haritasi.json ekip kural ayarı
  js/schemaquery.js  Diyalekt başına hazır şema sorgusu
  js/diff.js         İki sorgu sürümünün anlamsal farkı
  js/xlsx.js         Bağımlılıksız Excel yazıcı
  js/score.js        Kalite puanı
  js/core.js         Tek giriş: web, Web Worker ve MCP aynı run() fonksiyonunu kullanır
  js/map.js          Katmanlı harita yerleşimi ve SVG
  js/docgen.js       Markdown belge ve özet cümleleri
  js/sqlview.js      Satır numaralı, renkli SQL görünümü
  js/i18n.js         TR/EN metinler ve bulgu açıklamaları
  js/sample.js       Örnek: Yıldız Ev & Yaşam depo performans raporu (kurgusal)
  js/app.js          Arayüz
mcp/                 MCP sunucusu (Node, stdio) ve CI komutu (cli.mjs)
ssms/                SSMS menü komutu ve tek dosyalık harita sayfası
vscode/              VS Code eklentisi (aynı çekirdek, esbuild ile tek dosya)
tests/               Otomatik testler (43 sorguluk diyalekt seti, kurallar, bulanık test, MCP)
docs/                Proje rehberi, MCP kurulumu
```

## Geliştirme

```bash
cd mcp && npm install && npm test     # çekirdek, kurallar, dayanıklılık, hız, kaçışlama, MCP
npm run web                           # http://localhost:8080 (güvenlik başlıklarıyla)
```

## Güvenlik ve gizlilik

- Sayfa dışarıya hiçbir istek atmaz: sıkı içerik güvenlik politikası (`web/_headers`), yazı tipleri depoda, ölçüm ya da analitik yok. Sorgu ve şema yalnız sayfanın belleğinde tutulur; adres çubuğuna konmaz, paylaşılabilir bağlantı yoktur.
- Sorgudan gelen her ad ve SQL parçası ekrana, SVG'ye ve Markdown belgeye kaçışlanarak yazılır (testte HTML ve betik denemeleriyle doğrulanır). Metin boyutu 10 MB ile sınırlıdır.
- MCP sunucusu yalnız başlatırken verilen klasörlerin altından `.sql`/`.txt` ve rapor katmanı dosyalarını (`.tmdl`, `.bim`, `.dtsx`, `.rdl`) okur; tek yazan araç yeni bir `.md` yazar, var olan dosyanın üzerine yazmaz.

## Lisans

Bu proje [Apache License 2.0](LICENSE) ile yayınlanır: açık kaynaktır.

- **Serbest:** Kişiler, okullar ve şirketler ücretsiz kullanabilir, değiştirebilir, dağıtabilir ve kendi ürünlerinde kullanabilir. İzin almak gerekmez.
- **Şartlar:** Dağıtılan kopyalarda lisans metni ve [NOTICE](NOTICE) dosyası korunur; değiştirilen dosyalarda değişiklik belirtilir. Lisans "Sorgu Haritası" adını ve logosunu kullanma hakkı vermez.
- **Garanti yok:** Yazılım olduğu gibi sunulur. Bağlayıcı olan İngilizce lisans metnidir.
- 14 Aralık 2026'dan önce yayımlanan kod ve paketler PolyForm Shield 1.0.0 ile yayınlanmıştı ve o lisansla kalır; bu tarihten itibaren yayımlanan her şey Apache-2.0'dır.
- Yazı tipleri (Bricolage Grotesque, IBM Plex) kendi lisanslarıyla `web/fonts/` içindedir (SIL OFL).

**Kurum içinde kullanım:** Kurulum paketleri (web zip'i, VS Code eklentisi, MCP/CLI kaynağı ve SHA256 özetleri) [Releases](https://github.com/ysfdurak/sorgu-haritasi/releases) sayfasında; adımlar [docs/KURULUM.md](docs/KURULUM.md). Tarayıcı sürümü sunucu gerektirmez; `web/` klasörünü kurumunuzun iç ağındaki herhangi bir web sunucusunda (IIS, nginx, Apache) yayınlamanız yeterlidir. Sorgular kullanıcının tarayıcısında kalır. MCP sunucusu her kullanıcının kendi bilgisayarında çalışır ve ağa çıkmaz.

Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: kurulumda yardımcı olabilir, kurumunuza özel ihtiyaçları birlikte değerlendirebiliriz. İletişim: iletisim@ysfdurak.com

Kullanıyorsanız iki dakikalık [kullanım notu](https://github.com/ysfdurak/sorgu-haritasi/issues/new?template=1-kullanim.yml) bırakmanız neyin geliştirileceğini belirliyor.

---

## English

Query Map reads a long SQL query or `.sql` script without running it and shows three things: how tables, CTEs and subqueries are joined (map), which source columns each output column comes from (column lineage), and the patterns that can silently drop or multiply rows (risks).

**Live:** https://sorgu-haritasi.ysfdurak.com/?lang=en

- Your query never leaves your computer: no database connection, nothing is executed, no server.
- Eight dialects: SQL Server (T-SQL), PostgreSQL, MySQL, Oracle, BigQuery, Snowflake, Databricks/Spark SQL, SQLite, detected automatically; dbt models (Jinja) are read too.
- **Map** with join types and conditions; tap a box to jump to its place in the SQL. List view on phones.
- **Two-way lineage:** where an output column comes from, step by step down to source columns; and which outputs and conditions a source column affects.
- **109 rules** such as missing join conditions, LEFT JOINs turned into INNER by WHERE, a later join or the outer query, `NOT IN` with NULLs, `= NULL`, incomplete GROUP BY, division by zero, integer division, NULL concatenation, `LAST_VALUE` frames, AND/OR precedence, non-sargable filters, end-of-day `BETWEEN`, one-to-many joins that double-count totals, `COUNT(CASE … ELSE 0 END)` that counts every row, conditions that can never or always be true, reversed `BETWEEN`, unreachable `CASE` branches, months grouped without the year; with a schema also integer averages, implicit conversions and non-unique `ROW_NUMBER` order. Each comes with a reason and a suggestion, nine with a ready **check query** that shows the problem in the data; the rules do not see the data.
- **Suggested rewrites** for 18 cases. One click applies only those that do not change the result (`NULLIF` for division by zero, `ORDER BY 2` → name, `YEAR(t) = 2026` → range on a date column in the schema), undoable and tested by running both versions in SQLite. Rewrites that may change the result are shown, not applied.
- **Quality score** per statement and file, and a **project scan**: read a whole folder of `.sql` files together, see who writes and who reads each table and what is affected (directly and indirectly) if a table or a column changes, metrics computed differently across files, and a business glossary from `MS_Description` / `COMMENT`. Power BI (`.tmdl`, `model.bim`, `.pbit`, Power Query inside `.pbix`), SSIS (`.dtsx`), SSRS (`.rdl`) and dbt `schema.yml` files are read with the SQL.
- **One chain (Chain tab):** give the SQL folder and the Power BI file together and click a visual: the number is traced step by step through the measure, Power Query steps, views, procedures and SSIS packages down to the source table, with the errors of each step shown where they belong. A column that cannot be traced is reported as untraced, never as a source.
- **Power BI semantic layer:** measures (DAX), relationships and report visuals; lineage from a SQL column to a Power BI column, measure and visual; unused measures and columns; 8 model rules. A **flow map** per table.
- **SSMS panel:** findings, map and columns next to the query, refreshed as you type ([setup](docs/KURULUM.md)).
- **SSMS menu command:** Tools → Query Map; findings in the Output window, map with an optional second command ([setup](docs/KURULUM.md)).
- **Table matrix:** in a folder scan, which table feeds which, with search and folder filters; each cell opens the files behind the link.
- **Team rules (optional, 106):** speed, design, naming and layout habits. Off by default and never counted as errors; turned on by group in the rule settings.
- **Version diff**, **Excel export**, a **CI quality gate** (`node mcp/cli.mjs folder --esik yuksek`) with a PR impact comment (`--degisen`), a team settings file (`.sorgu-haritasi.json`, SQLFluff `noqa` compatible), a ready **schema query** for 8 dialects and a **VS Code extension**.
- **Fault tolerant:** unknown parts are skipped and listed; SQL Server dynamic SQL built in pieces (`SET @sql += …`) is read without running it, and the part set at run time is marked, never guessed; queries inside procedure bodies are read one by one and temp tables are linked across statements.
- Optional schema (CREATE TABLE scripts or INFORMATION_SCHEMA.COLUMNS) resolves `SELECT *` and unqualified columns.
- Markdown document and SVG map export. The same core runs as a local MCP server for Claude.

### Licence

Released under the [Apache License 2.0](LICENSE): open source.

- **Free:** individuals, schools and companies may use it, change it, redistribute it and build it into their own products. No permission needed.
- **Conditions:** keep the licence text and the [NOTICE](NOTICE) file in copies you distribute and mark files you change. The licence does not grant use of the "Sorgu Haritası" name or logo.
- **No warranty:** provided as is.
- Code and packages published before 14 December 2026 were released under PolyForm Shield 1.0.0 and stay under that licence; everything published from that date on is Apache-2.0.

**Running it inside your organisation:** the browser version needs no server; publish the `web/` folder on any internal web server (IIS, nginx, Apache). Queries stay in the user's browser. The MCP server runs on each user's own computer and makes no network calls.

If your organisation uses it, I would be glad to hear from you: I can help with setup and discuss your needs. Contact: contact@ysfdurak.com

Using it? A two-minute [usage note](https://github.com/ysfdurak/sorgu-haritasi/issues/new?template=1-kullanim.yml) decides what gets improved next.
