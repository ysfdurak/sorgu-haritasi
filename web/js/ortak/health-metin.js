// Measure Sieve sağlık kurallarının adı ve açıklaması. tools/ortak-esitle.mjs üretir, elle değiştirilmez.
export const HEALTH_TEXT = {
 "tr": {
  "relType": [
   "İlişkinin iki ucu farklı veri türünde",
   "Metin \"007\" ile sayı 7 eşleşmeyebilir ve satırlar boşa düşer. İki sütunu Power Query'de aynı türe çevir."
  ],
  "inactiveNever": [
   "Hiçbir formülün açmadığı pasif ilişki",
   "Pasif ilişki yalnız USERELATIONSHIP ile çalışır; yüklenen dosyalarda onu açan formül yok. Teslim tarihi gibi bir bakış unutulmuş olabilir. Gerekmiyorsa sil."
  ],
  "userelRls": [
   "USERELATIONSHIP ve satır güvenliği aynı tabloda",
   "Satır güvenliği olan tabloda USERELATIONSHIP hata verebilir. Raporu bir rolle görüntüleyip bu ölçüleri dene."
  ],
  "sumId": [
   "Kendiliğinden toplanan yıl, kod ya da kimlik sütunu",
   "Görsele sürüklenince toplanır: 2025 + 2026 = 4051. Sütunun özetlemesini \"Özetleme\" yap."
  ],
  "monthSort": [
   "Alfabetik sıralanan ay adı",
   "Sıralama sütunu yok; grafikte Ağustos, Nisan'dan önce gelir. Ay numarasını sıralama sütunu yap."
  ],
  "switchOrder": [
   "SWITCH'te hiç çalışmayan koşul",
   "SWITCH ilk doğru koşulda durur. Öndeki koşul sonrakinin bütün değerlerini aldığı için sonraki sonuç hiç görünmez. Dar olan koşulu öne al."
  ],
  "sameBranch": [
   "İki sonucu da aynı olan IF",
   "Koşul doğru da olsa yanlış da olsa aynı değer döner. Büyük olasılıkla ikinci sonuç kopyalandıktan sonra değiştirilmemiş."
  ],
  "rankTable": [
   "RANKX tabloyu ALL olmadan sıralıyor",
   "Görselde her satır yalnız kendisiyle karşılaştırılır ve herkes 1. çıkar. Tabloyu ALL ya da ALLSELECTED içine al."
  ],
  "eqBlank": [
   "Boş denetimi sıfırı da boş sayıyor",
   "DAX'ta 0 = BLANK() doğrudur; gerçek sıfırlar boş gibi işlem görür. ISBLANK ya da == kullan."
  ],
  "avgRatio": [
   "Oran sütununun düz ortalaması",
   "10 satışlık mağaza ile 10.000 satışlık mağazanın oranı eşit ağırlık alır. Payı ve paydayı ayrı topla, sonra böl. Satırlar aynı büyüklükteyse sorun değildir."
  ],
  "tiFactDate": [
   "Tarih hesabı takvim yerine işlem tablosundaki tarihle",
   "Satış olmayan günler o sütunda yoktur; geçen yıl ve yıl başından bugüne hesapları eksik kalabilir ya da hata verir. Takvim tablosunun tarih sütununu kullan."
  ],
  "hardYear": [
   "Formülün içine yazılmış yıl",
   "Yıl değişince ölçü eski yılı göstermeye devam eder. Yılı takvimden ya da dilimleyiciden al."
  ],
  "dateText": [
   "Metinden çevrilen gün/ay tarihi",
   "DATEVALUE(\"03/04/2026\") bilgisayarın diline göre 3 Nisan ya da 4 Mart olur. DATE(2026, 4, 3) yaz."
  ],
  "todayCol": [
   "Hesaplanmış sütunda TODAY ya da NOW",
   "Sütun yalnız yenilemede hesaplanır. Yenileme durursa \"kaç gün kaldı\" sayısı eski günde kalır. Güncel olması gerekiyorsa ölçü yap."
  ],
  "m2m": [
   "Çoktan çoğa ilişki",
   "İki tarafta da aynı değer birden çok kez var; satır toplamları genel toplamı tutmayabilir. Araya her değerin bir kez geçtiği bir tablo koy."
  ],
  "bidi": [
   "İki yönlü süzen ilişki",
   "Süzgeç ters yönde de yayılır; beklenmeyen tablolar süzülür ve model yavaşlayabilir. Yalnız bir ölçü için gerekiyorsa o ölçüde CROSSFILTER kullan."
  ],
  "rlsUser": [
   "Güvenlik kuralına yazılmış e-posta adresi",
   "Kişi ayrılınca ya da adresi değişince kural sessizce yanlış çalışır. Adresleri bir tabloda tut, USERPRINCIPALNAME ile eşleştir."
  ],
  "firstN": [
   "Sorguda \"ilk n satır\" adımı",
   "Geliştirirken konan satır sınırı kalmış olabilir; öyleyse rapor verinin yalnız bir kısmını toplar. Bilerek konmadıysa Power Query'de adımı sil."
  ],
  "dropErrors": [
   "Hatalı satırları atan sorgu",
   "Okunamayan satırlar iz bırakmadan silinir ve toplam eksik kalır. Hatanın nedenini düzelt ya da atılan satırları ayrı bir sorguda say."
  ],
  "localPath": [
   "Bir kişinin bilgisayarındaki dosya",
   "Kaynak C:\\Users altında. O bilgisayar kapalıysa ya da rapor devredilirse yenileme durur. Dosyayı SharePoint'e ya da ortak klasöre taşı."
  ],
  "devSource": [
   "Yerel ya da deneme sunucusuna bağlı sorgu",
   "Sunucu adı \".\", localhost, test ya da dev. Rapor gerçek veriyi göstermiyor olabilir. Sunucu adını parametre yap ve canlıya çevir."
  ],
  "unusedQuery": [
   "Hiçbir tablonun kullanmadığı Power Query sorgusu",
   "Sorgu, parametre ya da işlev hiçbir yerde anılmıyor. Yer kaplamaz ama okuyanı yanıltır; Power Query'de silinebilir."
  ],
  "divide": [
   "\"/\" ile bölme",
   "Payda sıfır olunca görselde Sonsuz ya da NaN çıkar. DIVIDE(pay, payda) boş döndürür. Payda hiç sıfır olmuyorsa sorun yok."
  ],
  "iferror": [
   "IFERROR kullanan ölçü",
   "Hatayı gizler ve sorguyu yavaşlatabilir. Bölme hatası içinse DIVIDE kullan."
  ],
  "searchNoAlt": [
   "SEARCH ya da FIND bulamayınca hata verir",
   "Aranan metin tek satırda bile yoksa görselin tamamı hata verir. Dördüncü değeri yaz: SEARCH(\"x\", [Ad], 1, 0)."
  ],
  "filterTable": [
   "Tek sütun için bütün tabloyu süzen FILTER",
   "Tablonun her satırı ve sütunu işleme girer. Koşulu doğrudan yaz: CALCULATE([Ciro], Ürün[Renk] = \"Kırmızı\"). Bu yazım o sütundaki seçimin yerine geçer; seçim korunsun istersen KEEPFILTERS ekle."
  ],
  "summarizeExt": [
   "SUMMARIZE içinde hesap",
   "Microsoft bu kullanımı önermiyor; bazı süzgeçlerde beklenmeyen sonuç verebilir. SUMMARIZECOLUMNS ya da ADDCOLUMNS(SUMMARIZE(…), …) kullan."
  ],
  "repeatRef": [
   "Aynı ölçü formülde dört kez ya da daha çok",
   "Uzun formülde her kullanım yeniden hesaplanabilir ve okumak zorlaşır. Bir kez VAR ile al, sonra onu kullan."
  ],
  "formatMeasure": [
   "FORMAT ile metne çevrilen ölçü",
   "Sonuç artık sayı değil: grafikte çizilmez, sıralama 100 < 20 olur. Ölçünün biçim ayarını ya da dinamik biçimi kullan."
  ],
  "plusZero": [
   "Sonuna \"+ 0\" eklenmiş ölçü",
   "Boş yerine sıfır döner; veri olmayan ürün ve müşteriler de tabloya dolar, görsel yavaşlar. Yalnız kart için gerekiyorsa ayrı ölçü yap."
  ],
  "wrapper": [
   "Yalnız başka ölçüyü tekrarlayan ölçü",
   "Aynı sayının iki adı olur. Bilerek farklı ad ya da biçim verilmediyse birini bırak."
  ],
  "evalLog": [
   "EVALUATEANDLOG kalmış",
   "Hata ayıklama işlevidir; yayımlanan modelde kalmamalı."
  ],
  "autoDate": [
   "Otomatik tarih tabloları açık",
   "Her tarih sütunu için gizli bir tablo oluşur ve dosyayı büyütür. Kendi takvim tablon varsa Seçenekler › Veri Yükleme'den kapat."
  ],
  "relatedCol": [
   "RELATED ile kopyalanan sütun",
   "Öbür tablodaki değer her satıra yazılır ve yer kaplar. Görselde öbür tablonun sütununu kullanabilirsin."
  ],
  "calcColMeasure": [
   "Ölçü kullanan hesaplanmış sütun",
   "Ölçü her satır için bir kez hesaplanıp saklanır; dilimleyici değişince değişmez ve yenilemeyi uzatır. Dilimleyiciye göre değişmesi gerekiyorsa ölçü yap."
  ],
  "doubleCol": [
   "Yaklaşık ondalık (double) sütun",
   "Yaklaşık saklanır; toplamda kuruş farkı çıkabilir ve daha çok yer tutar. Para tutarında \"Sabit ondalık sayı\" kullan. Oran ve ölçüm değerinde sorun değildir."
  ],
  "manyVisuals": [
   "20'den çok görselli sayfa",
   "Her görsel ayrı sorgu gönderir ve sayfa geç açılır. Ayrıntıları ikinci sayfaya ya da araç ipucuna taşı. Metin kutusu, resim ve düğme sayılmadı."
  ],
  "offPage": [
   "Sayfanın dışında kalan görsel",
   "Okuyucu görmez ama rapor onu yükler. Yedek olarak bırakıldıysa sil."
  ],
  "visibleKey": [
   "Alan listesinde görünen bağlantı sütunu",
   "Raporu yapan kişi bu sütunu sürüklerse öbür tabloda satışı olmayanlar görünmez, süzgeç de öbür tablolara geçmez. Gizle, karşı tablodaki sütun kullanılsın."
  ],
  "noDesc": [
   "Açıklaması olmayan ölçü",
   "Raporu devralan kişi ve Copilot açıklamadan yararlanır. Önce en çok kullanılanlara yaz."
  ]
 },
 "en": {
  "relType": [
   "Relationship between two different data types",
   "Text \"007\" may not match the number 7, so rows fall into blank. Convert both columns to the same type in Power Query."
  ],
  "inactiveNever": [
   "Inactive relationship no formula turns on",
   "An inactive relationship works only through USERELATIONSHIP, and no formula in the loaded files uses it. A view such as delivery date may have been forgotten. Delete it if it is not needed."
  ],
  "userelRls": [
   "USERELATIONSHIP and row-level security on the same table",
   "USERELATIONSHIP can fail on a table with row-level security. View the report as a role and try these measures."
  ],
  "sumId": [
   "Year, code or ID column that sums by default",
   "Dragged into a visual it adds up: 2025 + 2026 = 4051. Set its summarization to \"Don't summarize\"."
  ],
  "monthSort": [
   "Month names sorted alphabetically",
   "There is no sort-by column, so April comes before January. Sort it by the month number."
  ],
  "switchOrder": [
   "SWITCH condition that never runs",
   "SWITCH stops at the first true condition. The earlier condition already covers every value of the later one, so the later result never shows. Put the narrower condition first."
  ],
  "sameBranch": [
   "IF that returns the same result either way",
   "The value is the same whether the condition is true or false. The second result was probably copied and never changed."
  ],
  "rankTable": [
   "RANKX ranks a table without ALL",
   "In a visual each row is compared only with itself, so everyone ranks 1. Wrap the table in ALL or ALLSELECTED."
  ],
  "eqBlank": [
   "Blank check that also matches zero",
   "In DAX 0 = BLANK() is true, so real zeros are treated as blank. Use ISBLANK or ==."
  ],
  "avgRatio": [
   "Plain average of a ratio column",
   "A store with 10 sales weighs as much as one with 10,000. Sum the numerator and the denominator, then divide. It is fine if the rows are of equal size."
  ],
  "tiFactDate": [
   "Date calculation on the transaction table's own date",
   "Days without sales are missing from that column, so last-year and year-to-date results can be incomplete or fail. Use the date column of the calendar table."
  ],
  "hardYear": [
   "Year typed into the formula",
   "When the year changes the measure keeps showing the old one. Take the year from the calendar or a slicer."
  ],
  "dateText": [
   "Day/month date converted from text",
   "DATEVALUE(\"03/04/2026\") is 3 April or March 4 depending on the language setting. Write DATE(2026, 4, 3)."
  ],
  "todayCol": [
   "TODAY or NOW in a calculated column",
   "The column is computed only at refresh. If refresh stops, a \"days left\" number stays on the old day. Make it a measure if it must be current."
  ],
  "m2m": [
   "Many-to-many relationship",
   "The same value repeats on both sides, so rows may not add up to the total. Put a table between them where each value appears once."
  ],
  "bidi": [
   "Relationship that filters both ways",
   "Filters also travel backwards, so unexpected tables get filtered and the model can slow down. If only one measure needs it, use CROSSFILTER in that measure."
  ],
  "rlsUser": [
   "Email address typed into a security rule",
   "When the person leaves or the address changes, the rule silently stops working as intended. Keep addresses in a table and match them with USERPRINCIPALNAME."
  ],
  "firstN": [
   "\"Keep first rows\" step in a query",
   "A row limit used during development may have been left in. If so, the report totals only part of the data. Delete the step in Power Query unless it is intended."
  ],
  "dropErrors": [
   "Query that drops rows with errors",
   "Unreadable rows disappear without a trace and the total is too low. Fix the cause, or count the dropped rows in a separate query."
  ],
  "localPath": [
   "File on one person's computer",
   "The source is under C:\\Users. Refresh stops if that computer is off or the report is handed over. Move the file to SharePoint or a shared folder."
  ],
  "devSource": [
   "Query connected to a local or test server",
   "The server is \".\", localhost, test or dev, so the report may not show real data. Make the server a parameter and point it to production."
  ],
  "unusedQuery": [
   "Power Query query no table uses",
   "The query, parameter or function is mentioned nowhere. It takes no space but misleads the reader; it can be deleted in Power Query."
  ],
  "divide": [
   "Division with \"/\"",
   "When the denominator is zero the visual shows Infinity or NaN. DIVIDE(a, b) returns blank. It is fine if the denominator is never zero."
  ],
  "iferror": [
   "Measure using IFERROR",
   "It hides the error and can slow the query down. If it guards a division, use DIVIDE."
  ],
  "searchNoAlt": [
   "SEARCH or FIND that fails when nothing is found",
   "If a single row lacks the text, the whole visual shows an error. Add the fourth argument: SEARCH(\"x\", [Name], 1, 0)."
  ],
  "filterTable": [
   "FILTER over a whole table for a column condition",
   "Every row and column of the table is processed. Write the condition directly: CALCULATE([Sales], Product[Color] = \"Red\"). That form replaces the selection on the column; add KEEPFILTERS to keep it."
  ],
  "summarizeExt": [
   "Calculation inside SUMMARIZE",
   "Microsoft advises against it; it can return unexpected results under some filters. Use SUMMARIZECOLUMNS or ADDCOLUMNS(SUMMARIZE(…), …)."
  ],
  "repeatRef": [
   "Same measure used four or more times in a formula",
   "Each use may be calculated again and the formula gets hard to read. Store it once in a VAR and reuse it."
  ],
  "formatMeasure": [
   "Measure turned into text with FORMAT",
   "The result is no longer a number: charts cannot plot it and 100 sorts before 20. Use the measure's format setting or a dynamic format string."
  ],
  "plusZero": [
   "Measure ending with \"+ 0\"",
   "It returns zero instead of blank, so items without data fill the table and the visual slows down. If only a card needs it, make a separate measure."
  ],
  "wrapper": [
   "Measure that only repeats another measure",
   "The same number gets two names. Keep one, unless the other name or format is intentional."
  ],
  "evalLog": [
   "EVALUATEANDLOG left behind",
   "It is a debugging function and should not stay in a published model."
  ],
  "autoDate": [
   "Auto date/time is on",
   "A hidden table is created for every date column and makes the file larger. If you have your own calendar table, turn it off in Options › Data Load."
  ],
  "relatedCol": [
   "Column copied with RELATED",
   "The value from the other table is written to every row and takes space. You can use the other table's column in the visual."
  ],
  "calcColMeasure": [
   "Calculated column that uses a measure",
   "The measure is computed once per row and stored; it does not react to slicers and makes refresh longer. Make it a measure if it must follow slicers."
  ],
  "doubleCol": [
   "Approximate decimal (double) column",
   "Values are stored approximately; totals can be off by cents and take more space. Use \"Fixed decimal number\" for money. It is fine for ratios and measurements."
  ],
  "manyVisuals": [
   "Page with more than 20 visuals",
   "Each visual sends its own query and the page opens slowly. Move details to a second page or a tooltip. Text boxes, images and buttons are not counted."
  ],
  "offPage": [
   "Visual outside the page",
   "Readers cannot see it but the report still loads it. Delete it if it was kept as a spare."
  ],
  "visibleKey": [
   "Key column visible in the field list",
   "If a report author drags this column, items without transactions are missing and the filter does not reach other tables. Hide it so the column of the other table is used."
  ],
  "noDesc": [
   "Measure without a description",
   "Descriptions help whoever takes over the report, and Copilot. Start with the most used ones."
  ]
 }
};
