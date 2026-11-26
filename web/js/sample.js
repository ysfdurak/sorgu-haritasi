// Örnek sorgu: Yıldız Ev & Yaşam (kurgusal şirket) depo performans raporu.
// Devralınmış bir raporun tipik hâli: dört CTE, bir pencere fonksiyonu ve birkaç bilinen tuzak.
// Bilerek konan tuzaklar (Riskler sekmesinde çıkmalı):
//  - hedefler LEFT JOIN'i WHERE'deki hd.saatlik_hedef > 0 koşulu yüzünden fiilen INNER JOIN (yüksek)
//  - personel_vardiya LEFT JOIN'i hiçbir sütunu kullanılmadan bağlanmış; vardiyada birden çok kişi varsa satırlar çoğalır
//  - NOLOCK, YEAR() ile filtre, BETWEEN ile gün sonu, kullanılmayan CTE, CTE içinde TOP 100 PERCENT … ORDER BY
const HEAD = {
  tr: `-- Yıldız Ev & Yaşam · Depo performans raporu (günlük, depo ve vardiya bazında)
-- Devralınan rapor: toplanan satır, saatlik verim, hedef ve hata oranı`,
  en: `-- Yıldız Ev & Yaşam (fictional company) · Warehouse performance report (daily, per warehouse and shift)
-- Inherited report: picked lines, lines per hour, target and error rate`
};
const BODY = `
WITH toplama AS (
    SELECT t.depo_kodu,
           t.vardiya,
           CAST(t.bitis_zamani AS date)                                  AS gun,
           COUNT(*)                                                      AS toplanan_satir,
           SUM(t.adet)                                                   AS toplanan_adet,
           SUM(DATEDIFF(second, t.baslangic_zamani, t.bitis_zamani)) / 3600.0 AS calisma_saati
    FROM wms.toplama_gorevi t WITH (NOLOCK)
    WHERE YEAR(t.bitis_zamani) = 2026
      AND t.durum = 'TAMAMLANDI'
    GROUP BY t.depo_kodu, t.vardiya, CAST(t.bitis_zamani AS date)
),
hatalar AS (
    SELECT h.depo_kodu,
           CAST(h.kayit_zamani AS date) AS gun,
           COUNT(*)                     AS hata_sayisi
    FROM kalite.toplama_hatasi h
    WHERE h.kayit_zamani BETWEEN '2026-01-01' AND '2026-10-31'
    GROUP BY h.depo_kodu, CAST(h.kayit_zamani AS date)
),
hedefler AS (
    SELECT TOP 100 PERCENT depo_kodu, vardiya, saatlik_hedef
    FROM plan.verim_hedefi
    ORDER BY depo_kodu
),
gecen_yil AS (
    SELECT depo_kodu, AVG(saatlik_verim) AS ortalama_verim
    FROM rapor.verim_2025
    GROUP BY depo_kodu
)
SELECT d.depo_adi,
       tp.vardiya,
       tp.gun,
       tp.toplanan_satir,
       tp.toplanan_satir / NULLIF(tp.calisma_saati, 0)          AS saatlik_verim,
       hd.saatlik_hedef,
       ISNULL(ht.hata_sayisi, 0) * 1.0 / tp.toplanan_satir      AS hata_orani,
       RANK() OVER (PARTITION BY tp.gun
                    ORDER BY tp.toplanan_satir / NULLIF(tp.calisma_saati, 0) DESC) AS gunluk_sira
FROM toplama tp
JOIN depo d                   ON d.depo_kodu = tp.depo_kodu
LEFT JOIN hatalar ht          ON ht.depo_kodu = tp.depo_kodu AND ht.gun = tp.gun
LEFT JOIN hedefler hd         ON hd.depo_kodu = tp.depo_kodu AND hd.vardiya = tp.vardiya
LEFT JOIN personel_vardiya pv ON pv.depo_kodu = tp.depo_kodu AND pv.vardiya = tp.vardiya
WHERE d.aktif = 1
  AND hd.saatlik_hedef > 0
ORDER BY tp.gun, d.depo_adi;
`;
export function sampleSql(lang = 'tr') { return (HEAD[lang] || HEAD.tr) + '\n' + BODY.replace(/^\n/, ''); }
