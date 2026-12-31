# Kural karşılaştırması: yaygın bir SQL Server denetim aracına göre neyimiz eksik

31 Aralık 2026. Aracın herkese açık listesindeki 128 kuralın her biri için kendi yazdığımız bir hatalı, bir doğru örnek denendi. Aracın kendisi çalıştırılmadı; liste onundur, açıklamalar bizimdir.

| | 0.12.0 | Şimdi |
|---|---|---|
| Hatalı örneği söyleyen | 19 | 60 |
| Yalnız tehlikeli biçimde söyleyen | 5 | 5 |
| Söylemeyen | 104 | 63 |

## Yalnız tehlikeli biçimde söylediklerimiz (5)

`SELECT *`: görünümde, ara adımda, `INSERT` ve imleçte · `EXEC (metin)`: yordam parametresi metne ekleniyorsa · bırakılmayan imleç: `LOCAL` değilse · hata yakalamayan işlem: iki ya da daha çok yazma varsa · `BEGIN` olmadan iki satırlık `IF`: ikinci satır da içerden yazılmışsa.

## Söylemediklerimiz (63) ve nedeni

**Yapılabilir, sırada (15).** Sonucu, hızı ya da güvenliği etkileyebilir. Gerçek dosyada kaç kez boşuna söyleyeceği ölçülmeden eklenmez.
Doldurulup okunmayan geçici tablo · alt sorgunun birden çok satır döndürebilmesi (şemayla) · yordam çağrısında değişken türü uyumsuzluğu · tetikleyicide `PRINT` · birincil anahtarı ve kümelenmiş dizini olmayan tablo · `INSERT … SELECT … ORDER BY` · her çalıştırmada yeniden derlenen yordam · sabit döndüren işlev · imleçte ileri yönlü/salt okunur seçeneği yok (2) · `ANSI_PADDING` ve `QUOTED_IDENTIFIER` kapalı (3) · numaralı yordam (`;1`) · eski `::fn_` çağrısı.

**Bilerek yazılan ipuçları ve ayarlar (12).** Yazan kişi ne istediğini biliyordur; her birini uyarmak gürültü olur.
Dizin, birleştirme ve sorgu ipucu (3) · `FORCEPLAN` · `WAITFOR` · `SELECT INTO` · `SET NOCOUNT` iki kural · tanım ve veri komutlarının karışması · tablo değişkeni mi geçici tablo mu (2) · `sp_executesql` kullanımı.

**Yazım, adlandırma ve biçim (28).** Sonucu değiştirmez; biçimlendirici aracın işidir.
Şema adı yazılmamış nesne (3) · `!=` yerine `<>` · `TOP 10` ayraçsız · takma ad biçimi (2) · tırnaklı takma ad · üç ve dört parçalı sütun adı · `BEGIN … END` olmayan yordam · eski imleç yazımı · imleç kapsamı yazılmamış · aynı imleç adının yeniden kullanımı · `GOTO` · adsız parametre (2) · `NULL`/`NOT NULL` yazılmamış sütun · 1–2 karakterlik `varchar` · dizin türü yazılmamış · `CASE` içinde `ELSE` yok · dönüş kodu yok (2) · virgülle birleştirme · `EXISTS` yerine `IN` · işlev ve tablo adı kalıbı (2) · `sp_` ile başlayan ad · `READONLY` yazımı.

**Tasarım tercihi (8).** Doğrusu kuruma göre değişir.
`money` türü · `sql_variant` türü · başka veritabanındaki nesneye başvuru (4) · `INSERT … EXEC` · dinamik SQL'de `EXECUTE AS`.
