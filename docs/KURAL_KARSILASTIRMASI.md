# Kural karşılaştırması: yaygın bir SQL Server denetim aracına göre neyimiz eksik

31 Aralık 2026. Aracın herkese açık listesindeki 128 kuralın her biri için kendi yazdığımız bir hatalı, bir doğru örnek denendi. Aracın kendisi çalıştırılmadı; liste onundur, açıklamalar bizimdir.

| | 0.12.0 | 0.13.2 | 0.14.0, ekip kuralları kapalı | 0.14.0, ekip kuralları açık |
|---|---|---|---|---|
| Hatalı örneği söyleyen | 19 | 72 | 74 | 127 |
| Yalnız tehlikeli biçimde söyleyen | 5 | 6 | 6 | 0 |
| Söylemeyen | 104 | 50 | 48 | 1 |

**Ekip kuralları (0.14.0).** Aşağıda "söylemediklerimiz" diye ayrılan alışkanlık kuralları artık isteğe bağlı: hız, tasarım, ad ve biçim olmak üzere dört grupta 106 kural. Hata sayılmaz, puana ve kalite kapısına girmez, kapalı gelir. Söylemediğimiz tek kural "geçici tablo mu tablo değişkeni mi" tercihidir. Aşağıdaki iki bölüm ekip kuralları kapalıyken geçerlidir.

## Yalnız tehlikeli biçimde söylediklerimiz (6)

`SELECT *`: görünümde, ara adımda, `INSERT` ve imleçte · `EXEC (metin)`: yordam parametresi metne ekleniyorsa · bırakılmayan imleç: `LOCAL` değilse · hata yakalamayan işlem: iki ya da daha çok yazma varsa · `BEGIN` olmadan iki satırlık `IF`: ikinci satır da içerden yazılmışsa · alt sorgunun birden çok satır döndürebilmesi: tablonun anahtarı biliniyorsa (şema ya da `CREATE TABLE`).

## Söylemediklerimiz (50) ve nedeni

Bu listenin ilk hâlinde "yapılabilir" dediğimiz 15 kural aynı gün ele alındı: 13'ü eklendi, ikisi gerçek dosyada okununca bırakıldı. Uyarı düzeyi bilgidir; sonuç doğru, iş gereksiz yavaş ya da yanıltıcıdır.

**Bilerek yazılan ipuçları ve ayarlar (14).** Yazan kişi ne istediğini biliyordur; her birini uyarmak gürültü olur.
Dizin, birleştirme ve sorgu ipucu (3) · `FORCEPLAN` · `WAITFOR` · `SELECT INTO` · `SET NOCOUNT` iki kural · tanım ve veri komutlarının karışması · tablo değişkeni mi geçici tablo mu (2) · `sp_executesql` kullanımı · her çalıştırmada yeniden derlenen yordam (2.525 dosyada 58 kez çıktı, bakım araçları bilerek yazıyor) · `STATIC` imleç (seçenek bilerek yazılmıştır).

**Yazım, adlandırma ve biçim (28).** Sonucu değiştirmez; biçimlendirici aracın işidir.
Şema adı yazılmamış nesne (3) · `!=` yerine `<>` · `TOP 10` ayraçsız · takma ad biçimi (2) · tırnaklı takma ad · üç ve dört parçalı sütun adı · `BEGIN … END` olmayan yordam · eski imleç yazımı · imleç kapsamı yazılmamış · aynı imleç adının yeniden kullanımı · `GOTO` · adsız parametre (2) · `NULL`/`NOT NULL` yazılmamış sütun · 1–2 karakterlik `varchar` · dizin türü yazılmamış · `CASE` içinde `ELSE` yok · dönüş kodu yok (2) · virgülle birleştirme · `EXISTS` yerine `IN` · işlev ve tablo adı kalıbı (2) · `sp_` ile başlayan ad · `READONLY` yazımı.

**Tasarım tercihi (8).** Doğrusu kuruma göre değişir.
`money` türü · `sql_variant` türü · başka veritabanındaki nesneye başvuru (4) · `INSERT … EXEC` · dinamik SQL'de `EXECUTE AS`.

## Bir başka aracın kendi test dosyalarında (1 Ocak 2027)

Açık kaynak bir T-SQL denetim aracının deposundaki 71 test dosyası ve onlara yazılmış beklenen bulgular kullanıldı. Dosyaları ve beklentiyi biz seçmedik. Aracın kendisi çalıştırılmadı.

| | 0.12.0 | Şimdi |
|---|---|---|
| Sonucu, güvenliği ya da çalışmayı etkileyen beklenen bulgu | 17 / 39 | 36 / 39 |
| Yazım ve tercih kuralları (büyük harf, noktalı virgül, takma ad, şema adı …) | sayılmadı | sayılmadı |
| Onların temiz dediği 15 dosyada uyarı | 3 | 3 |

- **Kalan 3:** kullanıcı işlevinden geçen parametre (`dbo.QUOTENAME` adı taklit eden örnek) · yordamda düz `SELECT *` · tek yazmalı işlemde `XACT_ABORT`.
- **Temiz dosyadaki 3 uyarı** bilgi düzeyindedir: ağır kurulan imleç, anahtarsız tablo, tablo adı yazılmamış sütun.
- **Onların da söylemediği hata:** örneklerinden birinde `IF EXISTS (SELECT COUNT(*) …)` vardı; bu koşul kayıt olmasa da doğru çıkar. Kural olarak eklendi.
- **Yanlış alarmımız:** `UPDATE uye … FROM dbo.uye d` yazımında hedef ikinci tablo sanılıyordu, düzeltildi.
- **Gürültü:** 1.892 gerçek T-SQL dosyasında eski ve yeni sonuç karşılaştırıldı. Eskiden bulunan hiçbir enjeksiyon kaybolmadı, 22 dosyada yeni parametre bulundu; değişen satırların hepsi okundu.
