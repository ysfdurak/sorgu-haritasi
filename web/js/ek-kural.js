// Ekip kuralları (0.14.0): sonucu değiştirmeyen hız, tasarım, adlandırma ve biçim kuralları. Kendiliğinden kapalıdır; ekip isterse
// hepsini ya da bir grubunu açar ("ek": true ya da "ek": ["bicim"]). Puana ve risk sayısına girmez: bunlar hata değil, ekibin yazım kararıdır.
// Aynı kural dosyada kırk yerde çıksa da tek bulgudur; yer sayısı ve satırları yazılır, düzeltmesi kırkını birden düzeltir.
import { tokenize } from './lexer.js';
import { walk, AGG } from './analyze.js';
import { adSaklimi } from './parser.js';

export const EK_GRUP = ['hiz', 'tasarim', 'ad', 'bicim'];
export const EK_GRUP_AD = { tr: { hiz: 'Hız', tasarim: 'Tasarım', ad: 'Adlandırma', bicim: 'Biçim' }, en: { hiz: 'Performance', tasarim: 'Design', ad: 'Naming', bicim: 'Style' } };
// kural: [grup, lehçe ('t' yalnız SQL Server, '*' hepsi), TR ad, TR neden, TR öneri, EN ad, EN neden, EN öneri]
export const EK = {
  // --- hız ---
  existsStar: ['hiz', '*', 'EXISTS içinde SELECT *', 'EXISTS yalnız kayıt var mı diye bakar; yıldız okuyana bütün sütunların gerektiğini düşündürür.', 'SELECT 1 yaz.', 'SELECT * inside EXISTS', 'EXISTS only checks whether a row is there; the star makes the reader think every column is needed.', 'Write SELECT 1.'],
  inSubquery: ['hiz', '*', 'IN içinde alt sorgu', 'Sonuç doğrudur. Alt sorgu çok satır döndürüyorsa eski sürümler bunu EXISTS kadar iyi planlamaz.', 'Alt sorgu büyükse EXISTS ile yaz.', 'Subquery inside IN', 'The result is right. When the subquery returns many rows, older versions plan it less well than EXISTS.', 'Use EXISTS if the subquery is large.'],
  notEqual: ['hiz', '*', 'Süzmede eşit değildir', '<> ve sabit listeli NOT IN neredeyse bütün satırları seçer; dizin işe yaramaz. Sütunda NULL varsa o satırlar da gelmez.', 'Aranan değerler azsa onları = ya da IN ile yaz.', 'Not-equal in a filter', '<> and NOT IN with a list keep almost every row, so an index does not help. Rows where the column is NULL are dropped as well.', 'If few values are wanted, name them with = or IN.'],
  orWhere: ['hiz', '*', "WHERE içinde OR", 'Farklı sütunları OR ile bağlayan süzgeçte tek bir dizin yetmez, tablo baştan sona okunabilir.', 'Yavaşsa iki sorguya bölüp UNION ALL ile birleştir; iki koşula birden uyan satırı bir kez al.', 'OR in WHERE', 'One index cannot serve a filter that joins different columns with OR, so the whole table may be read.', 'If it is slow, split it into two queries with UNION ALL and take rows that match both only once.'],
  tableVarJoin: ['hiz', 't', 'Tablo değişkeniyle birleştirme', 'SQL Server 2019 öncesi, tablo değişkeninde tek satır var sayar; çok satırda plan kötü seçilir.', 'Yüz satırı aşıyorsa geçici tablo (#) kullan.', 'Join with a table variable', 'Before SQL Server 2019 a table variable is assumed to hold one row, so the plan is poor when it holds many.', 'Use a temp table (#) above about a hundred rows.'],
  corrSub: ['hiz', '*', 'Her satırda çalışan alt sorgu', 'SELECT içindeki alt sorgu dıştaki satıra bağlı; her satır için yeniden çalışabilir.', 'Alt sorguyu GROUP BY ile önceden toplayıp LEFT JOIN ile bağla.', 'Subquery that runs per row', 'The subquery in SELECT depends on the outer row and may run again for each one.', 'Aggregate it once with GROUP BY and attach it with LEFT JOIN.'],
  udfRow: ['hiz', 't', 'Satır satır çalışan işlev', 'Kullanıcı tanımlı işlev her satırda ayrı çağrılır ve SQL Server 2019 öncesinde sorguyu tek çekirdeğe düşürür.', 'İfadeyi sorgunun içine yaz ya da satır içi tablo işlevi kullan.', 'Function called row by row', 'A user-defined scalar function is called for every row, and before SQL Server 2019 it also keeps the query on one core.', 'Write the expression in the query or use an inline table function.'],
  manyJoins: ['hiz', '*', 'Çok tablolu birleştirme', 'Sekizden çok birleştirmede veritabanı bütün sıraları deneyemez; plan şansa kalır.', 'Önce en çok süzülen tabloları bir ara adımda birleştir.', 'Query with many joins', 'With more than eight joins the database cannot try every order, so the plan is partly luck.', 'Join the most selective tables first in an intermediate step.'],
  aggDistinct: ['hiz', '*', 'Toplama içinde DISTINCT', 'Her grup için ayrı sıralama ya da özet tablosu kurulur. Birleştirme satırları çoğalttığı için yazılmışsa asıl sorun oradadır.', 'Satırlar neden yineleniyor, önce ona bak.', 'DISTINCT inside an aggregate', 'Each group needs its own sort or hash. If it is there because a join repeats rows, the join is the real problem.', 'First find out why the rows repeat.'],
  antiJoin: ['hiz', '*', 'Eşleşmeyenler LEFT JOIN ile aranıyor', 'Sonuç doğrudur. Önce bütün eşleşmeler kurulur, sonra atılır.', 'NOT EXISTS ile yaz; niyet de daha açık okunur.', 'Unmatched rows found with LEFT JOIN', 'The result is right, but every match is built first and then thrown away.', 'Write NOT EXISTS; the intent is also clearer.'],
  nestedView: ['hiz', '*', 'Görünümün içinde görünüm', 'İç içe görünümde hangi tabloların okunduğu görünmez ve gereksiz birleştirmeler taşınır.', 'Görünümü doğrudan tablolardan kur.', 'View inside a view', 'Nested views hide which tables are read and carry joins nobody needs.', 'Build the view straight from the tables.'],
  viewJoin: ['hiz', '*', 'Tablo ile görünüm birleştiriliyor', 'Görünümün içindeki birleştirmeler bu sorguya da eklenir; yavaşlığın nedeni burada görünmez.', 'Görünümün yalnız gereken tablosunu birleştir.', 'Table joined with a view', 'The joins inside the view are added to this query, and the cause of slowness is not visible here.', 'Join only the table you need from the view.'],
  fkNoIndex: ['hiz', '*', 'Dizini olmayan yabancı anahtar', 'Bu betikte yabancı anahtar sütunuyla başlayan dizin yok. Birleştirme ve üst kaydı silme tabloyu baştan sona okur.', 'Yabancı anahtar sütununa dizin ekle.', 'Foreign key without an index', 'This script has no index that starts with the foreign key column. Joins and deletes on the parent scan the table.', 'Add an index on the foreign key column.'],
  manyIndexes: ['hiz', '*', 'Tabloda çok dizin var', 'Her ekleme ve değişiklik bütün dizinleri de yazar.', 'Kullanılmayanları ve birbirini kapsayanları kaldır.', 'Many indexes on one table', 'Every insert and update writes all of them as well.', 'Remove the unused and overlapping ones.'],
  noClustered: ['hiz', 't', 'Kümelenmiş dizini olmayan tablo', 'Satırlar sırasız yığında durur; aralık okuması ve bakım pahalıdır.', 'Birincil anahtarı ya da en çok süzülen sütunu CLUSTERED yap.', 'Table without a clustered index', 'Rows sit in an unordered heap, which makes range reads and maintenance expensive.', 'Make the primary key or the most filtered column CLUSTERED.'],
  withRecompile: ['hiz', 't', 'WITH RECOMPILE ile yordam', 'Yordam her çağrıda baştan derlenir ve planı izlenemez.', 'Yalnız sorunlu sorguya OPTION (RECOMPILE) yaz.', 'Procedure WITH RECOMPILE', 'The procedure is compiled on every call and its plan cannot be tracked.', 'Put OPTION (RECOMPILE) on the one query that needs it.'],
  cursorUsed: ['hiz', 't', 'İmleç kullanımı', 'İmleç satırları tek tek işler; aynı iş çoğunlukla tek ifadeyle çok daha hızlı biter.', 'Tek UPDATE ya da INSERT … SELECT ile yazılabiliyor mu, bak.', 'Cursor used', 'A cursor handles rows one at a time; the same work usually finishes far faster as one statement.', 'See whether one UPDATE or INSERT … SELECT can do it.'],
  waitFor: ['hiz', 't', 'Bilerek bekletme', 'WAITFOR süresince bağlantı ve varsa kilitler tutulur.', 'Beklemeyi çağıran programa ya da zamanlanmış işe taşı.', 'Deliberate wait', 'WAITFOR holds the connection, and any locks, for the whole time.', 'Move the wait to the calling program or a scheduled job.'],
  queryHint: ['hiz', 't', 'Sorguya plan dayatma', 'Dizin, birleştirme ya da sorgu ipucu bugünkü veriye göre yazılır; veri değişince yavaşlatır.', 'İpucunu kaldırıp dene. Gerekliyse nedenini ve tarihini yanına yaz.', 'Plan forced by a hint', 'An index, join or query hint fits today\'s data and slows the query down when the data changes.', 'Try without it. If it is needed, note why and when beside it.'],
  selectInto: ['hiz', 't', 'SELECT INTO', 'Tablo türleri ve boş geçilebilirlik sorgudan türetilir; dizin ve kısıt taşınmaz.', 'Kalıcı tabloyu CREATE TABLE ile kur, sonra doldur.', 'SELECT INTO', 'Column types and nullability come from the query; indexes and constraints are not carried over.', 'Create permanent tables with CREATE TABLE, then fill them.'],
  ddlDml: ['hiz', 't', 'Yordamda tanım ile veri karışık', 'Veri ifadelerinin arasında tablo kurulunca yordam çalışırken yeniden derlenir.', 'Geçici tabloların hepsini yordamın başında kur.', 'DDL mixed with DML in a procedure', 'Creating tables between data statements makes the procedure recompile while it runs.', 'Create all temp tables at the top of the procedure.'],
  linkedServer: ['hiz', 't', 'Başka sunucudan okuma', 'Süzgeç uzaktaki sunucuya gitmeyebilir; bütün tablo ağdan taşınır.', 'OPENQUERY içinde süz ya da veriyi önceden yerel tabloya al.', 'Reading from another server', 'The filter may not be sent to the remote server, so the whole table crosses the network.', 'Filter inside OPENQUERY or copy the data to a local table first.'],
  paramChanged: ['hiz', 't', 'Değeri değiştirilen parametre', 'Plan, çağrıda gelen değere göre kurulur; sorgu değiştirilmiş değerle çalışır.', 'Yeni değeri yerel değişkende tut ya da varsayılanı parametrede yaz.', 'Parameter overwritten', 'The plan is built for the value passed in, but the query runs with the changed one.', 'Keep the new value in a local variable or set a default on the parameter.'],
  getdateTwice: ['hiz', 't', 'Günün saati birkaç kez okunuyor', 'Aynı yordamda her GETDATE() başka bir an döndürür; gece yarısında iki ayrı gün çıkabilir.', 'Başta bir değişkene al, hep onu kullan.', 'Current time read several times', 'Each GETDATE() in the procedure returns a different moment; around midnight that can be two different days.', 'Read it once into a variable and use that.'],
  noCount: ['hiz', 't', 'SET NOCOUNT ON yok', 'Her ifade için "n satır etkilendi" iletisi gider; döngüde ağ trafiği olur, bazı programlar bunu sonuç sanır.', 'Yordamın ilk satırına SET NOCOUNT ON yaz.', 'SET NOCOUNT ON missing', 'Every statement sends an "n rows affected" message; in a loop that is network traffic, and some programs take it for a result.', 'Put SET NOCOUNT ON on the first line of the procedure.'],
  noCompression: ['hiz', 't', 'Sıkıştırma seçeneği yazılmamış', 'Büyük tabloda sayfa sıkıştırma okumayı azaltır; yazılmamışsa kapalıdır.', 'Büyük tabloda WITH (DATA_COMPRESSION = PAGE) dene.', 'Compression not stated', 'Page compression cuts reads on a large table; when it is not written it is off.', 'Try WITH (DATA_COMPRESSION = PAGE) on large tables.'],
  fullText: ['hiz', 't', 'Tam metin araması', 'CONTAINS ve FREETEXT tam metin dizini ister; dizin güncellenene kadar yeni kayıt bulunmaz.', 'Dizinin güncelleme aralığını denetle.', 'Full-text search', 'CONTAINS and FREETEXT need a full-text index, and new rows are not found until it catches up.', 'Check how often that index is updated.'],
  infoSchema: ['hiz', 't', 'INFORMATION_SCHEMA kullanımı', 'SQL Server\'da bazı nesneleri eksik gösterir; şema adı için güvenilir kaynak sayılmaz.', 'sys.tables, sys.columns gibi sistem görünümlerini kullan.', 'INFORMATION_SCHEMA used', 'In SQL Server it leaves out some objects and is not the reliable source for schema names.', 'Use system views such as sys.tables and sys.columns.'],
  isolationSet: ['hiz', 't', 'Yalıtım düzeyi değiştiriliyor', 'Ayar bağlantının sonuna kadar sürer; sonraki sorgular da etkilenir.', 'Yordam içinde kullan ya da sonunda eski düzeye dön.', 'Isolation level changed', 'The setting lasts until the connection ends and affects later queries too.', 'Use it inside a procedure, or set it back at the end.'],
  wideKey: ['hiz', 't', 'Geniş birincil anahtar', 'Anahtar öteki bütün dizinlerde de saklanır. GUID ayrıca sayfaları böler.', 'Dar bir sayı anahtar kullan, GUID\'i UNIQUE sütun olarak tut.', 'Wide primary key', 'The key is stored in every other index as well. A GUID also splits pages.', 'Use a narrow numeric key and keep the GUID in a UNIQUE column.'],
  rangeWritten: ['hiz', '*', 'RANGE ile pencere', 'RANGE eşit sıra değerlerini birlikte toplar ve SQL Server\'da diskte çalışır; ROWS bellekte kalır.', 'Satır satır yürüyen toplamda ROWS yaz. Aynı sıradaki satırlar varsa ara sonuç değişir.', 'Window with RANGE', 'RANGE adds rows with equal order values together and works on disk in SQL Server; ROWS stays in memory.', 'Use ROWS for a row-by-row running total. Interim results change when order values repeat.'],
  indexOverlap: ['hiz', '*', 'Birbirini kapsayan dizinler', 'Kısa dizinin sütunları uzun dizinin başında zaten var; kısa olan çoğunlukla gereksiz yazma getirir.', 'Uzun olan yetiyorsa kısayı sil.', 'Overlapping indexes', 'The short index is already the start of the longer one, so it mostly adds writes.', 'Drop the short one if the longer one is enough.'],
  // --- tasarım ---
  noTryCatch: ['tasarim', 't', 'Hata yakalaması olmayan yordam', 'Veri yazan yordamda TRY … CATCH yok; hata olunca kalan satırlar çalışmayı sürdürebilir.', 'Yazan bölümü BEGIN TRY … BEGIN CATCH içine al.', 'Procedure without error handling', 'The procedure writes data without TRY … CATCH; after an error the remaining lines may still run.', 'Put the writing part inside BEGIN TRY … BEGIN CATCH.'],
  noTran: ['tasarim', 't', 'İşlemsiz birden çok yazma', 'İkinci yazma hata verirse birincisi kalır; veri yarım güncellenir.', 'Birbirine bağlı yazmaları tek işlemde topla.', 'Several writes without a transaction', 'If the second write fails the first one stays, leaving the data half updated.', 'Put related writes in one transaction.'],
  xactAbort: ['tasarim', 't', 'SET XACT_ABORT ON yok', 'Zaman aşımında ya da iptalde işlem açık kalabilir ve kilitler tutulur.', 'İşlem açan yordamın başına SET XACT_ABORT ON yaz.', 'SET XACT_ABORT ON missing', 'After a timeout or cancel the transaction can stay open and keep its locks.', 'Put SET XACT_ABORT ON at the top of a procedure that opens a transaction.'],
  moneyType: ['tasarim', 't', 'MONEY türü', 'MONEY dört ondalık tutar; bölme ve çarpmada ara sonuç kırpılır.', 'decimal(19, 4) gibi açık duyarlık yaz.', 'MONEY type', 'MONEY keeps four decimals and cuts intermediate results in division and multiplication.', 'Write an explicit precision such as decimal(19, 4).'],
  variantType: ['tasarim', 't', 'sql_variant türü', 'Karşılaştırma ve sıralama değerin iç türüne göre değişir; raporlama araçları çoğunlukla okuyamaz.', 'Asıl türde ayrı sütunlar kullan.', 'sql_variant type', 'Comparison and sorting depend on the inner type, and reporting tools often cannot read it.', 'Use separate columns with real types.'],
  approxType: ['tasarim', '*', 'Yaklaşık sayı türü', 'FLOAT ve REAL ondalıkları tam saklamaz: 0,1 + 0,2 = 0,3 yanlış çıkar.', 'Karşılaştırılan ya da toplanan değeri DECIMAL yap.', 'Approximate number type', 'FLOAT and REAL do not store decimals exactly: 0.1 + 0.2 = 0.3 is false.', 'Use DECIMAL for values that are compared or summed.'],
  longChar: ['tasarim', '*', 'Uzun sabit boylu metin', 'CHAR kısa değeri boşlukla doldurur; yer kaplar ve karşılaştırmada şaşırtır.', 'Boyu değişen metinde VARCHAR kullan.', 'Long fixed-length text', 'CHAR pads short values with spaces, which costs space and surprises comparisons.', 'Use VARCHAR for text of varying length.'],
  shortVarchar: ['tasarim', '*', 'Bir iki karakterlik VARCHAR', 'Uzunluk bilgisi için iki bayt daha tutulur; değerin kendisinden büyüktür.', 'CHAR(1) ya da CHAR(2) yaz.', 'VARCHAR of one or two characters', 'Two extra bytes hold the length, more than the value itself.', 'Write CHAR(1) or CHAR(2).'],
  nullNotWritten: ['tasarim', '*', 'NULL ya da NOT NULL yazılmamış sütun', 'Boş geçilip geçilemeyeceği oturum ayarına bağlı kalır ve okuyan bilemez.', 'Her sütuna NULL ya da NOT NULL yaz.', 'Column without NULL or NOT NULL', 'Whether it accepts NULL depends on a session setting, and the reader cannot tell.', 'Write NULL or NOT NULL on every column.'],
  unnamedConstraint: ['tasarim', 't', 'Adı yazılmamış kısıt', 'SQL Server her kurulumda rastgele bir ad verir; sonraki betik kısıtı adıyla bulamaz.', 'CONSTRAINT PK_Tablo gibi bir ad ver.', 'Constraint without a name', 'SQL Server makes up a random name in every install, so a later script cannot find it by name.', 'Name it, for example CONSTRAINT PK_Table.'],
  indexKind: ['tasarim', 't', 'Türü yazılmamış dizin', 'Yazılmayınca NONCLUSTERED kurulur; okuyan bunu bilmek zorunda kalır.', 'CLUSTERED ya da NONCLUSTERED yaz.', 'Index kind not stated', 'NONCLUSTERED is assumed; the reader has to know that.', 'Write CLUSTERED or NONCLUSTERED.'],
  crossDb: ['tasarim', 't', 'Veritabanı adı yazılmış nesne', 'Veritabanı başka adla kurulunca (test, yedek) sorgu çalışmaz ya da yanlış veritabanını okur.', 'Synonym tanımla ve sorguda onu kullan.', 'Object with a database name', 'When the database is restored under another name (test, backup) the query fails or reads the wrong one.', 'Define a synonym and use that in the query.'],
  insertExec: ['tasarim', 't', 'INSERT … EXEC', 'İç içe kullanılamaz ve yordam bir sütun ekleyince hata verir.', 'Yordam yerine tablo döndüren işlev kullan ya da sonucu geçici tabloyla paylaş.', 'INSERT … EXEC', 'It cannot be nested, and it breaks when the procedure adds a column.', 'Use a table function, or share the result through a temp table.'],
  execString: ['tasarim', 't', 'EXEC ile metin çalıştırma', 'Değerler metne yapıştırılmak zorunda kalır; plan da yeniden kullanılmaz.', 'sys.sp_executesql ile parametre geçir.', 'Text run with EXEC', 'Values have to be pasted into the text, and the plan is not reused.', 'Pass parameters with sys.sp_executesql.'],
  dynamicSql: ['tasarim', 't', 'Dinamik SQL', 'Metin olarak çalışan sorgunun yetkisi yordamdan gelmez ve bağımlılıkları görünmez.', 'Düz sorgu yetiyorsa onu yaz; gerekiyorsa yetkiyi EXECUTE AS ile belirle.', 'Dynamic SQL', 'A query run as text does not get its rights from the procedure, and its dependencies are hidden.', 'Use a plain query if it is enough; otherwise set the rights with EXECUTE AS.'],
  noReturn: ['tasarim', 't', 'Dönüş değeri vermeyen yordam', 'Çağıran, işin başarıyla bittiğini dönüş değerinden anlayamaz.', 'Sona RETURN 0, hata yolunda başka bir sayı yaz.', 'Procedure without a return value', 'The caller cannot tell from the return value whether the work finished.', 'End with RETURN 0 and use another number on failure.'],
  returnIgnored: ['tasarim', 't', 'Dönüş değeri okunmayan çağrı', 'Yordam hata kodu döndürse de burada fark edilmez.', 'EXEC @sonuc = … yaz ve sonucu denetle.', 'Return value not read', 'An error code from the procedure goes unnoticed here.', 'Write EXEC @result = … and check it.'],
  gotoUsed: ['tasarim', 't', 'GOTO', 'Akış yukarıdan aşağı okunamaz; araya eklenen satır atlanabilir.', 'IF, WHILE ya da TRY … CATCH ile yaz.', 'GOTO', 'The flow no longer reads top to bottom, and a line added in between may be skipped.', 'Use IF, WHILE or TRY … CATCH.'],
  tempCollation: ['tasarim', 't', 'Geçici tabloda harf düzeni yazılmamış', 'Metin sütunu tempdb\'nin harf düzenini alır; ana tabloyla karşılaştırınca "collation conflict" hatası çıkabilir.', 'Metin sütununa COLLATE DATABASE_DEFAULT yaz.', 'Temp table without a collation', 'A text column takes the collation of tempdb; comparing it with the main table can raise a collation conflict.', 'Add COLLATE DATABASE_DEFAULT to text columns.'],
  ownCollation: ['tasarim', 't', 'Sütuna özel harf düzeni', 'Veritabanından farklı harf düzeni, karşılaştırmada hata ya da dizinsiz okuma getirir.', 'Bilerek değilse COLLATE bölümünü kaldır.', 'Column with its own collation', 'A collation that differs from the database brings errors or unindexed reads in comparisons.', 'Remove COLLATE unless it is intended.'],
  notForRepl: ['tasarim', 't', 'NOT FOR REPLICATION', 'Çoğaltma yoksa etkisi yoktur; yabancı anahtarı ise "güvenilmez" yapar ve plan kötüleşir.', 'Çoğaltma kullanılmıyorsa kaldır.', 'NOT FOR REPLICATION', 'Without replication it has no use, and it leaves a foreign key untrusted, which hurts plans.', 'Remove it if replication is not used.'],
  sameColType: ['tasarim', '*', 'Aynı adlı sütun farklı türde', 'Bu iki tablo bu sütundan bağlanınca gizli tür dönüşümü olur ya da değer kırpılır.', 'Türleri ve uzunlukları eşitle.', 'Same column name, different type', 'Joining the two tables on this column forces a hidden conversion or cuts the value.', 'Make the types and lengths equal.'],
  onlyIdentity: ['tasarim', 't', 'Tekilliği yalnız sıra numarasında olan tablo', 'Aynı kayıt iki kez girilebilir; sıra numarası bunu engellemez.', 'İşin kendi anahtarına (kod, belge no) UNIQUE kısıt ekle.', 'Unique only by its identity number', 'The same record can be entered twice; the running number does not prevent that.', 'Add a UNIQUE constraint on the business key (code, document no).'],
  pkUpdate: ['tasarim', '*', 'Birincil anahtar güncelleniyor', 'Bağlı tablolar ve bütün dizinler de değişir; bağlı kayıt varsa hata verir.', 'Değişebilen değeri anahtar yapma.', 'Primary key updated', 'Related tables and every index change too, and it fails when child rows exist.', 'Do not use a value that can change as the key.'],
  printUsed: ['tasarim', 't', 'PRINT bırakılmış', 'İleti çağıran programa gider; çoğunlukla denemeden kalmıştır.', 'Kaldır ya da günlük tablosuna yaz.', 'PRINT left in', 'The message goes to the calling program; it is usually left from testing.', 'Remove it or write to a log table.'],
  objectProperty: ['tasarim', 't', 'OBJECTPROPERTY', 'Nesnenin şemasını ve kilidini gözetmez, eski bir yoldur.', 'sys.objects, sys.tables gibi görünümlerden oku.', 'OBJECTPROPERTY', 'It is an older route that ignores the schema lock of the object.', 'Read it from views such as sys.objects or sys.tables.'],
  starAny: ['tasarim', '*', 'SELECT * (sonuçta)', 'Tabloya sütun eklenince sonuç genişler; okuyan program ya da rapor bozulabilir.', 'Gereken sütunları yaz.', 'SELECT * in the final result', 'When a column is added to the table the result grows, and the program or report that reads it may break.', 'List the columns you need.'],
  oneRowGuess: ['tasarim', '*', 'Tek satır döneceği belli olmayan alt sorgu', 'Bağlı alt sorgu birden çok satır döndürürse sorgu çalışırken hata verir.', 'MAX, MIN ya da TOP (1) … ORDER BY ile tek satıra indir.', 'Subquery that may return several rows', 'If the correlated subquery returns more than one row the query fails at run time.', 'Reduce it to one row with MAX, MIN or TOP (1) … ORDER BY.'],
  cursorNotFreed: ['tasarim', 't', 'Kapatılmayan yerel imleç', 'Yerel imleç yordam bitince silinir, ama o zamana kadar belleği ve kilitleri tutar.', 'İş bitince CLOSE ve DEALLOCATE yaz.', 'Local cursor not freed', 'A local cursor goes away when the procedure ends, but until then it holds memory and locks.', 'Write CLOSE and DEALLOCATE once it is done.'],
  cursorTwice: ['tasarim', 't', 'Aynı imleç adı iki kez', 'İkinci tanım, ilki silinmemişse hata verir; okuyan hangisi olduğunu karıştırır.', 'İkinci imlece ayrı ad ver.', 'Cursor name used twice', 'The second declaration fails if the first was not freed, and the reader mixes them up.', 'Give the second cursor its own name.'],
  cursorStatic: ['hiz', 't', 'STATIC imleç', 'Bütün satırlar önce tempdb\'ye kopyalanır.', 'Yalnız ileri okunuyorsa FAST_FORWARD dene.', 'STATIC cursor', 'All rows are copied to tempdb first.', 'Try FAST_FORWARD if it only reads forward.'],
  dateSetting: ['tasarim', 't', 'Tarih ayarı değiştiriliyor', 'DATEFORMAT ya da DATEFIRST oturum boyunca sürer; sonraki sorguların tarihi ve hafta günü değişir.', "Tarihi '20261231' biçiminde yaz, hafta gününü @@DATEFIRST ile hesapla.", 'Date setting changed', 'DATEFORMAT or DATEFIRST lasts for the session and changes dates and weekdays in later queries.', "Write dates as '20261231' and compute weekdays with @@DATEFIRST."],
  // --- adlandırma ---
  noSchema: ['ad', 't', 'Şema adı yazılmamış nesne', 'Önce kullanıcının kendi şemasına bakılır; başka kullanıcı başka tabloyu okuyabilir ve plan paylaşılmaz.', 'dbo.Tablo gibi şemasıyla yaz.', 'Object without a schema name', 'The user\'s own schema is searched first, so another user may read another table and plans are not shared.', 'Write it with its schema, such as dbo.Table.'],
  fnPrefix: ['ad', 't', 'fn_ ile başlayan işlev', 'fn_ SQL Server\'ın kendi işlevlerinin önekidir.', 'Öneksiz ya da ekibe özgü bir önekle adlandır.', 'Function name with fn_', 'fn_ is the prefix of SQL Server\'s own functions.', 'Use no prefix or one of your own.'],
  typePrefix: ['ad', '*', 'Türü adında yazan nesne', 'tbl ya da vw öneki, tablo bir gün görünüme çevrilince yanıltır.', 'Öneki bırak: tblMusteri yerine Musteri.', 'Object named after its kind', 'A tbl or vw prefix misleads once the table is turned into a view.', 'Drop the prefix: Customer rather than tblCustomer.'],
  shortAlias: ['ad', '*', 'Tek harfli takma ad', 'Uzun sorguda a, b, c neyin ne olduğunu söylemez.', 'Tablonun adından iki üç harf kullan.', 'One-letter alias', 'In a long query a, b, c do not say what is what.', 'Use two or three letters from the table name.'],
  noAlias: ['ad', '*', 'Takma adı olmayan tablo', 'Birden çok tablolu sorguda sütunlar uzun adla yazılır ya da hangi tablodan geldiği belli olmaz.', 'Her tabloya kısa ve anlamlı takma ad ver.', 'Table without an alias', 'With several tables the columns need long names or do not show which table they come from.', 'Give each table a short, meaningful alias.'],
  shortVar: ['ad', 't', 'Tek harfli değişken', 'Değerin ne olduğu adından anlaşılmaz.', 'İşini söyleyen bir ad ver.', 'One-letter variable', 'The name does not say what the value is.', 'Give it a name that tells its purpose.'],
  reservedName: ['ad', '*', 'Ayrılmış sözcükle adlandırma', 'Ad her kullanımda tırnak ya da köşeli ayraç ister; unutulunca sorgu hata verir.', 'Ayrılmış olmayan bir ad seç.', 'Reserved word as a name', 'The name needs quotes or brackets every time, and the query fails when they are forgotten.', 'Choose a name that is not reserved.'],
  spaceName: ['ad', '*', 'Boşluk ya da özel işaretli ad', 'Her kullanımda tırnak gerekir, dışa aktarımda sorun çıkar.', 'Harf, rakam ve alt çizgi kullan.', 'Name with a space or symbol', 'It needs quotes every time and causes trouble on export.', 'Use letters, digits and underscores.'],
  digitName: ['ad', '*', 'Adının sonunda sayı olan tablo', 'Satis2024 gibi yıla bölünmüş tablolar her yıl yeni sorgu ister.', 'Tek tablo kullan, yılı sütun yap.', 'Table name ending in digits', 'Tables split by year, such as Sales2024, need a new query every year.', 'Use one table with a year column.'],
  varCase: ['ad', 't', 'Değişken farklı harflerle yazılmış', 'Büyük küçük harf ayıran sunucuda ayrı değişken sayılır, sorgu hata verir.', 'Her yerde tanımdaki gibi yaz.', 'Variable written in different case', 'On a case-sensitive server it counts as another variable and the query fails.', 'Write it as it was declared.'],
  longColName: ['ad', 't', 'Üç parçalı sütun adı', 'SELECT dbo.Tablo.Sutun yazımı kullanımdan kalkıyor.', 'Takma ad ver: t.Sutun.', 'Three-part column name', 'SELECT dbo.Table.Column is being retired.', 'Use an alias: t.Column.'],
  ordinalParam: ['ad', 't', 'Adı yazılmamış parametre', 'Yordama araya yeni parametre eklenince değerler yanlış yere gider.', '@ad = değer biçiminde yaz.', 'Parameter without its name', 'When a parameter is added in the middle the values land in the wrong place.', 'Write @name = value.'],
  aliasEquals: ['ad', 't', 'Eşittir ile takma ad', 'SELECT ad = sütun yazımı yalnız SQL Server\'da vardır ve karşılaştırma gibi okunur.', 'sütun AS ad yaz.', 'Alias written with equals', 'SELECT name = column exists only in SQL Server and reads like a comparison.', 'Write column AS name.'],
  strAlias: ['ad', 't', 'Tırnak içinde takma ad', 'Tek tırnaklı ad metin sabiti gibi okunur; ORDER BY içinde de sabit sayılır.', 'Tırnaksız ya da [köşeli ayraçla] yaz.', 'Alias in single quotes', 'A name in single quotes reads like a text value, and ORDER BY treats it as one.', 'Write it without quotes or in [brackets].'],
  colNoName: ['ad', '*', 'Adı olmayan hesaplanmış sütun', 'Programlar ve raporlar adı olmayan sütunu okuyamaz.', 'AS ile ad ver.', 'Computed column without a name', 'Programs and reports cannot read a column that has no name.', 'Name it with AS.'],
  selfAlias: ['ad', '*', 'Kendi adını alan sütun', 'ad AS ad hiçbir şeyi değiştirmez.', 'AS bölümünü sil.', 'Column aliased to its own name', 'name AS name changes nothing.', 'Remove the AS part.'],
  aliasNoAs: ['ad', '*', 'AS yazılmamış takma ad', 'Unutulan virgül fark edilmez: SELECT ad soyad tek sütun döndürür.', 'Takma addan önce AS yaz.', 'Alias without AS', 'A forgotten comma goes unnoticed: SELECT first last returns one column.', 'Write AS before the alias.'],
  // --- biçim ---
  keywordCase: ['bicim', '*', 'Anahtar sözcüklerde harf düzeni', 'Aynı betikte select ile SELECT karışınca göz yapıyı daha zor ayırır.', 'Hepsini aynı biçimde yaz.', 'Keyword case', 'Mixing select and SELECT in one script makes the structure harder to see.', 'Write them all the same way.'],
  semicolon: ['bicim', 't', 'Noktalı virgül yok', 'WITH ve MERGE gibi ifadeler önceki ifadenin kapanmasını ister; sonraki sürümler hepsinde isteyebilir.', 'Her ifadeyi ; ile bitir.', 'Missing semicolon', 'Statements such as WITH and MERGE need the previous one closed, and later versions may require it everywhere.', 'End every statement with a semicolon.'],
  neqForm: ['bicim', '*', '!= yazımı', 'Standart yazım <> işaretidir.', '<> yaz.', '!= used', 'The standard form is <>.', 'Write <>.'],
  topParen: ['bicim', 't', "Ayraçsız TOP", 'INSERT, UPDATE ve DELETE içinde ayraç zorunludur; tek biçim karışıklığı önler.', 'TOP (10) yaz.', 'TOP without parentheses', 'They are required in INSERT, UPDATE and DELETE; one form avoids confusion.', 'Write TOP (10).'],
  noBegin: ['bicim', 't', 'BEGIN … END olmayan IF ya da WHILE', 'Sonradan eklenen ikinci satır koşulun dışında kalır.', 'Tek satırda da BEGIN … END yaz.', 'IF or WHILE without BEGIN … END', 'A second line added later falls outside the condition.', 'Write BEGIN … END even for one line.'],
  procNoBegin: ['bicim', 't', 'Gövdesi BEGIN … END içinde olmayan yordam', 'Yordamın nerede bittiği görünmez; GO unutulursa sonraki betik de içine girer.', 'Gövdeyi BEGIN … END içine al.', 'Procedure body without BEGIN … END', 'It is not clear where the procedure ends; without GO the next script becomes part of it.', 'Wrap the body in BEGIN … END.'],
  commaJoin: ['bicim', '*', 'Virgülle birleştirme', 'Bağ koşulu WHERE içinde kaybolur; biri silinince bütün satırlar çarpılır.', 'INNER JOIN … ON yaz.', 'Join with a comma', 'The join condition gets lost in WHERE; if it is deleted the rows multiply.', 'Write INNER JOIN … ON.'],
  rightJoin: ['bicim', '*', 'RIGHT JOIN', 'Ana tablo sonda kalır; okuyan sorguyu tersten kurar.', 'Tabloların yerini değiştirip LEFT JOIN yaz.', 'RIGHT JOIN', 'The main table comes last and the reader has to work backwards.', 'Swap the tables and write LEFT JOIN.'],
  caseNoElse: ['bicim', '*', 'ELSE yazılmamış CASE', 'Hiçbir koşula uymayan satırda NULL döner; bilerek mi belli olmaz.', 'ELSE ile ne döneceğini yaz.', 'CASE without ELSE', 'Rows that match nothing return NULL, and it is not clear whether that is intended.', 'State the value with ELSE.'],
  elseNull: ['bicim', '*', 'Gereksiz ELSE NULL', 'ELSE yazılmayınca da NULL döner.', 'ELSE NULL bölümünü sil.', 'Redundant ELSE NULL', 'NULL is returned without it as well.', 'Remove ELSE NULL.'],
  nestedCase: ['bicim', '*', 'İç içe CASE', 'Hangi koşulun hangi ELSE ile eşleştiği zor okunur.', 'Dalları tek CASE altında topla.', 'Nested CASE', 'It is hard to see which ELSE belongs to which condition.', 'Put the branches in one CASE.'],
  caseCoalesce: ['bicim', '*', 'COALESCE yerine CASE', 'CASE WHEN a IS NULL THEN b ELSE a END ile COALESCE(a, b) aynıdır.', 'COALESCE yaz.', 'CASE instead of COALESCE', 'CASE WHEN a IS NULL THEN b ELSE a END is the same as COALESCE(a, b).', 'Write COALESCE.'],
  castMix: ['bicim', '*', 'Tür dönüşümü iki biçimde', 'Aynı betikte CAST, CONVERT ve :: karışık.', 'Birini seç; taşınabilir olan CAST.', 'Conversion written two ways', 'CAST, CONVERT and :: are mixed in one script.', 'Pick one; CAST is the portable form.'],
  nullFnMix: ['bicim', '*', 'Boş değer işlevi iki biçimde', 'ISNULL, IFNULL ya da NVL ile COALESCE aynı betikte; dönen tür farklı olabilir.', 'Birini seç; standart olan COALESCE.', 'NULL function written two ways', 'ISNULL, IFNULL or NVL is mixed with COALESCE, and the returned type may differ.', 'Pick one; COALESCE is the standard form.'],
  usingJoin: ['bicim', '*', 'USING ile birleştirme', 'Üçüncü tablo eklenince hangi sütunun kullanıldığı belirsizleşir.', 'ON ile açıkça yaz.', 'Join with USING', 'Once a third table joins, it is unclear which column is used.', 'Write it out with ON.'],
  distinctParen: ['bicim', '*', 'DISTINCT (…)', 'DISTINCT işlev değildir; ayraç yalnız ilk sütunu tekilleştiriyor sanılır, oysa bütün satıra bakar.', 'Ayraçları kaldır.', 'DISTINCT (…)', 'DISTINCT is not a function; the parentheses suggest only the first column counts, but the whole row does.', 'Remove the parentheses.'],
  joinSubquery: ['bicim', '*', 'JOIN içinde alt sorgu', 'Uzun alt sorgu birleştirmenin okunmasını böler.', 'WITH ile adlandırılmış adıma taşı.', 'Subquery inside JOIN', 'A long subquery breaks up the join.', 'Move it to a named step in WITH.'],
  cursorOld: ['bicim', 't', 'Eski imleç yazımı', 'INSENSITIVE ve SCROLL öne yazılınca LOCAL gibi seçenekler kullanılamaz.', 'DECLARE ad CURSOR LOCAL STATIC … biçiminde yaz.', 'Old cursor form', 'With INSENSITIVE or SCROLL in front, options such as LOCAL cannot be used.', 'Write DECLARE name CURSOR LOCAL STATIC …'],
  cursorScope: ['bicim', 't', 'Kapsamı yazılmamış imleç', 'Ayara göre imleç genel olur; aynı adlı ikinci imleç hata verir.', 'LOCAL yaz.', 'Cursor scope not stated', 'Depending on a setting the cursor is global, and a second one with the same name fails.', 'Write LOCAL.'],
  trailingSpace: ['bicim', '*', 'Satır sonunda boşluk', 'Sürüm karşılaştırmasında değişmemiş satır değişmiş görünür.', 'Sondaki boşlukları sil.', 'Trailing spaces', 'In a version comparison an unchanged line looks changed.', 'Remove the spaces at the end.'],
  tabMix: ['bicim', '*', 'Sekme ve boşluk karışık', 'Girinti her düzenleyicide başka görünür.', 'Girintide birini kullan.', 'Tabs and spaces mixed', 'The indent looks different in every editor.', 'Use one of them for indenting.'],
  longLine: ['bicim', '*', 'Uzun satır', '150 karakteri aşan satır ekrana ve karşılaştırma penceresine sığmaz.', 'Satırı virgül ya da AND yerinden böl.', 'Long line', 'A line over 150 characters does not fit the screen or a diff window.', 'Break it at a comma or AND.'],
  commaPlace: ['bicim', '*', 'Virgülün yeri karışık', 'Bazı satırlarda başta, bazılarında sonda.', 'Birini seç.', 'Comma position mixed', 'At the start of some lines and at the end of others.', 'Pick one.'],
  emptyStatement: ['bicim', '*', 'Boş ifade', 'Art arda ; ya da GO bir şey çalıştırmaz.', 'Fazlasını sil.', 'Empty statement', 'Repeated ; or GO runs nothing.', 'Remove the extra one.'],
  blankLines: ['bicim', '*', 'Art arda boş satırlar', 'Betik gereksiz uzar.', 'En çok iki boş satır bırak.', 'Repeated blank lines', 'They make the script longer for no reason.', 'Keep at most two.'],
};
export const EK_ADLAR = { tr: Object.fromEntries(Object.entries(EK).map(([k, v]) => [k, v[2]])), en: Object.fromEntries(Object.entries(EK).map(([k, v]) => [k, v[5]])) };
/** Hangi ekip kuralları açık: "ek": true | "hepsi" | ["bicim", "noSchema"] ve "kurallar": { "noSchema": "acik" } */
export function ekAcik(cfg) {
  const s = new Set(); if (!cfg) return s;
  const e = cfg.ek === true ? ['hepsi'] : [].concat(cfg.ek || []);
  for (const k of Object.keys(EK)) if (e.includes('hepsi') || e.includes('all') || e.includes(EK[k][0]) || e.includes(k) || (cfg.rules && cfg.rules.has(k) && cfg.rules.get(k) !== 'off') || (cfg.acik && cfg.acik.has(k))) s.add(k);
  if (cfg.rules) for (const [k, v] of cfg.rules) if (v === 'off') s.delete(k);
  return s;
}
export function ekMetin(f, lang = 'tr') {
  const m = EK[f.rule], en = lang === 'en', p = f.params || {}, n = p.n || 1;
  const yer = n > 1 ? (en ? ` (${n} places)` : ` (${n} yerde)`) : '', satir = (p.lines || []).length > 1 ? (en ? ` Lines: ${p.lines.join(', ')}${p.more ? ' …' : ''}.` : ` Satırlar: ${p.lines.join(', ')}${p.more ? ' …' : ''}.`) : '';
  return { title: `${m[en ? 5 : 2]}${p.x ? `: ${p.x}` : ''}${yer}`, why: m[en ? 6 : 3] + satir, fix: m[en ? 7 : 4] };
}

