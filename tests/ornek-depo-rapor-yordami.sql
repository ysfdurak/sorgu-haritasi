CREATE OR ALTER PROCEDURE rapor.usp_GunlukSevkiyatOzeti
    @Tarih date,
    @DepoId int = NULL
WITH EXECUTE AS OWNER
AS
BEGIN
    SET NOCOUNT ON;

    -- 1) Günün sevkiyatları: sabit metinli dinamik SQL (depo filtresi parametreyle)
    DECLARE @SQL nvarchar(max) = N'
        SELECT s.SevkId, s.DepoId, s.MusteriId, s.KoliAdet, s.Agirlik, s.CikisZamani
        FROM depo.Sevkiyat s WITH (NOLOCK)
        WHERE CAST(s.CikisZamani AS date) = @Tarih
          AND (@DepoId IS NULL OR s.DepoId = @DepoId)';

    CREATE TABLE #Sevk (SevkId int, DepoId int, MusteriId int, KoliAdet int, Agirlik decimal(10,2), CikisZamani datetime2);
    INSERT INTO #Sevk (SevkId, DepoId, MusteriId, KoliAdet, Agirlik, CikisZamani)
    EXEC sp_executesql @SQL, N'@Tarih date, @DepoId int', @Tarih = @Tarih, @DepoId = @DepoId;

    -- 2) Rampa bazında toplama listesi: yordamdan
    CREATE TABLE #Rampa (DepoId int, RampaNo int, PlanlananSaat time);
    INSERT INTO #Rampa (DepoId, RampaNo, PlanlananSaat)
    EXEC depo.usp_RampaPlani @Tarih = @Tarih;

    -- 3) Özet: depo ve müşteri bazında, rampa planına göre gecikme
    SELECT d.DepoAdi,
           m.MusteriAdi,
           COUNT(*)                         AS SevkSayisi,
           SUM(s.KoliAdet)                  AS ToplamKoli,
           SUM(s.Agirlik)                   AS ToplamAgirlik,
           SUM(CASE WHEN CAST(s.CikisZamani AS time) > r.PlanlananSaat THEN 1 ELSE 0 END) AS GecikenSevk
    FROM #Sevk s
    JOIN depo.Depo d       ON d.DepoId = s.DepoId
    LEFT JOIN satis.Musteri m ON m.MusteriId = s.MusteriId
    LEFT JOIN #Rampa r     ON r.DepoId = s.DepoId
    WHERE m.Aktif = 1
    GROUP BY d.DepoAdi, m.MusteriAdi
    ORDER BY ToplamKoli DESC;

    -- 4) Günlük özet tablosunu güncelle; kaynakta olmayan günlük kaydı sil
    MERGE rapor.GunlukOzet AS h
    USING (SELECT DepoId, SUM(KoliAdet) AS Koli FROM #Sevk WHERE KoliAdet > 0 GROUP BY DepoId) AS k
       ON h.DepoId = k.DepoId AND h.Tarih = @Tarih
    WHEN MATCHED THEN UPDATE SET h.Koli = k.Koli
    WHEN NOT MATCHED BY TARGET THEN INSERT (DepoId, Tarih, Koli) VALUES (k.DepoId, @Tarih, k.Koli)
    WHEN NOT MATCHED BY SOURCE THEN DELETE
    OUTPUT $action, inserted.DepoId INTO rapor.OzetLog (Islem, DepoId);

    -- 5) Arşiv tablosu adı aya göre değişir: okunamaz, uyarı vermeli
    DECLARE @Arsiv nvarchar(max) = N'INSERT INTO arsiv.Sevkiyat_' + FORMAT(@Tarih, 'yyyyMM') + N' SELECT * FROM #Sevk';
    EXEC (@Arsiv);
END;
