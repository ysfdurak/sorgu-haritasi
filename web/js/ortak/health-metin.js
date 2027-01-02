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
   "Alfabetik sıralanan ay ya da gün adı",
   "Sıralama sütunu yok; grafikte Ağustos, Nisan'dan, Cuma, Pazartesi'den önce gelir. Ay ya da gün numarasını sıralama sütunu yap."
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
  "neverTrue": [
   "Hiçbir zaman sağlanmayan koşul",
   "Koşullar birbiriyle çelişiyor: aynı sütun aynı anda iki farklı değere eşit olamaz ya da aralık boş. Ölçü boş döner, sorgu hiç satır getirmez, satır güvenliğinde kullanıcı hiçbir şey görmez. İkisinden biri yeterliyse && yerine || ya da IN { … } yaz."
  ],
  "alwaysTrue": [
   "Her satırı geçiren koşul",
   "Koşul hiçbir satırı elemiyor: sütun kendisiyle karşılaştırılmış ya da <> ile || birlikte kullanılmış. \"A da B de olmasın\" demek için && gerekir. Kendisiyle karşılaştırmada sağ tarafa değişken (VAR) yaz."
  ],
  "deadBranch": [
   "Aynı koşul iki kez yazılmış, ikincisi çalışmaz",
   "SWITCH ve IF ilk doğru koşulda durur. Dal kopyalanıp koşulu değiştirilmemiş görünüyor: ikinci sonuç hiç gelmez, kastedilen değer de ELSE'e düşer. Koşulu düzelt ya da dalı sil."
  ],
  "sameResult": [
   "Kopyalanan dalın sonucu değiştirilmemiş",
   "Öteki dallarda seçeneğin adı sonuçtaki ölçüde de geçiyor, bu dalda ise başka bir seçeneğin ölçüsü duruyor. Kullanıcı bu seçeneği seçince ötekinin sayısını görür. Dalın sonucunu düzelt."
  ],
  "sameSides": [
   "Değer kendisine bölünüyor ya da kendisinden çıkarılıyor",
   "Sonuç her zaman 1 ya da 0 olur. Çoğunlukla kopyalanan ikinci ölçü değiştirilmemiştir. Payda ya da çıkarılan için kastedilen ölçüyü yaz."
  ],
  "growthBase": [
   "Değişim oranı önceki döneme değil bu döneme bölünmüş",
   "Artış oranı (bu dönem - önceki dönem) / önceki dönemdir. Bu döneme bölününce %100 artış %50 görünür. Paydaya önceki dönemi yaz."
  ],
  "varInCalc": [
   "CALCULATE içindeki değişken süzülmez",
   "VAR, tanımlandığı yerde bir kez hesaplanır; CALCULATE'in süzgeçleri onu değiştirmez ve sonuç süzgeçsiz değerdir. CALCULATE içine değişkeni değil ölçünün kendisini yaz."
  ],
  "sumInIter": [
   "Satır satır gezen işlevin içinde genel toplam",
   "SUMX gibi işlevler satır satır gezer ama içteki SUM o satıra inmez, her satırda bütün toplamı yeniden verir. Sonuç satır sayısı kadar şişer. Sütunu SUM olmadan yaz ya da CALCULATE ( SUM ( … ) ) kullan."
  ],
  "sumProduct": [
   "Satır satır çarpmak yerine toplamlar çarpılmış",
   "Fiyat × adet her satırda ayrı hesaplanıp toplanmalıdır; iki toplamın çarpımı çok daha büyük bir sayı verir. SUMX ( tablo, tablo[a] * tablo[b] ) yaz."
  ],
  "wrongReturn": [
   "RETURN son değişkeni döndürmüyor",
   "Son değişken öncekilerden hesaplanmış ama hiçbir yerde kullanılmamış; RETURN başka bir değişkeni veriyor. Denemek için değiştirilip geri alınmamış olabilir. Doğru sonuç buysa fazla değişkeni sil."
  ],
  "periodName": [
   "Ölçünün adı ile hesapladığı dönem farklı",
   "Ad bir dönemi söylüyor, formül başka bir dönemi hesaplıyor (YTD adıyla ay başından bugüne, önceki yıl adıyla bir yıl ileri gibi). Okuyan adı esas alır. Formülü ya da adı düzelt."
  ],
  "countFact": [
   "Farklı kayıt yerine satır sayılıyor",
   "Sütun işlem tablosunda tekrar eder; COUNT aynı müşteriyi her işlemi için yeniden sayar. Kaç farklı kayıt olduğunu istiyorsan DISTINCTCOUNT yaz."
  ],
  "pctTwice": [
   "Yüzde iki kez uygulanmış",
   "Biçim zaten 100 ile çarpıp % ekliyor; formül de 100 ile çarpınca %25 yerine %2.500 görünür. Formüldeki * 100'ü sil."
  ],
  "rangeGap": [
   "Aralıkların sınırında değer açıkta kalıyor",
   "Bir dal sınırdan küçüğü, öteki sınırdan büyüğü alıyor; sınıra eşit değer hiçbirine girmez ve ELSE olmadığı için boş döner. Koşullardan birine = ekle."
  ],
  "sortWrong": [
   "Ay ya da gün adı yıla göre sıralanmış",
   "Aynı yılın ayları aynı sıra değerini aldığı için kendi aralarında alfabetik ya da rastgele dizilir. Sıralama sütunu olarak ay numarasını (ay-yıl için yıl*100+ay) seç."
  ],
  "fixedDays": [
   "Geçen yıl 365 gün geri gidilerek bulunuyor",
   "Artık yıldan sonra karşılaştırma bir gün kayar. SAMEPERIODLASTYEAR ya da DATEADD ( … , -1, YEAR ) kullan."
  ],
  "leapDay": [
   "Şubat sonunda kayan tarih hesabı",
   "DATE ( YEAR ( x ) - 1, MONTH ( x ), DAY ( x ) ) 29 Şubat için 1 Mart verir; bir ay geri gidince 31 Mart da 3 Mart olur. Artık yılı elle sınayan formül de aynı yerde yanılır. Tek tarih için EDATE ( x, -12 ), dönem için SAMEPERIODLASTYEAR kullan."
  ],
  "lookupBidi": [
   "LOOKUPVALUE süzülmüş tabloda arıyor",
   "Aranan tabloya çift yönlü ya da çoktan çoğa bir ilişkiyle başka bir tablonun süzgeci ulaşıyor. LOOKUPVALUE bu süzgeci kaldırmaz; aranan satır süzülmüşse sonuç boş gelir. CALCULATE ( … , REMOVEFILTERS ( öteki tablo ) ) içine al ya da ilişkiyi tek yöne çevir."
  ],
  "oneMinus": [
   "1 - DIVIDE: veri yokken %100 çıkar",
   "Pay ve payda boşken DIVIDE boş döner, 1 - boş ise 1 olur; satışı olmayan ürün ya da ay %100 görünür. DIVIDE(payda - pay, payda) yaz."
  ],
  "dateMark": [
   "Takvim tablosu işaretlenmemiş, ilişki de tarih sütunundan değil",
   "Tarih işlevi öteki takvim sütunlarındaki (yıl, ay) süzgeci kaldırmaz; yıla göre süzülmüş raporda geçen yıl boş ya da yanlış çıkar. Takvim tablosunda Tablo araçları → Tarih tablosu olarak işaretle."
  ],
  "deadSlicer": [
   "Hiçbir şeyi değiştirmeyen dilimleyici",
   "Tablo başka tabloya bağlı değil ve hiçbir ölçü onu okumuyor. Okuyucu seçim yapar, sayılar değişmez. İlişki kur ya da dilimleyiciyi kaldır."
  ],
  "mapCategory": [
   "Haritada kullanılan yer adının türü belirtilmemiş",
   "Harita yeri tahmin eder: aynı adlı şehir başka ülkede gösterilebilir. Sütun araçları → Veri kategorisi'nden ülke, şehir ya da il seç."
  ],
  "missingKey": [
   "Karşı tabloda bulunmayan kod",
   "İşlem tablosundaki bazı kodlar bu tabloda yok; o satırların tutarı raporda \"(Boş)\" satırında toplanır. Eksik kodları tabloya ekle ya da kaynağı düzelt."
  ],
  "m2mRls": [
   "Satır güvenliği olan tabloda çoktan çoğa ilişki",
   "Güvenlik süzgeci bu ilişkiden geçerken beklenmeyen satırları açabilir ya da gizleyebilir. Araya her değerin bir kez geçtiği bir tablo koy ve \"Şu rol olarak görüntüle\" ile dene."
  ],
  "sortDistinct": [
   "Sıralayıp tekrarları silen sorgu yanlış satırı tutabilir",
   "Power Query tekrarları silerken önceki sıralamayı korumayabilir: \"en son kayıt kalsın\" beklerken eskisi kalabilir. Sıralamayı Table.Buffer( … ) içine al, sonra tekrarları sil."
  ],
  "refreshRange": [
   "Artımlı yenilemede sınır iki kez ya da hiç alınmıyor",
   "İki uç da dahilse sınırdaki kayıt iki bölüme birden girer ve iki kez toplanır; iki uç da hariçse hiç girmez. Biri dahil, biri hariç olmalı: [Tarih] >= RangeStart and [Tarih] < RangeEnd."
  ],
  "fixedDate": [
   "Sorguda sabit bitiş tarihi",
   "O tarihten sonraki kayıtlar rapora hiç girmez ve toplam sessizce eksik kalır. Bitişi bir parametreye ya da bugünün tarihine bağla."
  ],
  "mSecret": [
   "Sorguya yazılmış parola ya da anahtar",
   "Raporu açabilen ya da .pbix dosyasını alan herkes Power Query'de okur. Anahtarı değiştir; bilgiyi veri kaynağı ayarlarındaki kimlik bilgisine taşı."
  ],
  "dynSource": [
   "Adresi ya da yolu satırdan ya da işlevden gelen kaynak",
   "Desktop'ta çalışır ama Power BI hizmeti kaynağı önceden göremediği için yenilemeyi reddedebilir. Web adresinde sabit kısmı ilk değer yap, değişen kısmı RelativePath ve Query ile ver. Dosyada yolu bir parametreden al."
  ],
  "scriptQuery": [
   "Python ya da R çalıştıran sorgu",
   "Power BI hizmetinde yalnız kişisel ağ geçidiyle yenilenir; o bilgisayar kapalıysa durur. Aynı işi Power Query adımlarıyla yapabiliyorsan betiği kaldır."
  ],
  "oldExcel": [
   "Eski Excel dosyası (.xls)",
   "Bu biçim ayrı bir sürücü ister; sürücüsü olmayan bilgisayarda ve hizmette yenileme hata verir. Dosyayı .xlsx olarak kaydet."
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
   "Bir bilgisayarın diskindeki dosya",
   "Kaynak sürücü harfiyle yazılmış (C:\\ gibi). O bilgisayar kapalıysa ya da rapor devredilirse yenileme durur. Dosyayı SharePoint'e ya da ortak klasöre taşı."
  ],
  "devSource": [
   "Yerel ya da deneme sunucusuna bağlı sorgu",
   "Sunucu adı \".\", localhost, test ya da dev. Rapor gerçek veriyi göstermiyor olabilir. Sunucu adını parametre yap ve canlıya çevir."
  ],
  "privacyOff": [
   "Gizlilik düzeyleri yok sayılıyor",
   "Bu ayar yalnız bilgisayarındaki yenilemede geçer, Power BI hizmeti uymaz. Masaüstünde çalışan yenileme yayından sonra hata verebilir. Kaynakların gizlilik düzeyini hizmette ayarla."
  ],
  "unusedQuery": [
   "Hiçbir tablonun kullanmadığı Power Query sorgusu",
   "Sorgu, parametre ya da işlev hiçbir yerde anılmıyor. Yer kaplamaz ama okuyanı yanıltır; Power Query'de silinebilir."
  ],
  "pivotMonths": [
   "Aylar ayrı sütunlarda",
   "Yıla ya da çeyreğe göre toplamak için her ay ayrı yazılmak zorunda kalır, yeni ay gelince formüller eksik kalır. Power Query'de bu sütunları seçip \"Sütunların özetini çöz\" uygula."
  ],
  "skippedStep": [
   "Yaptığı iş kaybolan sorgu adımı",
   "Adım bir öncekini işliyor ama sonraki adımlar onu değil, daha öncekini okuyor. Süzme, değiştirme ya da birleştirme sonuca girmez. Sonraki adımı bu adıma bağla; gerekmiyorsa sil."
  ],
  "divide": [
   "\"/\" ile bölme",
   "Payda sıfır olunca görselde Sonsuz ya da NaN çıkar. DIVIDE(pay, payda) boş döndürür. Payda hiç sıfır olmuyorsa sorun yok."
  ],
  "iferror": [
   "IFERROR ya da ISERROR kullanan ölçü",
   "Hatayı gizler ve sorguyu yavaşlatabilir. Bölme hatası içinse DIVIDE kullan."
  ],
  "searchNoAlt": [
   "SEARCH ya da FIND bulamayınca hata verir",
   "Aranan metin tek satırda bile yoksa görselin tamamı hata verir. Dördüncü değeri yaz: SEARCH(\"x\", [Ad], 1, 0)."
  ],
  "lookupRel": [
   "İlişki varken LOOKUPVALUE",
   "Aranan tablo bu sütunla zaten bağlı. RELATED ( … ) aynı değeri ilişkiden getirir, daha kısa ve daha hızlıdır."
  ],
  "lookupIferror": [
   "IFERROR içinde LOOKUPVALUE",
   "LOOKUPVALUE bulunamayan ya da birden çok çıkan değer için dördüncü bağımsız değişkeni zaten kullanır. IFERROR yerine onu yaz; yoksa başka hatalar da gizlenir."
  ],
  "lookupDq": [
   "DirectQuery tablosunun hesaplanan sütununda LOOKUPVALUE",
   "Microsoft bu kullanımı desteklenmiyor olarak belgeliyor; yenileme ya da sorgu hata verebilir. Değeri kaynakta ya da Power Query birleştirmesiyle getir."
  ],
  "filterTable": [
   "Tek sütun için bütün tabloyu süzen FILTER",
   "Tablonun her satırı ve sütunu işleme girer. Koşulu doğrudan yaz: CALCULATE([Ciro], Ürün[Renk] = \"Kırmızı\"). Bu yazım o sütundaki seçimin yerine geçer; seçim korunsun istersen KEEPFILTERS ekle."
  ],
  "filterMeasure": [
   "Bütün işlem tablosunu satır satır süzen FILTER",
   "Koşuldaki ölçü tablonun her satırı için ayrı hesaplanır; büyük tabloda yavaştır, sonuç da satır düzeyinde çıkar. Koşul müşteri ya da ürün içinse FILTER(VALUES(müşteri sütunu), …) yaz."
  ],
  "intersectRel": [
   "INTERSECT ile süzgeç aktarma",
   "Aynı sonucu TREATAS daha az işle verir: CALCULATE([ölçü], TREATAS(VALUES(kaynak), hedef))."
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
  "evalLog": [
   "EVALUATEANDLOG kalmış",
   "Hata ayıklama işlevidir; yayımlanan modelde kalmamalı."
  ],
  "rlsText": [
   "Satır güvenliğinde metin işlevi",
   "Koşul her sorguda çalışır; LOWER, LEFT gibi işlevler büyük tabloda her görseli yavaşlatır. DAX büyük küçük harf ayırmaz, LOWER gereksizdir. Ayrıştırma gerekiyorsa Power Query'de sütun yap."
  ],
  "dqTime": [
   "DirectQuery tablosunda tarih işlevi",
   "Her görselde kaynağa uzun ve yavaş sorgular gider. Takvim tablosunun depolama kipini Çift (Dual) ya da İçeri Aktarma yap."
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
  "sameColumn": [
   "İki bağlı tabloda da kullanılan aynı bilgi",
   "Raporun bir yerinde biri, başka yerinde öteki kullanılıyor; biri süzülünce öteki listede kalan değerler farklı olabilir. Yalnız boyut tablosundaki sütunu kullan, öbürünü sil."
  ],
  "bidiLarge": [
   "Çok değerli sütunda iki yönlü ilişki",
   "Süzgeç her seçimde bu kadar değer için ters yönde taşınır; rapor yavaşlar. Tek yöne çevir, gereken ölçüde CROSSFILTER kullan."
  ],
  "longText": [
   "Çok sayıda uzun metin",
   "Her satırda başka bir uzun metin sıkıştırılamaz ve dosyayı büyütür. Raporda gerekmiyorsa Power Query'de kaldır."
  ],
  "dateAndTime": [
   "Saatiyle saklanan tarih",
   "Her saniye ayrı değer sayılır, sütun büyür ve takvimle eşleşmez. Power Query'de tarih ve saat diye iki sütuna ayır."
  ],
  "wildDate": [
   "Tarih sütununda çok uzak bir tarih var",
   "Otomatik tarih tablosu en erken ve en geç tarih arasındaki her gün için satır üretir; 1015 ya da 9999 gibi bir tarih onu şişirir. Hatalı tarihi düzelt ya da otomatik tarihi kapat."
  ],
  "bigTable": [
   "Tek parça hâlinde yenilenen çok büyük tablo",
   "Her yenilemede bütün satırlar baştan okunur. Artımlı yenileme ayarlarsan yalnız son dönem yenilenir."
  ],
  "textKey": [
   "Metin sütunuyla kurulan büyük ilişki",
   "Metin anahtar daha çok yer tutar ve büyük tabloda süzmeyi yavaşlatır. Mümkünse sayı anahtar kullan."
  ],
  "manyCalcCols": [
   "Çok sayıda hesaplanmış sütun",
   "Hesaplanmış sütun yenilemeyi uzatır ve kaynaktan gelen sütundan daha az sıkışır. Mümkün olanları Power Query'ye ya da kaynağa taşı."
  ],
  "dqNoAgg": [
   "DirectQuery işlem tablosu, özet tablosu yok",
   "Her görsel ayrıntı satırlarına sorgu atar. Tablo çok büyükse özet (aggregation) tablosu ekle; küçükse sorun yok."
  ],
  "sameQuery": [
   "Aynı sorguyu yükleyen tablolar",
   "İki tablo birebir aynı veriyi çekiyor. Biri kopyalanıp kaynağı değiştirilmediyse rapor yanlış dosyayı gösteriyordur. Bilerek iki kez yüklendiyse (çıkış ve varış şehri gibi) ikinciyi ilkine başvuran sorgu yap, veri bir kez okunsun."
  ],
  "deadButton": [
   "Basınca bir yere gitmeyen düğme",
   "Düğmenin eylemi açık ama hedefi boş ya da silinmiş. Biçim → Eylem bölümünden hedefi seç, gerekmiyorsa eylemi kapat."
  ],
  "deadBookmark": [
   "Silinmiş sayfayı ya da görselleri arayan yer imi",
   "Yer imi açılınca beklenen görünüm gelmez. Yer imini güncelle ya da sil."
  ],
  "openPage": [
   "Rapor gizli ya da silinmiş bir sayfayla açılıyor",
   "Rapor en son hangi sayfadayken kaydedildiyse onunla açılır. Okuyucunun görmesi gereken sayfaya geçip yeniden kaydet."
  ],
  "pinnedYear": [
   "Yılı elle sabitlenmiş süzgeç",
   "Yeni yıl başlayınca rapor eski yılda kalır. Göreli tarih süzgeci ya da takvimde \"bu yıl\" sütunu kullan. Yıl bilerek seçildiyse sorun yok."
  ],
  "emptyVisual": [
   "Alanı olmayan görsel",
   "Okuyucu boş bir çerçeve görür. Alan ekle ya da görseli sil."
  ],
  "slicerSearch": [
   "Dilimleyicide unutulan arama",
   "Rapor, arama kutusunda bir sözcük yazılı olarak kaydedilmiş. Okuyucu listenin yalnız bir bölümünü görür ve eksik değerlerin olmadığını sanır. Aramayı temizleyip raporu yeniden kaydet."
  ],
  "lowContrast": [
   "Zor okunan yazı",
   "Yazı rengi zemine çok yakın. Küçük yazıda en az 4,5, büyük yazıda en az 3 karşıtlık gerekir (WCAG 2.2). Renk görselden, kuruluşun temasından ya da Power BI temasından okunur; zemin kesin bilinmiyorsa (resim, üst üste görsel, koşullu renk) görsel sayılmaz. Yazı rengini zeminden uzaklaştır."
  ],
  "cutVisual": [
   "Sayfanın kenarından taşan görsel",
   "Taşan kısım okuyucuya görünmez. Görseli sayfanın içine al ya da küçült."
  ],
  "manyVisuals": [
   "20'den çok görselli sayfa",
   "Her görsel ayrı sorgu gönderir ve sayfa geç açılır. Ayrıntıları ikinci sayfaya ya da araç ipucuna taşı. Metin kutusu, resim ve düğme sayılmadı."
  ],
  "offPage": [
   "Sayfanın dışında kalan görsel",
   "Okuyucu görmez ama rapor onu yükler. Yedek olarak bırakıldıysa sil."
  ],
  "popupPage": [
   "Sekmelerde görünen ipucu ya da detay sayfası",
   "Okuyucu sekmeden açarsa süzgeçsiz, bütün verinin sonucunu görür. Sayfaya sağ tıklayıp gizle. Bilerek ayrı sayfa olarak da kullanılıyorsa sorun yok."
  ],
  "noData": [
   "\"Verisi olmayan öğeleri göster\" açık görsel",
   "Boş satırlar için de hesap yapılır; görsel yavaşlar ve uzar. Boş ayı ya da ürünü bilerek göstermiyorsan alanın menüsünden kapat."
  ],
  "unusedVisual": [
   "Raporda kullanılmayan özel görsel",
   "Hiçbir sayfada yok ama dosyayla birlikte yükleniyor. Görselleştirmeler bölmesinde simgesine sağ tıklayıp kaldır."
  ],
  "noFormat": [
   "Biçimi olmayan oran ya da ortalama",
   "Görselde 0,1834527 gibi çıkar. Ölçüyü seçip Ölçü araçları'ndan yüzde ya da ondalık basamak ver."
  ],
  "noCalendar": [
   "Tarih kullanılıyor ama takvim tablosu yok",
   "Geçen yıl, yıl başından bugüne gibi hesaplar yapılamaz ve işlem olmayan günler görünmez. Bir takvim tablosu ekleyip bu sütuna bağla."
  ],
  "unusedVar": [
   "Kullanılmayan değişken",
   "Değişken tanımlanmış ama hiçbir yerde geçmiyor. Okuyanı yanıltır; silinebilir."
  ],
  "countRows": [
   "SUMX ile satır sayılıyor",
   "SUMX ( VALUES ( … ), 1 ) satır saymanın uzun yoludur. COUNTROWS ( VALUES ( … ) ) aynı sonucu verir ve okuyan ne yapıldığını hemen anlar."
  ],
  "refStyle": [
   "Tablosuz sütun ya da tablolu ölçü yazımı",
   "Sütun Satış[Tutar], ölçü [Ciro] diye yazılırsa okuyan hangisinin ölçü olduğunu bir bakışta ayırır; aynı adlı bir ölçü eklenince formül de bozulmaz."
  ],
  "unusedFunc": [
   "Çağrılmayan kullanıcı işlevi",
   "Modelde tanımlı ama hiçbir ölçü, sütun, hesaplama öğesi, rol ya da işlev çağırmıyor. Bırakılacaksa neden durduğunu açıklamasına yaz, yoksa sil."
  ],
  "doubleCol": [
   "Yaklaşık ondalık (double) sütun",
   "Yaklaşık saklanır; toplamda kuruş farkı çıkabilir ve daha çok yer tutar. Para tutarında \"Sabit ondalık sayı\" kullan. Oran ve ölçüm değerinde sorun değildir."
  ],
  "wrapper": [
   "Yalnız başka ölçüyü tekrarlayan ölçü",
   "Aynı sayının iki adı olur. Bilerek farklı ad ya da biçim verilmediyse birini bırak."
  ],
  "plusZero": [
   "Sonuna \"+ 0\" eklenmiş ölçü",
   "Boş yerine sıfır döner; veri olmayan ürün ve müşteriler de tabloya dolar, görsel yavaşlar. Yalnız kart için gerekiyorsa ayrı ölçü yap."
  ],
  "visibleKey": [
   "Alan listesinde görünen bağlantı sütunu",
   "Raporu yapan kişi bu sütunu sürüklerse öbür tabloda satışı olmayanlar görünmez, süzgeç de öbür tablolara geçmez. Gizle, karşı tablodaki sütun kullanılsın."
  ],
  "hiddenSpace": [
   "Adın başında ya da sonunda görünmeyen boşluk",
   "Aynı adlı iki öğe varmış gibi görünür; formülde ve kaynak eşleştirmede ad tutmaz. Adı yeniden yaz."
  ],
  "sameFormula": [
   "Formülü ve biçimi birebir aynı ölçüler",
   "Biri değişip öteki unutulunca aynı ad iki farklı sayı gösterir. Birini tut, ötekini kullananları ona bağla."
  ],
  "extCase": [
   "Uzantıya bakan süzgeç büyük harfi atlar",
   "Power Query büyük küçük harf ayırır: \".csv\" yazınca RAPOR.CSV okunmaz ve uyarı çıkmaz. Text.Lower([Extension]) = \".csv\" yaz."
  ],
  "snowflake": [
   "Basamaklı bağlanan tablo",
   "Süzgeç iki ilişkiden geçer, alan listesi dağılır. Küçük tabloyu bağlı olduğu tabloyla Power Query'de birleştirebilirsin."
  ],
  "emptyCalcGroup": [
   "Öğesi olmayan hesaplama grubu",
   "Hiçbir işe yaramaz ama ölçülerin otomatik toplanmasını kapatır. Öğe ekle ya da sil."
  ],
  "noDesc": [
   "Açıklaması olmayan ölçü",
   "Raporu devralan kişi ve Copilot açıklamadan yararlanır. Önce en çok kullanılanlara yaz."
  ],
  "noAlt": [
   "Alternatif metni olmayan görsel",
   "Ekran okuyucu kullanan kişi görselin ne anlattığını bu metinden öğrenir. Biçim → Genel → Alternatif metin bölümüne bir cümle yaz."
  ],
  "manyPages": [
   "10'dan çok sayfalı rapor",
   "Okuyucu aradığını bulmakta zorlanır ve rapor birden çok işe bölünmüş demektir. Konularına göre ayrı raporlara böl ya da ayrıntıları detaya inme sayfasına taşı. Gizli sayfalar sayılmadı."
  ],
  "crowdedVisual": [
   "6'dan çok alanlı grafik",
   "Çok alan grafiği okunmaz yapar ve sorguyu ağırlaştırır. Alanları iki görsele böl ya da araç ipucuna taşı. Tablo ve matris sayılmadı."
  ],
  "manyTopN": [
   "Dörtten çok görselde ilk N süzgeci olan sayfa",
   "İlk N süzgeci her görselde ek sorgu çalıştırır. Sıralamayı bir ölçüde yap ya da görsel sayısını azalt."
  ],
  "manyAdvanced": [
   "Dörtten çok görselde gelişmiş süzgeç olan sayfa",
   "Aynı koşul her görselde ayrı yazılıysa biri değişince ötekiler eskide kalır. Ortak koşulu sayfa süzgecine taşı."
  ],
  "tallPage": [
   "Ekrana sığmayan yüksek sayfa",
   "Alttaki görseller ilk bakışta görünmez ya da sayfa küçülüp okunmaz. Sayfayı ikiye böl."
  ],
  "ownColor": [
   "Tema yerine elle yazılmış renk",
   "Tema değişince bu görseller eski renginde kalır. Biçim bölümünde tema renklerinden birini seç."
  ],
  "hiddenData": [
   "Gizli kalan veri görseli",
   "Görsel gizli ve onu açan bir yer imi yok; okuyucu hiç göremez. Alanları modelde kullanılıyor sayılır, raporu okuyan kişiyi de yanıltır. Gerekmiyorsa sil."
  ],
  "tabOrder": [
   "Klavye sırası sayfa düzenine uymuyor",
   "Tab tuşuyla gezen okuyucu sayfaya en üstteki görselden değil, aşağıdaki ya da sağdaki birinden başlıyor. Seçim bölmesindeki sekme sırasını düzelt."
  ],
  "savedPage": [
   "Rapor ilk sayfada açılmıyor",
   "Rapor, kaydedilirken açık olan sayfayla açılır. Bilerek seçilmediyse ilk sayfaya geçip yeniden kaydet."
  ],
  "savedPick": [
   "Dilimleyici seçili kaydedilmiş",
   "Rapor herkese bu seçimlerle açılır; okuyucu rakamların süzülü olduğunu fark etmeyebilir. Bilerek bırakılmadıysa seçimi temizleyip yeniden kaydet."
  ],
  "pageName": [
   "Sayfaya ad verilmemiş",
   "Power BI'ın kendi verdiği ad duruyor. Okuyucunun sekmede göreceği ada çevir."
  ],
  "reportMeasure": [
   "Ölçü modelde değil raporda yazılı",
   "Bu ölçüleri başka raporlar göremez; aynı hesap orada yeniden yazılır ve zamanla ayrışır. Ortak olanları modele taşı."
  ],
  "fixedServer": [
   "Sunucu adı birçok sorguda elle yazılı",
   "Sunucu değişince her sorgu ayrı ayrı düzeltilir, biri unutulursa tablo eski sunucudan okumayı sürdürür. Adı bir parametreye taşı."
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
   "Month or day names sorted alphabetically",
   "There is no sort-by column, so April comes before January and Friday before Monday. Sort it by the month or day number."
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
  "neverTrue": [
   "Condition that is never met",
   "The conditions contradict each other: the same column cannot equal two values at once, or the range is empty. The measure returns blank, the query returns no rows, and with row-level security the user sees nothing. If either one is enough, write || or IN { … } instead of &&."
  ],
  "alwaysTrue": [
   "Condition that lets every row through",
   "The condition removes nothing: a column is compared with itself, or <> is combined with ||. To say \"neither A nor B\" you need &&. When comparing with the current row, put a variable (VAR) on the right side."
  ],
  "deadBranch": [
   "Same condition written twice, the second never runs",
   "SWITCH and IF stop at the first true condition. It looks like the branch was copied and its condition not changed: the second result never appears and the intended value falls to ELSE. Fix the condition or delete the branch."
  ],
  "sameResult": [
   "Copied branch still returns another option's result",
   "In the other branches the option name also appears in the measure it returns; this branch returns the measure of a different option. Picking this option shows the other one's number. Fix the result of the branch."
  ],
  "sameSides": [
   "Value divided by or subtracted from itself",
   "The result is always 1 or 0. Usually the second measure was pasted and not changed. Put the intended measure in the denominator or after the minus sign."
  ],
  "growthBase": [
   "Change is divided by the current period, not the previous one",
   "Growth is (current - previous) / previous. Dividing by the current period shows a 100% increase as 50%. Put the previous period in the denominator."
  ],
  "varInCalc": [
   "A variable inside CALCULATE is not filtered",
   "A VAR is calculated once, where it is defined; the filters of CALCULATE do not change it, so you get the unfiltered value. Put the measure itself inside CALCULATE, not the variable."
  ],
  "sumInIter": [
   "Grand total inside a row-by-row function",
   "Functions such as SUMX go row by row, but the SUM inside does not follow the row: it returns the whole total on every row, so the result is inflated by the number of rows. Use the column without SUM, or CALCULATE ( SUM ( … ) )."
  ],
  "sumProduct": [
   "Totals multiplied instead of multiplying row by row",
   "Price × quantity must be calculated on each row and then added up; multiplying two totals gives a much larger number. Write SUMX ( table, table[a] * table[b] )."
  ],
  "wrongReturn": [
   "RETURN does not return the last variable",
   "The last variable is calculated from the earlier ones but used nowhere; RETURN gives another variable. It may have been changed for a test and never changed back. If this result is right, delete the extra variable."
  ],
  "periodName": [
   "Measure name and calculated period differ",
   "The name says one period and the formula calculates another (a YTD name with month-to-date, or a previous-year name that moves one year forward). Readers trust the name. Fix the formula or the name."
  ],
  "countFact": [
   "Rows are counted instead of distinct records",
   "The column repeats in the transaction table; COUNT counts the same customer once per transaction. If you want the number of different records, write DISTINCTCOUNT."
  ],
  "pctTwice": [
   "Percentage applied twice",
   "The format already multiplies by 100 and adds %; with * 100 in the formula as well, 25% shows as 2,500%. Delete * 100 from the formula."
  ],
  "rangeGap": [
   "Value on the boundary falls through",
   "One branch takes values below the boundary and another takes values above it; a value equal to the boundary matches neither and returns blank because there is no ELSE. Add = to one of the conditions."
  ],
  "sortWrong": [
   "Month or day name sorted by year",
   "Months of the same year get the same sort value, so they appear in alphabetical or random order. Choose the month number (year*100+month for month-year labels) as the sort column."
  ],
  "fixedDays": [
   "Last year is found by going back 365 days",
   "After a leap year the comparison shifts by one day. Use SAMEPERIODLASTYEAR or DATEADD ( … , -1, YEAR )."
  ],
  "leapDay": [
   "Date arithmetic that slips at the end of February",
   "DATE ( YEAR ( x ) - 1, MONTH ( x ), DAY ( x ) ) returns 1 March for 29 February, and going back one month turns 31 March into 3 March. Formulas that test for leap years by hand go wrong in the same place. Use EDATE ( x, -12 ) for one date, SAMEPERIODLASTYEAR for a period."
  ],
  "lookupBidi": [
   "LOOKUPVALUE searches a filtered table",
   "A filter from another table reaches the lookup table through a bidirectional or many-to-many relationship. LOOKUPVALUE does not remove that filter; if the row is filtered out, the result is blank. Wrap it in CALCULATE ( … , REMOVEFILTERS ( other table ) ) or make the relationship single-direction."
  ],
  "oneMinus": [
   "1 - DIVIDE: shows 100% when there is no data",
   "When both parts are blank, DIVIDE returns blank and 1 - blank is 1, so a product or month without sales shows 100%. Write DIVIDE(total - part, total)."
  ],
  "dateMark": [
   "Calendar table is not marked and its relationship is not on the date column",
   "The date function does not clear filters on other calendar columns (year, month), so last year comes out blank or wrong when the report is filtered by year. Use Table tools → Mark as date table on the calendar."
  ],
  "deadSlicer": [
   "Slicer that changes nothing",
   "The table is not related to any other table and no measure reads it. Readers make a choice and the numbers stay the same. Add a relationship or remove the slicer."
  ],
  "mapCategory": [
   "Place name used on a map has no data category",
   "The map guesses the place: a city can be drawn in another country with the same city name. Set country, city or state under Column tools → Data category."
  ],
  "missingKey": [
   "Codes missing from the related table",
   "Some codes in the transaction table do not exist here; their amounts are added up under \"(Blank)\" in the report. Add the missing codes or fix the source."
  ],
  "m2mRls": [
   "Many-to-many relationship on a table with row-level security",
   "The security filter can reveal or hide unexpected rows when it passes through this relationship. Put a table with unique values in between and test with \"View as role\"."
  ],
  "sortDistinct": [
   "Query that sorts and then removes duplicates may keep the wrong row",
   "Power Query may not keep the earlier sort when it removes duplicates: you expect the latest record but an older one can stay. Wrap the sort in Table.Buffer( … ), then remove duplicates."
  ],
  "refreshRange": [
   "Incremental refresh takes the boundary twice or not at all",
   "If both ends are included, a record on the boundary goes into two partitions and is added twice; if both are excluded, it goes into none. Include one end only: [Date] >= RangeStart and [Date] < RangeEnd."
  ],
  "fixedDate": [
   "Fixed end date in a query",
   "Records after that date never reach the report and the total is silently too low. Tie the end to a parameter or to today."
  ],
  "mSecret": [
   "Password or key written in a query",
   "Anyone who can open the report or gets the .pbix file can read it in Power Query. Change the key and move it to the credentials in the data source settings."
  ],
  "dynSource": [
   "Source whose address or path comes from a row or a function",
   "It works in Desktop, but the Power BI service cannot see the source in advance and may refuse to refresh. For a web address keep the fixed part as the first value and pass the rest with RelativePath and Query. For a file take the path from a parameter."
  ],
  "scriptQuery": [
   "Query that runs Python or R",
   "In the Power BI service it refreshes only through a personal gateway and stops when that computer is off. If Power Query steps can do the same work, remove the script."
  ],
  "oldExcel": [
   "Old Excel file (.xls)",
   "This format needs a separate driver; refresh fails on computers without it and in the service. Save the file as .xlsx."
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
   "File on one computer's disk",
   "The source is written with a drive letter (such as C:\\). Refresh stops if that computer is off or the report is handed over. Move the file to SharePoint or a shared folder."
  ],
  "devSource": [
   "Query connected to a local or test server",
   "The server is \".\", localhost, test or dev, so the report may not show real data. Make the server a parameter and point it to production."
  ],
  "privacyOff": [
   "Privacy levels are ignored",
   "The setting only applies to refreshes on your computer; the Power BI service does not follow it. A refresh that works in Desktop can fail after publishing. Set the privacy levels of the sources in the service."
  ],
  "unusedQuery": [
   "Power Query query no table uses",
   "The query, parameter or function is mentioned nowhere. It takes no space but misleads the reader; it can be deleted in Power Query."
  ],
  "pivotMonths": [
   "Months are in separate columns",
   "Every month has to be written out to add up a year or quarter, and formulas miss the next month. Select these columns in Power Query and use Unpivot columns."
  ],
  "skippedStep": [
   "Query step whose work is lost",
   "The step processes the previous one, but later steps read an earlier step instead. Its filter, replacement or merge never reaches the result. Point the next step to this one, or delete it if it is not needed."
  ],
  "divide": [
   "Division with \"/\"",
   "When the denominator is zero the visual shows Infinity or NaN. DIVIDE(a, b) returns blank. It is fine if the denominator is never zero."
  ],
  "iferror": [
   "Measure using IFERROR or ISERROR",
   "It hides the error and can slow the query down. If it guards a division, use DIVIDE."
  ],
  "searchNoAlt": [
   "SEARCH or FIND that fails when nothing is found",
   "If a single row lacks the text, the whole visual shows an error. Add the fourth argument: SEARCH(\"x\", [Name], 1, 0)."
  ],
  "lookupRel": [
   "LOOKUPVALUE where a relationship exists",
   "The table you look up is already related through this column. RELATED ( … ) returns the same value from the relationship; it is shorter and faster."
  ],
  "lookupIferror": [
   "LOOKUPVALUE inside IFERROR",
   "LOOKUPVALUE already has a fourth argument for a value that is missing or found more than once. Use it instead of IFERROR, which also hides other errors."
  ],
  "lookupDq": [
   "LOOKUPVALUE in a calculated column of a DirectQuery table",
   "Microsoft documents this use as not supported; refresh or queries can fail. Bring the value in at the source or with a Power Query merge."
  ],
  "filterTable": [
   "FILTER over a whole table for a column condition",
   "Every row and column of the table is processed. Write the condition directly: CALCULATE([Sales], Product[Color] = \"Red\"). That form replaces the selection on the column; add KEEPFILTERS to keep it."
  ],
  "filterMeasure": [
   "FILTER that goes through the whole transaction table row by row",
   "The measure in the condition is calculated for every row; it is slow on a large table and the result is per row. If the condition is about customers or products, write FILTER(VALUES(customer column), …)."
  ],
  "intersectRel": [
   "Passing a filter with INTERSECT",
   "TREATAS gives the same result with less work: CALCULATE([measure], TREATAS(VALUES(source), target))."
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
  "evalLog": [
   "EVALUATEANDLOG left behind",
   "It is a debugging function and should not stay in a published model."
  ],
  "rlsText": [
   "Text function in row-level security",
   "The condition runs in every query; functions such as LOWER or LEFT slow every visual on a large table. DAX ignores letter case, so LOWER is not needed. If you must split text, make a column in Power Query."
  ],
  "dqTime": [
   "Date function on a DirectQuery table",
   "Every visual sends long, slow queries to the source. Set the storage mode of the calendar table to Dual or Import."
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
  "sameColumn": [
   "The same information is used from two related tables",
   "One place in the report uses one column and another place uses the other; when one is filtered, the values left in the other can differ. Use only the column in the dimension table and remove the other."
  ],
  "bidiLarge": [
   "Both-way relationship on a column with many values",
   "Each selection carries this many values backwards, which slows the report. Make it single direction and use CROSSFILTER in the measure that needs it."
  ],
  "longText": [
   "Many long texts",
   "A different long text in every row cannot be compressed and makes the file large. Remove it in Power Query if the report does not need it."
  ],
  "dateAndTime": [
   "Date stored with its time",
   "Every second counts as a separate value, so the column grows and does not match the calendar. Split it into a date and a time column in Power Query."
  ],
  "wildDate": [
   "The date column contains a far-off date",
   "The auto date table creates a row for every day between the earliest and latest date; a date such as 1015 or 9999 inflates it. Fix the date or turn auto date off."
  ],
  "bigTable": [
   "Very large table refreshed in one piece",
   "Every refresh reads all rows again. With incremental refresh only the latest period is refreshed."
  ],
  "textKey": [
   "Large relationship on a text column",
   "Text keys take more space and slow filtering on a large table. Use a numeric key if you can."
  ],
  "manyCalcCols": [
   "Many calculated columns",
   "Calculated columns lengthen the refresh and compress less than columns from the source. Move what you can to Power Query or the source."
  ],
  "dqNoAgg": [
   "DirectQuery transaction table without a summary table",
   "Every visual queries the detail rows. Add an aggregation table if the table is very large; it is fine if it is small."
  ],
  "sameQuery": [
   "Tables that load the same query",
   "Two tables load exactly the same data. If one was copied and its source not changed, the report shows the wrong file. If it is loaded twice on purpose (origin and destination city), make the second query reference the first so the data is read once."
  ],
  "deadButton": [
   "Button that goes nowhere",
   "The button action is on but its destination is empty or deleted. Pick a destination under Format → Action, or turn the action off."
  ],
  "deadBookmark": [
   "Bookmark that looks for a deleted page or visuals",
   "Opening the bookmark does not show the expected view. Update the bookmark or delete it."
  ],
  "openPage": [
   "Report opens on a hidden or deleted page",
   "A report opens on the page that was active when it was saved. Go to the page readers should see first and save again."
  ],
  "pinnedYear": [
   "Filter with a year picked by hand",
   "When a new year starts the report stays on the old one. Use a relative date filter or a \"this year\" column in the calendar. It is fine if the year was chosen on purpose."
  ],
  "emptyVisual": [
   "Visual with no fields",
   "Readers see an empty frame. Add a field or delete the visual."
  ],
  "slicerSearch": [
   "Search left in a slicer",
   "The report was saved with a word typed in the search box. Readers see only part of the list and think the missing values do not exist. Clear the search and save the report again."
  ],
  "lowContrast": [
   "Text that is hard to read",
   "The text colour is too close to the background. Small text needs a contrast of at least 4.5, large text at least 3 (WCAG 2.2). Colours are read from the visual, your organisation's theme or the Power BI theme; a visual is skipped when its background is not certain (picture, overlapping visuals, conditional colour). Move the text colour away from the background."
  ],
  "cutVisual": [
   "Visual running over the page edge",
   "Readers cannot see the part outside the page. Move the visual inside or make it smaller."
  ],
  "manyVisuals": [
   "Page with more than 20 visuals",
   "Each visual sends its own query and the page opens slowly. Move details to a second page or a tooltip. Text boxes, images and buttons are not counted."
  ],
  "offPage": [
   "Visual outside the page",
   "Readers cannot see it but the report still loads it. Delete it if it was kept as a spare."
  ],
  "popupPage": [
   "Tooltip or drillthrough page visible in the tabs",
   "A reader who opens it from the tab sees unfiltered results for all data. Right-click the page and hide it. It is fine if the page is also meant to be opened on its own."
  ],
  "noData": [
   "Visual with \"Show items with no data\" on",
   "Empty rows are calculated too, which makes the visual slower and longer. Turn it off in the field menu unless you want to show empty months or products."
  ],
  "unusedVisual": [
   "Custom visual that is not used in the report",
   "It is on no page but still loads with the file. Right-click its icon in the Visualizations pane and remove it."
  ],
  "noFormat": [
   "Ratio or average without a format",
   "It appears as 0.1834527 on the visual. Select the measure and set a percentage or decimal places under Measure tools."
  ],
  "noCalendar": [
   "Dates are used but there is no calendar table",
   "Last-year and year-to-date results are not possible and days without transactions do not appear. Add a calendar table and relate it to this column."
  ],
  "unusedVar": [
   "Unused variable",
   "The variable is defined but appears nowhere. It misleads the reader and can be deleted."
  ],
  "countRows": [
   "SUMX used to count rows",
   "SUMX ( VALUES ( … ), 1 ) is the long way to count rows. COUNTROWS ( VALUES ( … ) ) gives the same result and readers see at once what it does."
  ],
  "refStyle": [
   "Column without its table, or measure with one",
   "If columns are written Sales[Amount] and measures [Revenue], readers can tell them apart at a glance, and adding a measure with the same name does not break the formula."
  ],
  "unusedFunc": [
   "User-defined function that is never called",
   "It is defined in the model, but no measure, column, calculation item, role or function calls it. If it must stay, say why in its description; otherwise delete it."
  ],
  "doubleCol": [
   "Approximate decimal (double) column",
   "Values are stored approximately; totals can be off by cents and take more space. Use \"Fixed decimal number\" for money. It is fine for ratios and measurements."
  ],
  "wrapper": [
   "Measure that only repeats another measure",
   "The same number gets two names. Keep one, unless the other name or format is intentional."
  ],
  "plusZero": [
   "Measure ending with \"+ 0\"",
   "It returns zero instead of blank, so items without data fill the table and the visual slows down. If only a card needs it, make a separate measure."
  ],
  "visibleKey": [
   "Key column visible in the field list",
   "If a report author drags this column, items without transactions are missing and the filter does not reach other tables. Hide it so the column of the other table is used."
  ],
  "hiddenSpace": [
   "Invisible space at the start or end of the name",
   "It looks like two items have the same name, and the name does not match in formulas or source mapping. Type the name again."
  ],
  "sameFormula": [
   "Measures with exactly the same formula and format",
   "When one is changed and the other forgotten, the same name shows two different numbers. Keep one and point the users of the others to it."
  ],
  "extCase": [
   "Filter on the extension skips capital letters",
   "Power Query is case sensitive: with \".csv\", REPORT.CSV is not read and there is no warning. Write Text.Lower([Extension]) = \".csv\"."
  ],
  "snowflake": [
   "Table linked in steps",
   "The filter passes through two relationships and the field list is scattered. You can merge the small table into the one it is linked to in Power Query."
  ],
  "emptyCalcGroup": [
   "Calculation group without items",
   "It does nothing, yet it turns off automatic totals for columns. Add an item or delete it."
  ],
  "noDesc": [
   "Measure without a description",
   "Descriptions help whoever takes over the report, and Copilot. Start with the most used ones."
  ],
  "noAlt": [
   "Visual without alternative text",
   "People who use a screen reader learn what the visual shows from this text. Write one sentence under Format → General → Alt text."
  ],
  "manyPages": [
   "Report with more than 10 pages",
   "Readers struggle to find what they need, and the report is probably doing several jobs. Split it by topic or move details to a drill-through page. Hidden pages are not counted."
  ],
  "crowdedVisual": [
   "Chart with more than 6 fields",
   "Many fields make a chart hard to read and its query heavier. Split it into two visuals or move fields to the tooltip. Tables and matrices are not counted."
  ],
  "manyTopN": [
   "Page with a Top N filter on more than four visuals",
   "A Top N filter runs an extra query for each visual. Rank in a measure or use fewer visuals."
  ],
  "manyAdvanced": [
   "Page with an advanced filter on more than four visuals",
   "When the same condition is written on each visual, changing one leaves the others behind. Move the shared condition to the page filter."
  ],
  "tallPage": [
   "Tall page that does not fit the screen",
   "Visuals at the bottom are missed at first sight, or the page shrinks and becomes hard to read. Split the page in two."
  ],
  "ownColor": [
   "Colour typed by hand instead of the theme",
   "When the theme changes, these visuals keep the old colour. Pick one of the theme colours in the Format pane."
  ],
  "hiddenData": [
   "Data visual that stays hidden",
   "The visual is hidden and no bookmark shows it, so readers never see it. Its fields still count as used in the model, which misleads whoever maintains the report. Delete it if it is not needed."
  ],
  "tabOrder": [
   "Keyboard order does not follow the page",
   "Someone moving with the Tab key does not start at the top visual but at one further down or to the right. Fix the tab order in the Selection pane."
  ],
  "savedPage": [
   "The report does not open on its first page",
   "A report opens on the page that was open when it was saved. If that was not on purpose, go to the first page and save again."
  ],
  "savedPick": [
   "Slicer saved with a selection",
   "The report opens with these selections for everyone, and readers may not notice that the numbers are filtered. If that was not on purpose, clear the selection and save again."
  ],
  "pageName": [
   "Page without a name",
   "It still has the name Power BI gave it. Change it to what readers should see on the tab."
  ],
  "reportMeasure": [
   "Measure written in the report, not in the model",
   "Other reports cannot see these measures; the same calculation is written again there and drifts apart. Move the shared ones to the model."
  ],
  "fixedServer": [
   "Server name typed into many queries",
   "When the server changes, every query has to be fixed, and a forgotten one keeps reading the old server. Move the name to a parameter."
  ]
 }
};