const SOZCUK = new Set('SELECT FROM WHERE JOIN INNER LEFT RIGHT FULL OUTER CROSS ON AND OR NOT IN IS NULL EXISTS BETWEEN LIKE GROUP ORDER BY HAVING UNION ALL EXCEPT INTERSECT DISTINCT AS CASE WHEN THEN ELSE END INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW PROCEDURE FUNCTION TRIGGER PRIMARY FOREIGN KEY REFERENCES CONSTRAINT UNIQUE CHECK DEFAULT BEGIN DECLARE IF WHILE RETURN EXEC EXECUTE WITH ASC DESC TOP MERGE USING TRUNCATE'.split(' '));
const ESAD = { integer: 'int', int4: 'int', int8: 'bigint', int2: 'smallint', bool: 'boolean', float8: 'double', 'varchar2': 'varchar', number: 'numeric', decimal: 'numeric' };
const KISIT = /^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|INDEX|PERIOD|KEY|EXCLUDE|LIKE)$/;
const YAZAN = /^(INSERT|UPDATE|DELETE|MERGE)$/;
const SISTEM = /^(sys|information_schema|inserted|deleted|dual)$/i;

export function ekKurallar(res, acik) {
  if (!acik || !acik.size) return [];
  // Lehçe tahminse SQL Server kuralları yalnız SQL Server işareti varken: Oracle betiği de "tsql" diye açılabilir
  const { sql, dialect } = res, T = dialect === 'tsql' && (!res.tahmin || !!(res.detected && res.detected.scores && res.detected.scores.tsql > 0)), tk = tokenize(sql, dialect), out = new Map();
  const acikMi = k => acik.has(k) && (EK[k][1] === '*' || T);
  const op = (t, v) => !!t && t.t === 'op' && t.v === v, W = t => (t && t.t === 'word' ? t.u : ''), ad = t => !!t && (t.t === 'word' || t.t === 'qid');
  const satirBas = [0]; for (let i = sql.indexOf('\n'); i >= 0; i = sql.indexOf('\n', i + 1)) satirBas.push(i + 1);
  const satirNo = s => { let a = 0, b = satirBas.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (satirBas[m] <= s) a = m; else b = m - 1; } return a + 1; };
  const kes = x => { const y = String(x).replace(/\s+/g, ' ').trim(); return y.length > 60 ? y.slice(0, 59) + '…' : y; };
  // Bir yer: kural, konum, örnek ve (varsa) düzeltme { at, from, to }
  const soyle = (k, s, x, duz) => { if (!acikMi(k)) return; let o = out.get(k); if (!o) out.set(k, o = { s, x, yer: new Set(), duz: [] }); if (o.yer.has(s)) return; o.yer.add(s); if (s < o.s) { o.s = s; o.x = x; } if (duz && duz.from !== duz.to) o.duz.push(duz); };
  const koy = (at, ek) => ({ at, from: '', to: ek });
  const deg = (t, to) => ({ at: t.s, from: sql.slice(t.s, t.e), to });
  const metin = (a, b) => sql.slice(a, b);

  // Ayraç eşleri ve derinlik
  const es = new Map(), der = []; { const y = []; tk.forEach((t, i) => { if (op(t, ')')) { const a = y.pop(); if (a != null) { es.set(a, i); es.set(i, a); } } der[i] = y.length; if (op(t, '(')) y.push(i); }); }
  const cok = i => { const p = []; while (ad(tk[i])) { p.push(tk[i].v); if (op(tk[i + 1], '.') && ad(tk[i + 2])) i += 2; else if (op(tk[i + 1], '.') && op(tk[i + 2], '.') && ad(tk[i + 3])) { p.push(''); i += 3; } else { i++; break; } } return { p, son: i }; };
  // Yordam, işlev ve tetikleyici sınırları: başlıktan GO'ya kadar
  const govdeler = []; for (let i = 0; T && i < tk.length; i++) {
    const w = W(tk[i]); if (!/^(PROC|PROCEDURE|FUNCTION|TRIGGER)$/.test(w) || !(/^(CREATE|ALTER)$/.test(W(tk[i - 1])) )) continue;
    const a = cok(i + 1); let j = a.son; while (j < tk.length && tk[j].t !== 'go' && !(W(tk[j]) === 'AS' && der[j] === 0 && !(tk[j - 1] && tk[j - 1].t === 'param') && !/^EXECUTE|EXEC$/.test(W(tk[j - 1])))) j++;
    let z = j; while (z < tk.length && tk[z].t !== 'go') z++;
    govdeler.push({ tur: /^PROC/.test(w) ? 'PROC' : w, ad: a.p.join('.'), adT: tk[i + 1], bas: i - 1, as: j, son: z, par: tk.slice(a.son, j).filter((t, k, L) => t.t === 'param' && !(L[k - 1] && op(L[k - 1], '='))) }); i = z;
  }
  const icinde = i => govdeler.find(g => i > g.as && i < g.son);

  // Tablo tanımları ve dizinler
  const tablolar = [], dizinler = [];
  for (let i = 0; i < tk.length; i++) {
    if (W(tk[i]) === 'TABLE' && /^(CREATE|TEMP|TEMPORARY|TRANSIENT|REPLACE)$/.test(W(tk[i - 1]))) {
      let j = i + 1; while (/^(IF|NOT|EXISTS)$/.test(W(tk[j]))) j++; const a = cok(j); if (!a.p.length || !op(tk[a.son], '(') || !es.has(a.son)) continue;
      const son = es.get(a.son), tb = { ad: a.p.join('.'), kisa: a.p[a.p.length - 1].toLowerCase(), t: tk[j], i, son, sut: [], kis: [], gecici: /^#/.test(a.p[a.p.length - 1]) };
      let b = a.son + 1; for (let k = b; k <= son; k++) if (k === son || (op(tk[k], ',') && der[k] === der[b])) { const p = tk.slice(b, k); if (p.length) (KISIT.test(W(p[0])) && !(p[1] && /^(INT|VARCHAR|NVARCHAR|CHAR|TEXT|DATE|BIT|BIGINT)$/.test(W(p[1])) && p[0].u !== 'CONSTRAINT') ? tb.kis : tb.sut).push(p); b = k + 1; }
      tb.sut = tb.sut.filter(p => ad(p[0]) && ad(p[1])).map(p => { let m = 2; while (op(p[m], '.') && ad(p[m + 1])) m += 2; const arg = op(p[m], '(') ? p.slice(m + 1, p.findIndex((t, q) => q > m && op(t, ')'))) : []; return { t: p[0], ad: p[0].v.toLowerCase(), tur: p[m - 1].v.toLowerCase(), turT: p[m - 1], arg: arg.map(x => x.v).join(''), W: p.map(W), p }; });
      tablolar.push(tb);
    }
    if (W(tk[i]) === 'INDEX' && /^(CREATE|UNIQUE|CLUSTERED|NONCLUSTERED|COLUMNSTORE|SPATIAL|XML|FULLTEXT)$/.test(W(tk[i - 1]))) {
      let c = i - 1; const on = []; while (c >= 0 && W(tk[c]) !== 'CREATE' && i - c < 6) on.push(W(tk[c--])); if (W(tk[c]) !== 'CREATE') continue;
      let j = i + 1; while (j < i + 10 && tk[j] && W(tk[j]) !== 'ON') j++; if (W(tk[j]) !== 'ON') continue;
      const a = cok(j + 1), ac = a.son; if (!op(tk[ac], '(') || !es.has(ac)) { if (!on.length) continue; }
      const kol = []; if (op(tk[ac], '(') && es.has(ac)) for (let k = ac + 1; k < es.get(ac); k++) if (ad(tk[k]) && der[k] === der[ac] + 1 && !/^(ASC|DESC)$/.test(W(tk[k]))) kol.push(tk[k].v.toLowerCase());
      dizinler.push({ t: tk[i], bas: tk[c], tablo: (a.p[a.p.length - 1] || '').toLowerCase(), kol, tur: on, i, son: es.get(ac) || ac });
      if (T && !on.some(x => /CLUSTERED|COLUMNSTORE|SPATIAL|XML|FULLTEXT/.test(x))) soyle('indexKind', tk[i].s, tk[i + 1] && tk[i + 1].v, koy(tk[i].s, 'NONCLUSTERED '));
    }
  }
  for (const tb of tablolar) if (!tb.gecici && /[A-Za-zçğıöşü_]\d+$/.test(tb.kisa) && !/_v\d+$/.test(tb.kisa)) soyle('digitName', tb.t.s, tb.ad);
  for (const tb of tablolar) if (/^(tbl|vw)_?(?=[A-ZÇĞİÖŞÜ_])/.test(tb.ad.split('.').pop())) soyle('typePrefix', tb.t.s, tb.ad);
  const gorunumler = new Set(); for (let i = 0; i < tk.length; i++) if (W(tk[i]) === 'VIEW' && /^(CREATE|ALTER|REPLACE|MATERIALIZED)$/.test(W(tk[i - 1]))) { let j = i + 1; while (/^(IF|NOT|EXISTS)$/.test(W(tk[j]))) j++; const a = cok(j); if (a.p.length) gorunumler.add(a.p[a.p.length - 1].toLowerCase()); }

  for (const d of dizinler) if (d.kol.length && !d.tur.includes('UNIQUE') && !d.tur.includes('CLUSTERED')) { const u = dizinler.find(o => o !== d && o.tablo === d.tablo && o.kol.length > d.kol.length && d.kol.every((c, k) => o.kol[k] === c)); if (u) soyle('indexOverlap', d.t.s, `${d.tablo} (${d.kol.join(', ')}) ⊂ (${u.kol.join(', ')})`); }
  for (const tb of tablolar) {
    const pkS = tb.sut.filter(c => c.W.includes('PRIMARY')), pkK = tb.kis.find(p => p.some(t => W(t) === 'PRIMARY'));
    const pkAd = pkS.length ? pkS.map(c => c.ad) : pkK ? pkK.filter(t => ad(t) && tb.sut.some(c => c.ad === t.v.toLowerCase())).map(t => t.v.toLowerCase()) : [];
    tb.pk = pkAd; const tum = tk.slice(tb.i, tb.son), W2 = tum.map(W);
    for (const c of tb.sut) {
      const n = Number(c.arg);
      if (/^(money|smallmoney)$/.test(c.tur)) soyle('moneyType', c.t.s, c.t.v);
      if (c.tur === 'sql_variant') soyle('variantType', c.t.s, c.t.v);
      if (/^(float|real|double|float4|float8|float64)$/.test(c.tur)) soyle('approxType', c.t.s, c.t.v);
      if (/^n?char$/.test(c.tur) && n > 30) soyle('longChar', c.t.s, `${c.t.v} ${c.tur}(${c.arg})`);
      if (/^(n?varchar2?|character varying)$/.test(c.tur) && (c.arg === '1' || c.arg === '2')) soyle('shortVarchar', c.t.s, `${c.t.v} ${c.tur}(${c.arg})`);
      if (!c.W.some((w, k) => w === 'NULL' && c.W[k - 1] !== 'DEFAULT' && c.W[k - 1] !== 'SET') && !c.W.includes('PRIMARY') && !(c.W[1] === 'AS') && !/^(serial|bigserial|smallserial|rowversion|timestamp)$/.test(c.tur) && !c.W.includes('GENERATED') && !c.W.includes('IDENTITY')) soyle('nullNotWritten', c.t.s, c.t.v);
      if (T && c.W.includes('COLLATE')) { if (!/DATABASE_DEFAULT/.test(c.W.join(' '))) soyle('ownCollation', c.t.s, c.t.v); } else if (tb.gecici && /char|text/.test(c.tur)) soyle('tempCollation', c.t.s, c.t.v);
      if (T && !tb.gecici) for (let k = 1; k < c.p.length; k++) if (/^(PRIMARY|DEFAULT|CHECK|UNIQUE|REFERENCES)$/.test(c.W[k]) && !(ad(c.p[k - 1]) && c.W[k - 2] === 'CONSTRAINT') && !(c.W[k] === 'REFERENCES' && c.W.includes('CONSTRAINT'))) { soyle('unnamedConstraint', c.p[k].s, `${c.t.v} ${c.W[k] === 'PRIMARY' ? 'PRIMARY KEY' : c.W[k]}`); break; }
    }
    if (T && !tb.gecici) for (const p of tb.kis) if (/^(PRIMARY|UNIQUE|FOREIGN|CHECK)$/.test(W(p[0]))) soyle('unnamedConstraint', p[0].s, `${tb.ad} ${W(p[0])}`);
    if (T && !tb.gecici && W2.includes('NONCLUSTERED') && !W2.includes('CLUSTERED') && !dizinler.some(d => d.tablo === tb.kisa && d.tur.includes('CLUSTERED'))) soyle('noClustered', tb.t.s, tb.ad);
    const pkSut = tb.sut.filter(c => pkAd.includes(c.ad)); if (T && pkSut.some(c => c.tur === 'uniqueidentifier' || (/char/.test(c.tur) && (Number(c.arg) > 40 || /max/i.test(c.arg))))) soyle('wideKey', pkSut[0].t.s, `${tb.ad}.${pkSut[0].t.v}`);
    if (T && !tb.gecici && pkSut.length === 1 && pkSut[0].W.includes('IDENTITY') && !W2.includes('UNIQUE') && !dizinler.some(d => d.tablo === tb.kisa && d.tur.includes('UNIQUE'))) soyle('onlyIdentity', tb.t.s, tb.ad);
    if (T && !tb.gecici) { let k = tb.son + 1; while (tk[k] && !op(tk[k], ';') && tk[k].t !== 'go' && k < tb.son + 20 && W(tk[k]) !== 'DATA_COMPRESSION' && !/^(CREATE|SELECT|INSERT|ALTER|END)$/.test(W(tk[k]))) k++; if (W(tk[k]) !== 'DATA_COMPRESSION') soyle('noCompression', tb.t.s, tb.ad); }
    // Yabancı anahtar sütunu: satır içi REFERENCES ya da FOREIGN KEY (a, b)
    const fk = tb.sut.filter(c => c.W.includes('REFERENCES')).map(c => [c.t, c.ad]); for (const p of tb.kis) { const f = p.findIndex(t => W(t) === 'FOREIGN'); if (f >= 0) { const k = p.slice(f).find(t => ad(t) && !/^(FOREIGN|KEY)$/.test(W(t))); if (k) fk.push([k, k.v.toLowerCase()]); } }
    for (const [t, a] of fk) if (pkAd[0] !== a && !dizinler.some(d => d.tablo === tb.kisa && d.kol[0] === a) && !tb.kis.some(p => /^(UNIQUE|INDEX)$/.test(W(p[0])) && p.find(x => ad(x) && x.v.toLowerCase() === a)) && !(dialect === 'mysql')) soyle('fkNoIndex', t.s, `${tb.ad}.${t.v}`);
    const nd = dizinler.filter(d => d.tablo === tb.kisa).length; if (nd > 7) soyle('manyIndexes', tb.t.s, `${tb.ad} (${nd})`);
  }
  { const g = new Map(); for (const tb of tablolar) for (const c of tb.sut) { if (tb.gecici || c.ad.length < 3) continue; const b = `${ESAD[c.tur] || c.tur}(${c.arg})`, e = g.get(c.ad); if (!e) g.set(c.ad, { b, tb }); else if (e.tb !== tb && e.b !== b && !/^(id|ad|name|aciklama|description|durum|status|tip|type|value|deger|code|kod)$/.test(c.ad)) soyle('sameColType', c.t.s, `${c.t.v}: ${e.tb.ad} ${e.b.replace('()', '')}, ${tb.ad} ${b.replace('()', '')}`); } }

  // Belirteç kuralları
  const harf = { ust: [], alt: [] }, cevir = { CAST: [], CONVERT: [], '::': [] }, bosFn = { COALESCE: [], oteki: [] }, tanim = new Map(), imlec = new Set();
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], n = tk[i + 1], p = tk[i - 1], w = W(t), g = T ? icinde(i) : null;
    if (w && SOZCUK.has(w) && !op(p, '.') && !op(n, '.')) (t.v === w ? harf.ust : harf.alt).push(t);
    if (op(t, '!=') && dialect !== 'bigquery') soyle('neqForm', t.s, null, deg(t, '<>'));
    if (w === 'EXISTS' && op(n, '(') && W(tk[i + 2]) === 'SELECT' && op(tk[i + 3], '*') && W(tk[i + 4]) === 'FROM') soyle('existsStar', t.s, null, deg(tk[i + 3], '1'));
    if (w === 'IN' && op(n, '(') && /^(SELECT|WITH)$/.test(W(tk[i + 2])) && W(p) !== 'NOT') soyle('inSubquery', t.s, null);
    if (w && AGG.has(w) && op(n, '(') && W(tk[i + 2]) === 'DISTINCT') soyle('aggDistinct', t.s, kes(metin(t.s, tk[es.get(i + 1)] ? tk[es.get(i + 1)].e : n.e)));
    if (w === 'DISTINCT' && op(n, '(') && W(p) === 'SELECT') { const z = es.get(i + 1), ic = z && tk.slice(i + 2, z); if (z && ic.every(x => ad(x) || op(x, '.')) ) soyle('distinctParen', t.s, null, { at: t.e, from: metin(t.e, tk[z].e), to: ' ' + metin(n.e, tk[z].s).trim() }); }
    if (w === 'CASE' && !/^END$/.test(W(p))) { let c = 0, k = i + 1, els = false; for (; k < tk.length && tk[k].t !== 'go'; k++) { const u = W(tk[k]); if (u === 'CASE') c++; else if (u === 'END') { if (!c) break; c--; } else if (u === 'ELSE' && !c) els = true; } if (!els && W(tk[k]) === 'END') soyle('caseNoElse', t.s, kes(metin(t.s, tk[k].e))); }
    if (w === 'RANGE' && /^(BETWEEN|UNBOUNDED|CURRENT)$/.test(W(n)) && !op(p, '.') && !/^(PARTITION|BY)$/.test(W(p))) soyle('rangeWritten', t.s, null);
    if (w === 'RIGHT' && /^(JOIN|OUTER)$/.test(W(n))) soyle('rightJoin', t.s, null);
    if (w === 'USING' && op(n, '(') && !T && W(p) !== 'MERGE' && ad(p) && tk.slice(Math.max(0, i - 12), i).some(x => W(x) === 'JOIN')) soyle('usingJoin', t.s, null);
    if (w === 'JOIN' && op(n, '(') && /^(SELECT|WITH)$/.test(W(tk[i + 2])) && tk[es.get(i + 1)] && tk[es.get(i + 1)].line - t.line > 4) soyle('joinSubquery', t.s, null);
    if (w === 'CAST' && op(n, '(')) cevir.CAST.push(t); if (T && w === 'CONVERT' && op(n, '(')) cevir.CONVERT.push(t); if (op(t, '::')) cevir['::'].push(t);
    if (op(n, '(') && w === 'COALESCE') bosFn.COALESCE.push(t); if (op(n, '(') && /^(ISNULL|IFNULL|NVL)$/.test(w)) bosFn.oteki.push(t);
    if (op(t, ';') && op(p, ';') && sql[t.s] === ';' && t.e - t.s === 1) soyle('emptyStatement', t.s, null, deg(t, '')); if (t.t === 'go' && p && p.t === 'go') soyle('emptyStatement', t.s, 'GO');
    if (t.t === 'qid' && sql[t.s] !== "'" && !(sql[t.s] === '"' && /^(bigquery|databricks|mysql)$/.test(dialect))) { if (adSaklimi(t.v)) soyle('reservedName', t.s, metin(t.s, t.e)); else if (t.v.trim() && /[^\p{L}\p{N}_$#@.]/u.test(t.v) && !/\{\{|[%&(]/.test(t.v) && !(dialect === 'bigquery' && /[-*]/.test(t.v))) soyle('spaceName', t.s, metin(t.s, t.e)); }
    if (/^(FLOAT|REAL)$/.test(w) && p && p.t === 'param') soyle('approxType', t.s, p.v);
    if (/^(MONEY|SMALLMONEY)$/.test(w) && p && p.t === 'param') soyle('moneyType', t.s, p.v);
    if (!T) continue;
    // --- yalnız SQL Server ---
    if (t.t === 'param' && !/^@@/.test(t.v)) { const k = t.v.toLowerCase() + '|' + (g ? g.bas : govdeler.findIndex(x => i >= x.bas && i <= x.as)), ilk = tanim.get(k); if (!ilk) tanim.set(k, t.v); else if (ilk !== t.v) soyle('varCase', t.s, `${ilk}, ${t.v}`, deg(t, ilk)); if (/^@\w$/.test(t.v) && !ilk) soyle('shortVar', t.s, t.v); }
    if (w === 'TOP' && n && (n.t === 'num' || (n.t === 'param' && !op(tk[i + 2], '('))) && /^(SELECT|DISTINCT|ALL)$/.test(W(p))) soyle('topParen', t.s, `TOP ${n.v}`, deg(n, `(${n.v})`));
    if (w === 'SET' && /^(DATEFORMAT|DATEFIRST)$/.test(W(n))) soyle('dateSetting', t.s, W(n));
    if (w === 'WAITFOR') soyle('waitFor', t.s, kes(metin(t.s, (tk[i + 2] || t).e)));
    if (w === 'GOTO' && ad(n)) soyle('gotoUsed', t.s, n.v);
    if (w === 'PRINT' && n) soyle('printUsed', t.s, null);
    if (/^(CONTAINS|FREETEXT|CONTAINSTABLE|FREETEXTTABLE)$/.test(w) && op(n, '(')) soyle('fullText', t.s, t.v);
    if (/^OBJECTPROPERTY(EX)?$/.test(w) && op(n, '(')) soyle('objectProperty', t.s, null);
    if (w === 'INFORMATION_SCHEMA' && op(n, '.')) soyle('infoSchema', t.s, tk[i + 2] && `INFORMATION_SCHEMA.${tk[i + 2].v}`);
    if (w === 'ISOLATION' && W(n) === 'LEVEL') soyle('isolationSet', t.s, kes(metin(t.s, (tk[i + 3] || n).e).replace(/^isolation\s+level\s+/i, '')));
    if (w === 'REPLICATION' && W(p) === 'FOR' && W(tk[i - 2]) === 'NOT') soyle('notForRepl', tk[i - 2].s, null);
    if (w === 'WITH' && op(n, '(')) { const z = es.get(i + 1); if (z) for (let k = i + 2; k < z; k++) if (/^(INDEX|FORCESEEK|FORCESCAN|ROWLOCK|PAGLOCK|TABLOCK|TABLOCKX|UPDLOCK|HOLDLOCK|XLOCK|NOEXPAND|READPAST)$/.test(W(tk[k])) && ad(p)) { soyle('queryHint', t.s, W(tk[k])); break; } }
    if (/^(HASH|LOOP|MERGE|REMOTE)$/.test(w) && W(n) === 'JOIN' && /^(INNER|LEFT|RIGHT|FULL|OUTER)$/.test(W(p))) soyle('queryHint', t.s, `${w} JOIN`);
    if (w === 'OPTION' && op(n, '(') && !/^(MAXRECURSION|LABEL)$/.test(W(tk[i + 2]))) soyle('queryHint', t.s, kes(metin(t.s, tk[es.get(i + 1)] ? tk[es.get(i + 1)].e : n.e)));
    if (w === 'FORCEPLAN' && W(n) === 'ON') soyle('queryHint', t.s, 'FORCEPLAN');
    if (/^OPEN(QUERY|ROWSET|DATASOURCE)$/.test(w) && op(n, '(') && !/^BULK$/.test(W(tk[i + 2]))) soyle('linkedServer', t.s, w);
    if (w === 'RECOMPILE' && W(p) === 'WITH') soyle('withRecompile', t.s, null);
    if (w === 'CURSOR' && (ad(p) || /^(INSENSITIVE|SCROLL)$/.test(W(p)))) {
      let j = i - 1; while (/^(INSENSITIVE|SCROLL)$/.test(W(tk[j]))) j--; if (W(tk[j - 1]) === 'DECLARE') {
        soyle('cursorUsed', tk[j].s, tk[j].v); const ka = tk[j].v.toLowerCase(), G = g ? g.bas : -1, k2 = `${G}|${ka}`; if (imlec.has(k2)) soyle('cursorTwice', tk[j].s, tk[j].v); else imlec.add(k2);
        if (/^(LOCAL|STATIC|FORWARD_ONLY|READ_ONLY)$/.test(W(n)) || W(p) === 'INSENSITIVE') { let m = i + 1, yerel = false, sab = W(p) === 'INSENSITIVE'; for (; tk[m] && W(tk[m]) !== 'FOR' && m < i + 10; m++) { if (W(tk[m]) === 'LOCAL') yerel = true; if (W(tk[m]) === 'STATIC') sab = true; } if (sab) soyle('cursorStatic', tk[j].s, tk[j].v); if (yerel && g && !tk.slice(i, g.son).some((x, q, L) => W(x) === 'DEALLOCATE' && L[q + 1] && L[q + 1].v.toLowerCase() === ka)) soyle('cursorNotFreed', tk[j].s, tk[j].v); }
        if (j < i - 1) soyle('cursorOld', tk[j].s, tk[j].v);
        else if (!/^(LOCAL|GLOBAL)$/.test(W(n))) soyle('cursorScope', tk[j].s, tk[j].v, koy(t.e, ' LOCAL')); }
    }
    if (/^EXEC(UTE)?$/.test(w) && !/^(WITH|AS|GRANT|REVOKE|DENY)$/.test(W(p)) && !op(p, ',') && !/^(AS|TO|ON)$/.test(W(n)) && !op(n, ',')) {
      if (op(n, '(')) soyle('execString', t.s, kes(metin(t.s, (tk[es.get(i + 1)] || n).e)));
      else { let j = i + 1, donus = false; if (tk[j] && tk[j].t === 'param' && op(tk[j + 1], '=')) { donus = true; j += 2; }
        if (ad(tk[j])) { const a = cok(j), son = a.p[a.p.length - 1], sis = /^(sp_|xp_)/i.test(son) || SISTEM.test(a.p[0]);
          if (/^sp_executesql$/i.test(son)) { if (!(g && tk.slice(g.bas, g.as).some((x, q, L) => /^EXEC(UTE)?$/.test(W(x)) && W(L[q + 1]) === 'AS'))) soyle('dynamicSql', t.s, null); }
          else if (!sis) { if (a.p.length === 3 && a.p[0] && !/^(tempdb|msdb|master)$/i.test(a.p[0])) soyle('crossDb', tk[j].s, a.p.join('.')); if (a.p.length === 4) soyle('linkedServer', tk[j].s, a.p.join('.')); if (a.p.length === 1 && !/^#/.test(son)) soyle('noSchema', tk[j].s, son); if (!donus) soyle('returnIgnored', t.s, a.p.join('.'));
            const q = tk[a.son]; if (q && !/^@/.test(q.v) === false ? !op(tk[a.son + 1], '=') : q && /^(num|str)$/.test(q.t)) soyle('ordinalParam', q.s, a.p.join('.')); }
          if (W(p) === ')' || /^(INSERT|INTO)$/.test(W(p)) || (op(p, ')') && ad(tk[es.get(i - 1) - 1])) || ad(p)) { let k = i - 1; if (op(p, ')')) k = es.get(i - 1) - 1; while (k > 0 && (ad(tk[k]) && !SOZCUK.has(W(tk[k])) || op(tk[k], '.') || (tk[k].t === 'param'))) k--; if (/^(INTO|INSERT)$/.test(W(tk[k])) && k < i - 1) soyle('insertExec', tk[k].s, null); }
        } }
    }
    if (w === 'FUNCTION' && /^(CREATE|ALTER)$/.test(W(p))) { const a = cok(i + 1); if (/^fn_/i.test(a.p[a.p.length - 1] || '')) soyle('fnPrefix', n.s, a.p.join('.')); }
    if (/^(PROC|PROCEDURE|FUNCTION|VIEW|TABLE|TRIGGER)$/.test(w) && W(p) === 'CREATE' && ad(n)) { const a = cok(i + 1); if (a.p.length === 1 && !/^#/.test(a.p[0]) && !/^(IF|AS)$/i.test(a.p[0])) soyle('noSchema', n.s, a.p[0]); }
    // IF … / WHILE …: koşulun bittiği yerde BEGIN yoksa. Koşulun sonu, derinliği 0 olan ilk ifade başıdır
    if ((w === 'IF' || w === 'WHILE') && !/^(DROP|TABLE|VIEW|PROC|PROCEDURE|FUNCTION|COLUMN|CONSTRAINT|INDEX|TRIGGER|SCHEMA|TYPE)$/.test(W(p)) && !/^(EXISTS)$/.test('') ) {
      const d = der[i]; let k = i + 1, cs = 0; for (; k < tk.length && tk[k].t !== 'go'; k++) { const u = W(tk[k]); if (u === 'CASE') cs++; else if (u === 'END' && cs) cs--; else if (der[k] === d && !cs && /^(BEGIN|SELECT|INSERT|UPDATE|DELETE|SET|EXEC|EXECUTE|PRINT|RETURN|RAISERROR|THROW|DECLARE|DROP|CREATE|ALTER|TRUNCATE|GOTO|BREAK|CONTINUE|MERGE|COMMIT|ROLLBACK|IF|WHILE|WAITFOR|CLOSE|DEALLOCATE|FETCH|OPEN)$/.test(u) && !(u === 'UPDATE' && op(tk[k + 1], '('))) break; }
      if (tk[k] && tk[k].t !== 'go' && W(tk[k]) !== 'BEGIN' && !(w === 'IF' && W(tk[k]) === 'IF' && false)) soyle('noBegin', t.s, kes(metin(t.s, tk[k - 1].e)));
    }
    if (w === 'ELSE' && /^(SELECT|INSERT|UPDATE|DELETE|SET|EXEC|EXECUTE|PRINT|RETURN|RAISERROR)$/.test(W(n))) { let k = i - 1, c = 0; for (; k >= 0 && i - k < 400; k--) { const u = W(tk[k]); if (u === 'END') c++; else if (/^(BEGIN|CASE)$/.test(u)) { if (!c) break; c--; } } if (W(tk[k]) !== 'CASE') soyle('noBegin', t.s, 'ELSE'); }
  }
  if (harf.alt.length && (T ? true : harf.ust.length > 0)) { const buyuk = T || harf.ust.length >= harf.alt.length, L = buyuk ? harf.alt : harf.ust; for (const t of L) soyle('keywordCase', t.s, t.v, deg(t, buyuk ? t.u : t.v.toLowerCase())); }
  { const v = Object.entries(cevir).filter(([, l]) => l.length); if (v.length > 1) { v.sort((a, b) => a[1].length - b[1].length); for (const t of v[0][1]) soyle('castMix', t.s, v.map(x => x[0]).join(', ')); } }
  if (bosFn.COALESCE.length && bosFn.oteki.length) for (const t of bosFn.oteki) soyle('nullFnMix', t.s, `${t.u}, COALESCE`);

  // Yordam gövdesi
  for (const g of govdeler) {
    const b = tk.slice(g.as + 1, g.son), w = b.map(W), yaz = []; let d = 0;
    b.forEach((t, k) => { if (op(t, '(')) d++; else if (op(t, ')')) d--; if (YAZAN.test(w[k]) && !d && !/^(FOR|AFTER|OF|THEN|,|ON)$/.test(w[k - 1] || '') && !(w[k] === 'UPDATE' && (op(b[k + 1], '(') || w[k + 1] === 'STATISTICS')) && !(ad(b[k + 1]) && /^[#@]/.test(b[k + 1].v)) && !(/^(INTO|FROM|TOP)$/.test(w[k + 1]) && b[k + 2] && /^[#@]/.test(b[k + 2].v)) && !(b[k + 1] && b[k + 1].t === 'param')) yaz.push(t); });
    const dizi = (...q) => w.some((x, k) => q.every((y, m) => w[k + m] === y)), bas = g.adT ? g.adT.s : tk[g.bas].s, tran = w.some((x, k) => x === 'BEGIN' && /^TRAN/.test(w[k + 1] || ''));
    if (g.tur !== 'FUNCTION' && !dizi('NOCOUNT', 'ON')) soyle('noCount', bas, g.ad);
    if (g.tur === 'PROC') {
      if (yaz.length && !dizi('BEGIN', 'TRY')) soyle('noTryCatch', bas, g.ad);
      if (yaz.length > 1 && !tran) soyle('noTran', yaz[1].s, g.ad);
      if (tran && !dizi('XACT_ABORT', 'ON')) soyle('xactAbort', bas, g.ad);
      if (!w.some((x, k) => x === 'RETURN' && b[k + 1] && /^(num|param)$/.test(b[k + 1].t))) soyle('noReturn', bas, g.ad);
      let k = 0; while (w[k] === 'SET' || op(b[k], ';') || (w[k - 2] === 'SET')) k++; if (w[0] && w[0] !== 'BEGIN' && !/^(EXTERNAL|FOR)$/.test(w[0])) soyle('procNoBegin', bas, g.ad);
      const par = new Map(g.par.map(t => [t.v.toLowerCase(), t])); const cikis = new Set(tk.slice(g.bas, g.as).flatMap((t, q, L) => (/^(OUT|OUTPUT)$/.test(W(t)) ? [L.slice(0, q).reverse().find(x => x.t === 'param')] : [])).filter(Boolean).map(t => t.v.toLowerCase()));
      b.forEach((t, q) => { if (w[q - 1] === 'SET' && t.t === 'param' && op(b[q + 1], '=') && par.has(t.v.toLowerCase()) && !cikis.has(t.v.toLowerCase()) && b.slice(q + 2).some((x, m, L) => x.t === 'param' && x.v.toLowerCase() === t.v.toLowerCase() && L.slice(Math.max(0, m - 40), m).some(y => W(y) === 'WHERE'))) soyle('paramChanged', t.s, t.v); });
      let veri = false; b.forEach((t, q) => { if (/^(SELECT|INSERT|UPDATE|DELETE|MERGE)$/.test(w[q]) && !(w[q] === 'SELECT' && b[q + 1] && b[q + 1].t === 'param')) veri = true; if (veri && /^(CREATE|ALTER)$/.test(w[q]) && /^(TABLE|INDEX|CLUSTERED|NONCLUSTERED|UNIQUE)$/.test(w[q + 1] || '')) soyle('ddlDml', t.s, kes(metin(t.s, (b[q + 2] || t).e))); });
    }
    const saat = b.filter((t, q) => /^(GETDATE|SYSDATETIME|GETUTCDATE|CURRENT_TIMESTAMP|SYSUTCDATETIME)$/.test(w[q])); if (saat.length > 1) for (const t of saat.slice(1)) soyle('getdateTwice', t.s, t.v);
  }

  // Sorgu ağacı kuralları
  const ifadeDin = st => st && (st.dynamic || st.assembled);
  for (const b of res.blocks) {
    if (b.ikinci || (b.sel && b.sel.sentetik)) continue;
    const st = res.statements[b.stmt]; if (ifadeDin(st)) continue;
    const S = b.scope.sources, sel = b.sel, nerede = [], yazilan = e => e && e.s != null;
    if (sel) { sel.items.forEach(it => it.expr && nerede.push(it.expr)); [sel.where, sel.having].forEach(e => e && nerede.push(e)); sel.groupBy.forEach(e => nerede.push(e)); (b.orderBy || []).forEach(o => o.e && nerede.push(o.e)); }
    else if (b.dml) { if (b.dml.where) nerede.push(b.dml.where); (b.dml.sets || []).forEach(q => q.e && nerede.push(q.e)); }
    b.joins.forEach(j => j.on && nerede.push(j.on));
    const ba = sel ? sel.s : b.s, kosul = sel ? sel.where : b.dml && b.dml.where;
    if (b.joins.length > 8) soyle('manyJoins', ba, `${b.joins.length + 1}`);
    const cokluFrom = sel && (sel.from || []).length > 1 && sel.from.slice(1).some(f => f.type === 'table'); if (cokluFrom && S.length > 1) soyle('commaJoin', sel.from[1].s ?? ba, S.slice(0, 3).map(s => s.alias || s.name).join(', '));
    const hepsi = S.filter(s => s.kind === 'table' && s.s != null);
    for (const s of hepsi) {
      const ham = String(s.name || ''), kisa = ham.split('.').pop(), par = s.parts || ham.split('.');
      const sis = par.some(x => SISTEM.test(x)) || /^(sys|spt_)/i.test(kisa);
      if (T && !sis && par.length === 1 && !/^[#@]/.test(ham) && !(s.srcItem && s.srcItem.fn)) soyle('noSchema', s.s, ham);
      if (T && par.length === 3 && !/^(tempdb|msdb|master)$/i.test(par[0]) && par[0]) soyle('crossDb', s.s, ham); if (T && par.length === 4) soyle('linkedServer', s.s, ham);
      if (/^(tbl|vw)_?(?=[A-ZÇĞİÖŞÜ_])/.test(kisa)) soyle('typePrefix', s.s, ham); if (!sis && !/^[#@]/.test(ham) && /[A-Za-zçğıöşü_]\d+$/.test(kisa) && !/_v\d+$/i.test(kisa)) soyle('digitName', s.s, ham);
      if (S.length > 1 && !s.alias && !/^[#@]/.test(ham) && hepsi.length > 1) soyle('noAlias', s.s, ham);
      if (S.length > 1 && T && /^@\w+$/.test(ham)) soyle('tableVarJoin', s.s, ham);
      if (gorunumler.has(kisa.toLowerCase())) { if (st && st.kind === 'view') soyle('nestedView', s.s, ham); else if (S.length > 1 && hepsi.some(o => o !== s && !gorunumler.has(String(o.name).split('.').pop().toLowerCase()))) soyle('viewJoin', s.s, ham); }
    }
    for (const s of S) { const a = s.srcItem && s.srcItem.aliasAt; if (!a || a.s == null || !s.alias) continue; if (/^[A-Za-z]$/.test(s.alias)) soyle('shortAlias', a.s, s.alias); if (dialect !== 'oracle' && !/\bAS\s*$/i.test(metin(Math.max(0, a.s - 12), a.s)) && /\s$/.test(metin(a.s - 1, a.s))) soyle('aliasNoAs', a.s, s.alias, koy(a.s, 'AS ')); }
    if (sel && sel.items.some(it => it.star && !(it.star.q && it.star.q.length)) && (res.nodes.get(b.consumer) || {}).kind === 'result') { const it = sel.items.find(q => q.star); soyle('starAny', it.s ?? ba, null); }
    if (sel) for (const it of sel.items) {
      const a = it.aliasAt; if (!it.expr || !yazilan(it.expr)) continue;
      if (a && a.s != null) {
        if (T && sql[a.s] === "'" && a.s > it.expr.s) soyle('strAlias', a.s, metin(a.s, a.end)); if (a.s < it.expr.s) { if (T && !it.assignVar) soyle('aliasEquals', a.s, it.alias); }
        else { if (!/\bAS\s*$/i.test(metin(Math.max(0, a.s - 12), a.s)) && /\s$/.test(metin(a.s - 1, a.s))) soyle('aliasNoAs', a.s, it.alias, koy(a.s, 'AS ')); if (it.expr.k === 'col' && !it.expr.paren && it.expr.parts[it.expr.parts.length - 1] === metin(a.s, a.end) && /^\s+AS\s+$/i.test(metin(it.expr.end, a.s))) soyle('selfAlias', a.s, it.alias, { at: it.expr.end, from: metin(it.expr.end, a.end), to: '' }); }
      } else if (!it.alias && !it.assignVar && it.expr.k !== 'col' && it.expr.k !== 'star' && (res.nodes.get(b.consumer) || {}).kind === 'result' && !b.branch && sel.items.length > 1) soyle('colNoName', it.expr.s, kes(metin(it.expr.s, it.expr.end)));
      walk(it.expr, x => { if (x.k === 'subq' && x.s != null && res.blocks.some(o => o.sel && o.sel.s >= x.s && o.sel.end <= x.end && disaBakan(o))) { soyle('corrSub', x.s, kes(metin(x.s, x.end))); const o = res.blocks.find(q => q.sel && q.sel.s >= x.s && q.sel.end <= x.end && disaBakan(q)); if (o && !/\bROWNUM\b|_AGG\b|LISTAGG/i.test(metin(x.s, x.end)) && !o.hasAgg && !o.sel.groupBy.length && !o.sel.top && !o.limit && !o.sel.distinct && o.sel.items.length === 1 && o.sel.items[0].expr && !(o.sel.items[0].expr.k === 'fn' && AGG.has(o.sel.items[0].expr.u))) soyle('oneRowGuess', x.s, kes(metin(x.s, x.end))); } });
    }
    if (kosul && !(kosul.k === 'bin' && kosul.op === 'AND' && false)) {
      const par = []; const ve = e => { if (e.k === 'bin' && e.op === 'AND') { ve(e.l); ve(e.r); } else par.push(e); }; ve(kosul);
      for (const c of par) {
        if (c.k === 'bin' && c.op === 'OR') { const sut = new Set(); walk(c, x => { if (x.k === 'col') sut.add(x.parts.join('.').toLowerCase()); }); if (sut.size > 1 && !/@\w+\s+IS\s+NULL/i.test(metin(c.s, c.end))) soyle('orWhere', c.s, kes(metin(c.s, c.end))); }
        if (c.k === 'bin' && /^(<>|!=)$/.test(c.op) && c.s != null) soyle('notEqual', c.s, kes(metin(c.s, c.end))); if (c.k === 'in' && c.not && c.list) soyle('notEqual', c.s, kes(metin(c.s, c.end)));
        if (c.k === 'is' && !c.not && c.what === 'NULL' && c.e.k === 'col' && c.e.ref && b.joins.some(j => j.kind === 'LEFT' && j.right.includes(c.e.ref.src))) { const j = b.joins.find(q => q.kind === 'LEFT' && q.right.includes(c.e.ref.src)); let bag = false; if (j.on) walk(j.on, x => { if (x.k === 'col' && x.ref && x.ref.src === c.e.ref.src && x.parts[x.parts.length - 1].toLowerCase() === c.e.parts[c.e.parts.length - 1].toLowerCase()) bag = true; }); if (bag) soyle('antiJoin', c.s, kes(metin(c.s, c.end))); }
      }
    }
    if (b.dml && /^UPDATE$/i.test(b.dml.kind || '') && st) { const hedef = tablolar.find(x => x.kisa === String(st.target || '').split('.').pop().toLowerCase()); if (hedef && hedef.pk) for (const q of b.dml.sets || []) if (q.col && q.col.parts && hedef.pk.includes(q.col.parts[q.col.parts.length - 1].toLowerCase())) soyle('pkUpdate', q.col.s ?? b.s, `${hedef.ad}.${q.col.parts[q.col.parts.length - 1]}`); }
    for (const e of nerede) walk(e, x => {
      if (x.s == null) return;
      if (x.k === 'case') {
        if (x.else && x.else.k === 'lit' && x.else.lt === 'null') { const m = /\s*\bELSE\s+NULL(?=\s+END\s*$)/i.exec(metin(x.s, x.end)); if (m) soyle('elseNull', x.s, null, /--/.test(metin(x.s, x.end)) ? null : { at: x.s + m.index, from: m[0], to: '' }); }
        if ((x.whens || []).some(q => q.then && q.then.k === 'case') || (x.else && x.else.k === 'case')) soyle('nestedCase', x.s, null);
        const q = (x.whens || [])[0]; if (x.whens && x.whens.length === 1 && x.else && !x.e && !x.op && q.when && q.when.k === 'is' && !q.when.not && q.when.what === 'NULL' && q.when.e.s != null && metin(q.when.e.s, q.when.e.end) === metin(x.else.s, x.else.end) && q.when.e.k === 'col' && !/--|\/\*/.test(metin(x.s, x.end))) soyle('caseCoalesce', x.s, null, { at: x.s, from: metin(x.s, x.end), to: `COALESCE(${metin(x.else.s, x.else.end)}, ${metin(q.then.s, q.then.end)})` });
      }
      if (T && x.k === 'col' && x.parts.length > 2 && !/^(inserted|deleted)$/i.test(x.parts[0])) soyle('longColName', x.s, x.parts.join('.'));
      if (T && x.k === 'fn' && /^[^.]+\.[^.]+$/.test(String(x.name || '')) && !/^(sys|inserted|deleted)\./i.test(x.name) && !S.some(s => String(s.alias || s.name).toLowerCase() === String(x.name).split('.')[0].replace(/[[\]]/g, '').toLowerCase()) && !/\.(value|query|nodes|exist|modify|ST\w+|Get\w+|ToString|IsDescendantOf)$/i.test(x.name)) soyle('udfRow', x.s, x.name);
      if (T && x.k === 'fn' && /^[^.]+\.[^.]+\.[^.]+$/.test(String(x.name || '')) && !/^(inserted|deleted)\./i.test(x.name) && !/\.(value|query|nodes|exist|modify|ST\w+|Get\w+|ToString)$/i.test(x.name)) { soyle('crossDb', x.s, x.name); soyle('udfRow', x.s, x.name); }
    });
  }
  function disaBakan(o) { let v = false; const bak = e => e && walk(e, c => { if (c.k === 'col' && c.ref && c.ref.outer) v = true; }); [o.sel.where, o.sel.having, ...o.sel.items.map(i => i.expr), ...o.joins.map(j => j.on)].forEach(bak); return v; }
  if (T) for (const st of res.statements) if (st.kind === 'select_into' && !/^[#@]/.test(String(st.target || '')) && !ifadeDin(st)) soyle('selectInto', st.s, st.target);
  // Noktalı virgül: yalnız tam okunan ve ardından yeni ifade gelen ifadeler
  if (acikMi('semicolon')) for (let q = 0; q < res.statements.length; q++) {
    const st = res.statements[q]; if (ifadeDin(st) || st.end == null || st.cursor || !/^(select|select_into|insert|update|delete|merge|ctas|view)$/.test(st.kind)) continue;
    let a = 0, z = tk.length; while (a < z) { const m = (a + z) >> 1; if (tk[m].s < st.end) a = m + 1; else z = m; }
    const n = tk[a], son = tk[a - 1]; if (!son || (son.t === 'op' && !op(son, ')')) || son.e > st.end || op(n, ';') || op(n, ')') || der[a - 1] !== 0 && !op(son, ')')) continue;
    if (res.issues.some(i => ['unexpected', 'expected', 'unsupported'].includes(i.code) && i.line >= st.line && i.line <= son.line + 1)) continue;
    if (!n || n.t === 'go' || (n.t === 'word' && n.line > son.line && /^(SELECT|INSERT|UPDATE|DELETE|MERGE|SET|DECLARE|EXEC|EXECUTE|PRINT|IF|WHILE|BEGIN|END|CREATE|ALTER|DROP|TRUNCATE|RETURN|COMMIT|ROLLBACK|OPEN|FETCH|CLOSE|DEALLOCATE|RAISERROR|THROW|USE)$/.test(n.u))) soyle('semicolon', son.s, null, koy(son.e, ';'));
  }
  // Metin düzeni: metin sabitinin ve yorumun içine dokunulmaz
  const ic = i0 => { let a = 0, z = tk.length; while (a < z) { const m = (a + z) >> 1; if (tk[m].e <= i0) a = m + 1; else z = m; } return !!(tk[a] && tk[a].s < i0 && tk[a].e > i0); };
  if (['trailingSpace', 'tabMix', 'longLine', 'commaPlace', 'blankLines'].some(acikMi)) {
    let bos = 0, sekme = null, bosluk = null; const bas = [], son = [];
    satirBas.forEach((s, i) => {
      const e = i + 1 < satirBas.length ? satirBas[i + 1] - 1 : sql.length, l = sql.slice(s, e).replace(/\r$/, ''); if (ic(s)) { bos = 0; return; }
      const m = /[ \t]+$/.exec(l); if (m && m.index && !ic(s + m.index)) soyle('trailingSpace', s + m.index, null, { at: s + m.index, from: m[0], to: '' });
      if (/^\t/.test(l)) sekme ??= s; else if (/^ {2}/.test(l)) bosluk ??= s; if (/^ +\t/.test(l)) soyle('tabMix', s, null);
      if (l.length > 150) soyle('longLine', s, String(l.length)); if (!l.trim()) { if (++bos === 3) soyle('blankLines', s, null); } else bos = 0;
      if (/^\s*,\s*[\w[("@']/.test(l)) bas.push(s); else if (/,\s*(--.*)?$/.test(l)) son.push(s);
    });
    if (sekme != null && bosluk != null) soyle('tabMix', Math.max(sekme, bosluk), null);
    if (bas.length && son.length > 1) for (const s of bas.length < son.length ? bas : son) soyle('commaPlace', s, null);
  }

  const ifadeOf = s => { let b = 0; for (const st of res.statements) if (st.s != null && st.s <= s) b = st.index; return b; };
  const sira = k => EK_GRUP.indexOf(EK[k][0]);
  return [...out.entries()].map(([k, o]) => {
    const L = [...new Set([...o.yer].map(satirNo))].sort((a, b) => a - b), params = { ...(o.x ? { x: o.x } : {}), n: o.yer.size, lines: L.slice(0, 12), ...(L.length > 12 ? { more: L.length - 12 } : {}) };
    if (o.duz.length && !res.jinja) { const d = o.duz.sort((a, b) => a.at - b.at), i = d[0]; const sb = i.from ? i.at : Math.max(satirBas[satirNo(i.at) - 1], i.at - 30), se = i.from ? i.at + i.from.length : i.at; params.fix = { from: sql.slice(sb, se), to: sql.slice(sb, i.at) + i.to, safe: true, at: [sb], cok: d.slice(0, 5000) }; if (!params.fix.from) params.fix.from = sql.slice(sb, se); }
    return { rule: k, sev: 'info', ek: EK[k][0], stmt: ifadeOf(o.s), line: satirNo(o.s), node: null, params };
  }).sort((a, b) => sira(a.rule) - sira(b.rule) || b.params.n - a.params.n || a.line - b.line);
}
