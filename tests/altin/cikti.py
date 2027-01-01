"""Çıktı envanteri: MCP araçlarının her parametresi ve cümlesi, komut satırının eşiği, çıkış kodu ve seçenekleri. Beklenenler elle yazıldı.

MCP satırı: (konu, araç, argümanlar, {ad: (desen, bulunmalı mı)}[, seçenek]). Komut satırı: (konu, dosyalar, seçenekler, çıkış kodu, {ad: (desen, …)}).
Desen yalnız bilgiyi arar (ad, sayı, kod), cümlenin yazılışını değil; anlam.mjs'in tek biçimine bakar: başlık "# ", madde "- ", kod "kod: ", kalın yazı ve "·" yok. {k}: sorunun kendi klasörü.
"""
import json, random
from bi import bi_model, bi_dosya

Q = "WITH q AS (\n  SELECT s.durum, s.tutar, s.adet, s.tur FROM dbo.satis s WHERE s.tur = 1\n)\nSELECT q.durum, SUM(q.tutar) AS ciro\nFROM q\nJOIN dbo.musteri m ON m.kod = q.adet\nWHERE m.aktif > 1\nGROUP BY q.durum\nHAVING MAX(q.adet) > 2\nORDER BY q.durum"
KARISIK = "SELECT s.a / s.b AS x\nFROM t s\nWHERE s.a = NULL AND s.c LIKE '%x' AND (s.c = 'B' OR s.d = 'A' AND s.b = 2)"  # 1 yüksek, 1 orta, 2 bilgi
IKI = "SELECT s.a FROM t s;\nSELECT TOP 5 s.b FROM u s;"
AKIS = {"a.sql": "INSERT INTO dbo.ara (id, tutar) SELECT s.id, s.tutar FROM dbo.ham s", "b.sql": "INSERT INTO dbo.son (id, ciro) SELECT x.id, SUM(x.tutar) FROM dbo.ara x GROUP BY x.id", "alt/c.sql": "SELECT TOP 5 z.id FROM dbo.son z", "d.sql": "SELECT s.id FROM dbo.ham s WHERE s.durum = NULL"}
SEMA = "CREATE TABLE satis (id int NOT NULL PRIMARY KEY, gun date, tutar decimal(9,2))"
V, Y = True, False
# Power BI: elle yazılmış küçük model. Satır numaraları S.tmdl içindedir.
_g = lambda ad, tur, t, n: json.dumps({"name": ad, "position": {"x": 0, "y": 0, "width": 9, "height": 9}, "visual": {"visualType": "card", "query": {"queryState": {"Values": {"projections": [{"field": {tur: {"Expression": {"SourceRef": {"Entity": t}}, "Property": n}}, "queryRef": f"{t}.{n}"}]}}}}})
_M, _P = "P/M.SemanticModel/definition/", "P/M.Report/definition/"
PBI = {_M + "tables/S.tmdl": "table S\n\tcolumn A\n\t\tdataType: int64\n\t\tsourceColumn: a\n\tmeasure M1 = IFERROR([M4], 0)\n\tmeasure M2 = SUM([A])\n\tmeasure M3 = CALCULATE([M4], FILTER(S, S[A] > 5))\n\tmeasure M4 = SUM(S[A])\n\tmeasure M5 = [M4] / [M2]\n\tmeasure M6 = [M4] / 2\n\tmeasure M7 = DIVIDE([M4], [M2])\n\tmeasure M8 = SUM(S[Yok])\n\tmeasure M9 = CALCULATE([M4], FILTER(VALUES(S[A]), S[A] > 5))\n",
       _M + "tables/T.tmdl": "table T\n\tcolumn A\n\t\tdataType: int64\n\t\tsourceColumn: a\n\tcolumn B\n\t\tdataType: int64\n\t\tsourceColumn: b\n",
       _M + "relationships.tmdl": "relationship r1\n\tfromColumn: S.A\n\ttoColumn: T.A\n\tfromCardinality: many\n\ttoCardinality: many\n\nrelationship r2\n\tfromColumn: S.A\n\ttoColumn: T.B\n\tcrossFilteringBehavior: bothDirections\n",
       "P/M.Report/definition.pbir": '{"version":"1.0","datasetReference":{"byPath":{"path":"../M.SemanticModel"}}}', _P + "pages/p1/page.json": '{"name":"p1","displayName":"Ana"}',
       _P + "pages/p1/visuals/v1/visual.json": _g("v1", "Measure", "S", "M1"), _P + "pages/p1/visuals/v2/visual.json": _g("v2", "Column", "S", "Silinen"), _P + "pages/p1/visuals/v3/visual.json": _g("v3", "Measure", "S", "Rap"),
       _P + "bookmarks/b1.bookmark.json": '{"name":"b1","displayName":"b","explorationState":{"sections":{"p1":{"visualContainers":{}}}}}', _P + "reportExtensions.json": '{"name":"extension","entities":[{"name":"S","measures":[{"name":"Rap","dataType":"Double","expression":"[M7] * 2"}]}]}'}
# Zincir: ham → #a → ozet → Power Query (yeniden adlandırma, hatalı satırları atma) → ölçü → görsel
DINAMIK = {"yukle.sql": "CREATE PROCEDURE dbo.yukle @yil int AS\nDECLARE @k nvarchar(max) = N'INSERT INTO dbo.son (ciro, sayi) SELECT SUM(h.tutar), MAX(h.adet) ';\nSET @k += N'FROM dbo.ham h WHERE h.yil = ' + CAST(@yil AS nvarchar(4));\nEXEC sp_executesql @k;"}
ZINCIR = {"yukle.sql": "CREATE PROCEDURE dbo.yukle AS BEGIN\nSELECT h.brut, h.kdv INTO #a FROM dbo.ham h;\nINSERT INTO dbo.ozet (net, adet) SELECT a.brut - a.kdv, 1 FROM #a a;\nINSERT INTO dbo.baska (x) SELECT z.adet FROM dbo.ham z;\nEND",
          _M + "tables/S.tmdl": "table S\n\tmeasure Top = SUM(S[Net])\n\tcolumn Net\n\t\tdataType: decimal\n\t\tsourceColumn: Net\n\tpartition S = m\n\t\tmode: import\n\t\tsource =\n\t\t\tlet\n\t\t\t\tK = Sql.Database(\"s\", \"d\"),\n\t\t\t\tO = K{[Schema=\"dbo\",Item=\"ozet\"]}[Data],\n\t\t\t\tR = Table.RenameColumns(O, {{\"net\", \"Net\"}}),\n\t\t\t\tE = Table.RemoveRowsWithErrors(R)\n\t\t\tin\n\t\t\t\tE\n",
          "P/M.Report/definition.pbir": PBI["P/M.Report/definition.pbir"], _P + "pages/p1/page.json": '{"name":"p1","displayName":"Ana"}', _P + "pages/p1/visuals/v1/visual.json": _g("v1", "Measure", "S", "Top")}
def _b(kural, dz, satir): return {"rule": kural, "sev": dz, "line": satir}  # JSON'da bu alanları taşıyan nesne
def _yok(x): return {"yok": x if isinstance(x, dict) else {"rule": x}}
_akis = lambda ad, k, h: f'<DTS:Executable DTS:ObjectName="{ad}"><DTS:ObjectData><pipeline><components><component componentClassID="Microsoft.OLEDBSource" name="K"><properties>{k}</properties></component><component componentClassID="Microsoft.OLEDBDestination" name="H"><properties><property name="OpenRowset">{h}</property></properties></component></components></pipeline></DTS:ObjectData></DTS:Executable>'
KATMAN = {"Paket.dtsx": '<DTS:Executable DTS:ObjectName="Paket"><DTS:Executable DTS:ObjectName="Iade temizle"><DTS:ObjectData><SQLTask:SqlTaskData SQLTask:SqlStatementSource="DELETE FROM etl.iade WHERE gun &lt; 5;" /></DTS:ObjectData></DTS:Executable>'
                          + _akis("Stok aktar", '<property name="SqlCommand"></property><property name="OpenRowset">[ham].[stok]</property>', "[etl].[stok]") + _akis("Iade aktar", '<property name="SqlCommand">SELECT i.id FROM ham.iade i WHERE i.gun &gt;= ?</property><property name="OpenRowset"></property>', "[etl].[iade]") + "</DTS:Executable>",
          "Rapor.rdl": '<Report><DataSets><DataSet Name="Ozet"><Query><CommandText>SELECT s.id FROM etl.stok s WHERE s.adet &gt; 0</CommandText></Query></DataSet><DataSet Name="Iadeler"><Query><CommandType>TableDirect</CommandType><CommandText>etl.iade</CommandText></Query></DataSet></DataSets></Report>',
          "Model.bim": '{"model":{"tables":[{"name":"Satislar","columns":[],"partitions":[{"source":{"type":"query","query":"SELECT s.id FROM dbo.satislar s"}}]},{"name":"Takvim","columns":[],"partitions":[{"source":{"type":"m","expression":"let k = Sql.Database(\\"s\\", \\"d\\"), t = k{[Schema=\\"dbo\\",Item=\\"takvim\\"]}[Data] in t"}}]}]}}'}
ts = {"diyalekt": "tsql"}
MCP = [
 # sorgu_haritasi
 ("sorgu_haritasi: ifade seçilir", "sorgu_haritasi", {"sql": IKI, "ifade": 2, **ts}, {"ikinci tablo": (r"\bu\b", V), "birinci tablonun sütunu": (r"← t\.a\b", Y), "ikincinin sütunu": (r"u\.b\b", V)}),
 ("sorgu_haritasi: olmayan ifade reddedilir", "sorgu_haritasi", {"sql": IKI, "ifade": 5, **ts}, {}, {"hata": True}),
 ("sorgu_haritasi: sql ve dosya yoksa reddedilir", "sorgu_haritasi", {**ts}, {}, {"hata": True}),
 ("sorgu_haritasi: dosyadan okur", "sorgu_haritasi", {"dosya": "{k}/a.sql", **ts}, {"hedef": (r"dbo\.ara", V), "kaynak": (r"dbo\.ham\.tutar", V)}, {"dosyalar": AKIS}),
 ("sorgu_haritasi: klasör dışındaki dosya okunmaz", "sorgu_haritasi", {"dosya": "/etc/passwd", **ts}, {}, {"hata": True}),
 ("sorgu_haritasi: şema dosyası yıldızı açar", "sorgu_haritasi", {"sql": "SELECT * FROM satis", "sema_dosyasi": "{k}/sema.sql", **ts}, {"gun": (r"satis\.gun", V), "tutar": (r"satis\.tutar", V)}, {"dosyalar": {"sema.sql": SEMA}}),
 ("sorgu_haritasi: şema metni yıldızı açar", "sorgu_haritasi", {"sql": "SELECT * FROM satis", "sema": SEMA, **ts}, {"gun": (r"satis\.gun", V)}),
 ("sorgu_haritasi: okunamayan metin", "sorgu_haritasi", {"sql": "SELEC a FROMM t", **ts}, {}, {"hata": True}),
 ("sorgu_haritasi: CTE'ye giren ve çıkan", "sorgu_haritasi", {"sql": Q, **ts}, {"adım": (r"^- q \(CTE[^\n]*← dbo\.satis", V), "bağ koşulu": (r"m\.kod = q\.adet", V)}),
 # sutun_kokeni
 ("sutun_kokeni yukarı: ara adımdan tabloya", "sutun_kokeni", {"sql": Q, "sutun": "ciro", **ts}, {"kaynak": (r"dbo\.satis\.tutar", V), "ara adım": (r"q\.tutar", V), "ilgisiz sütun": (r"\badet\b", Y)}),
 ("sutun_kokeni aşağı: GROUP BY ve ORDER BY", "sutun_kokeni", {"sql": Q, "sutun": "dbo.satis.durum", "yon": "asagi", **ts}, {"çıktı": (r"^- durum", V), "GROUP BY": (r"GROUP BY", V), "ORDER BY": (r"ORDER BY", V), "WHERE": (r"WHERE", Y), "satır": (r"GROUP BY[^\n]*\b8\b|GROUP BY[^\n]*\b4\b", V)}),
 ("sutun_kokeni aşağı: JOIN ve HAVING", "sutun_kokeni", {"sql": Q, "sutun": "dbo.satis.adet", "yon": "asagi", **ts}, {"JOIN": (r"JOIN", V), "HAVING": (r"HAVING", V), "GROUP BY": (r"GROUP BY", Y), "çıktı ciro": (r"^- ciro", Y)}),
 ("sutun_kokeni aşağı: adımın içindeki WHERE", "sutun_kokeni", {"sql": Q, "sutun": "dbo.satis.tur", "yon": "asagi", **ts}, {"WHERE": (r"WHERE q", V), "HAVING": (r"HAVING", Y)}),
 ("sutun_kokeni aşağı: dıştaki WHERE", "sutun_kokeni", {"sql": Q, "sutun": "dbo.musteri.aktif", "yon": "asagi", "dil": "en", **ts}, {"WHERE": (r"WHERE", V), "JOIN": (r"JOIN", Y)}),
 ("sutun_kokeni aşağı: değer olarak", "sutun_kokeni", {"sql": Q, "sutun": "dbo.satis.tutar", "yon": "asagi", **ts}, {"çıktı": (r"^- ciro", V), "çıktı durum": (r"^- durum", Y), "koşul": (r"WHERE|JOIN|HAVING|GROUP BY", Y)}),
 ("sutun_kokeni aşağı: QUALIFY ve pencere", "sutun_kokeni", {"sql": "SELECT s.id FROM t s QUALIFY ROW_NUMBER() OVER (PARTITION BY s.grup ORDER BY s.gun) = 1", "sutun": "t.grup", "yon": "asagi", "diyalekt": "snowflake"}, {"QUALIFY": (r"QUALIFY", V)}),
 ("sutun_kokeni: olmayan sütun", "sutun_kokeni", {"sql": Q, "sutun": "yokboyle", **ts}, {}, {"hata": True}),
 ("sutun_kokeni aşağı: olmayan sütun", "sutun_kokeni", {"sql": Q, "sutun": "dbo.satis.yok", "yon": "asagi", **ts}, {}, {"hata": True}),
 ("sutun_kokeni: ifade seçilir", "sutun_kokeni", {"sql": IKI, "sutun": "b", "ifade": 2, **ts}, {"kaynak": (r"\bu\.b\b", V)}),
 ("sutun_kokeni: öteki ifadenin sütunu", "sutun_kokeni", {"sql": IKI, "sutun": "a", "ifade": 2, **ts}, {}, {"hata": True}),
 # riskleri_listele
 ("riskleri_listele: hepsi", "riskleri_listele", {"sql": KARISIK, **ts}, {"yüksek": (r"^- Yüksek ", V), "orta": (r"^- Orta ", V), "bilgi": (r"^- Bilgi ", V)}),
 ("riskleri_listele en_az mid", "riskleri_listele", {"sql": KARISIK, "en_az": "mid", **ts}, {"yüksek": (r"^- Yüksek ", V), "orta": (r"^- Orta ", V), "bilgi": (r"^- Bilgi ", Y)}),
 ("riskleri_listele en_az high", "riskleri_listele", {"sql": KARISIK, "en_az": "high", "dil": "en", **ts}, {"yüksek": (r"^- High ", V), "orta": (r"^- Medium ", Y), "bilgi": (r"^- (Info|Note) ", Y)}),
 ("riskleri_listele en_az info", "riskleri_listele", {"sql": KARISIK, "en_az": "info", "dil": "en", **ts}, {"yüksek": (r"^- High ", V), "bilgi": (r"^- (Info|Note) ", V)}),
 ("riskleri_listele: ekip kuralları", "riskleri_listele", {"sql": "select o.id FROM dbo.siparis AS o WHERE o.x != 1", "ekip": ["bicim"], **ts}, {"biçim": (r"^- Biçim .*!= yazımı", V), "ad": (r"^- Adlandırma", Y)}),
 ("riskleri_listele: ifade seçilir", "riskleri_listele", {"sql": IKI, "ifade": 2, **ts}, {"TOP": (r"TOP", V), "satır 2": (r"satır 2\b", V)}),
 ("riskleri_listele: temiz ifade seçilir", "riskleri_listele", {"sql": IKI, "ifade": 1, **ts}, {"TOP": (r"TOP", Y), "risk yok": (r"risk (bulunmadı|yok)", V)}),
 ("riskleri_listele: olmayan ifade", "riskleri_listele", {"sql": IKI, "ifade": 9, **ts}, {}, {"hata": True}),
 ("riskleri_listele: okunamayan SQL temiz değildir", "riskleri_listele", {"sql": "SELEC a FROMM t", **ts}, {"risk yok": (r"risk bulunmadı", Y)}, {"hata": True}),
 ("riskleri_listele: yalnız dinamik SQL", "riskleri_listele", {"sql": "EXEC(@x)", **ts}, {"risk yok": (r"risk bulunmadı", Y)}, {"hata": True}),
 ("riskleri_listele: bir parça okunamadı", "riskleri_listele", {"sql": "SELECT s.a FROM t s;\nEXEC(@x)", **ts}, {"düz risk yok": (r"kural tabanlı bir risk bulunmadı", Y), "satırı": (r"satır 2", V)}),
 ("riskleri_listele: bir parça okunamadı (İngilizce)", "riskleri_listele", {"sql": "SELECT s.a FROM t s;\nEXEC(@x)", "dil": "en", **ts}, {"satırı": (r"line 2", V), "Türkçe kalmış": (r"[ğşıİ]", Y)}),
 ("riskleri_listele: dinamik SQL'in bilinmeyen parçası", "riskleri_listele", {"sql": "CREATE PROC p @t sysname AS\nDECLARE @k nvarchar(max) = N'SELECT s.a FROM ' + QUOTENAME(@t) + N' s';\nEXEC(@k)", **ts}, {"düz risk yok": (r"kural tabanlı bir risk bulunmadı", Y), "hangi parça": (r"@t", V)}),
 ("riskleri_listele: koşulda okunamayan parça", "riskleri_listele", {"sql": "SELECT s.a FROM t s WHERE s.b = = 1", "diyalekt": "postgres"}, {"düz risk yok": (r"kural tabanlı bir risk bulunmadı", Y)}),
 ("riskleri_listele: önerilen yazım ve sonucu değiştirme notu", "riskleri_listele", {"sql": KARISIK, **ts}, {"yazım": (r"s\.a = NULL → s\.a IS NULL", V), "NULLIF": (r"s\.a / NULLIF\(s\.b, 0\)", V)}),
 ("riskleri_listele: İngilizcede Türkçe kalmaz", "riskleri_listele", {"sql": KARISIK, "dil": "en", **ts}, {"Türkçe harf": (r"[ğşıİ]", Y)}),
 # duzeltilmis_sql
 ("duzeltilmis_sql: ifade seçilir", "duzeltilmis_sql", {"sql": "SELECT s.a / s.b AS x FROM t s;\nSELECT s.a / s.c AS y FROM t s;", "ifade": 2, **ts}, {"ikinci": (r"s\.a / NULLIF\(s\.c, 0\)", V), "birinci": (r"NULLIF\(s\.b", Y)}),
 ("duzeltilmis_sql: sonucu değiştiren öneri uygulanmaz", "duzeltilmis_sql", {"sql": "SELECT s.a FROM t s WHERE s.a = NULL", **ts}, {"uygulandı": (r"^kod: ", Y), "listelenir": (r"s\.a IS NULL", V)}),
 ("duzeltilmis_sql: şemayla tarih aralığı", "duzeltilmis_sql", {"sql": "SELECT s.id FROM satis s WHERE YEAR(s.gun) = 2025", "sema": SEMA, **ts}, {"aralık": (r"s\.gun >= '2025-01-01' AND s\.gun < '2026-01-01'", V), "YEAR kaldı": (r"^kod: [^\n]*YEAR", Y)}),
 ("duzeltilmis_sql: ekip kuralları", "duzeltilmis_sql", {"sql": "select top 5 o.id from dbo.siparis o where o.x != 1 order by o.id", "ekip": ["bicim", "ad"], **ts}, {"yazım": (r"SELECT TOP \(5\) o\.id FROM dbo\.siparis AS o WHERE o\.x <> 1 ORDER BY o\.id", V)}),
 ("duzeltilmis_sql: ORDER BY 2", "duzeltilmis_sql", {"sql": "SELECT s.id, s.tutar AS t FROM satis s ORDER BY 2 DESC", **ts}, {"ad": (r"ORDER BY t DESC", V)}),
 # belge_kaydet
 ("belge_kaydet: .md dışına yazmaz", "belge_kaydet", {"sql": IKI, "hedef": "{k}/x.sql", **ts}, {"kaydedildi": (r"Kaydedildi", Y)}, {"dosyalar": {"b.txt": "x"}, "olmamali": "x.sql"}),
 ("belge_kaydet: var olanın üzerine yazmaz", "belge_kaydet", {"sql": IKI, "hedef": "{k}/var.md", **ts}, {}, {"dosyalar": {"var.md": "eski"}, "hata": True}),
 ("belge_kaydet: klasör dışına yazmaz", "belge_kaydet", {"sql": IKI, "hedef": "/tmp/altin-disari-olmamali.md", **ts}, {}, {"hata": True}),
 ("belge_kaydet: yazar", "belge_kaydet", {"sql": Q, "hedef": "{k}/yeni.md", **ts}, {"kaydedildi": (r"yeni\.md", V)}, {"dosyalar": {"b.txt": "x"}, "olmali": {"yeni.md": r"dbo\.satis\.tutar"}}),
 ("belge_kaydet: dil", "belge_kaydet", {"sql": KARISIK, "hedef": "{k}/en.md", "dil": "en", **ts}, {}, {"dosyalar": {"b.txt": "x"}, "olmali": {"en.md": r"never true"}}),
 ("belge_kaydet: varsayılan dil Türkçe", "belge_kaydet", {"sql": KARISIK, "hedef": "{k}/tr.md", **ts}, {}, {"dosyalar": {"b.txt": "x"}, "olmali": {"tr.md": r"hiçbir zaman"}}),
 # proje araçları
 ("proje_tara: sayılar", "proje_tara", {"klasor": "{k}", **ts}, {"dosya": (r"\b4 dosya", V), "ham okuyan 2": (r"dbo\.ham: [^\n]*\b0, [^\n]*\b2", V), "en düşük": (r"d\.sql: 50", V), "bağ": (r"\b2 bağ", V)}, {"dosyalar": AKIS}),
 ("proje_tara: desen süzer", "proje_tara", {"klasor": "{k}", "desen": "^alt", **ts}, {"dosya": (r"\b1 dosya", V), "c": (r"c\.sql", V), "a": (r"\ba\.sql", Y)}, {"dosyalar": AKIS}),
 ("proje_tara: değişen dosyanın etkisi", "proje_tara", {"klasor": "{k}", "degisen": ["a.sql"], "dil": "en", **ts}, {"doğrudan": (r"b\.sql", V), "yazdığı": (r"dbo\.ara", V)}, {"dosyalar": AKIS}),
 ("proje_tara: rapor yazar", "proje_tara", {"klasor": "{k}", "rapor": "{k}/r.md", **ts}, {"yol": (r"r\.md", V)}, {"dosyalar": AKIS, "olmali": {"r.md": r"dbo\.ham"}}),
 ("proje_tara: klasör yok", "proje_tara", {"klasor": "{k}/yok", **ts}, {}, {"dosyalar": AKIS, "hata": True}),
 ("proje_tara: ekip ayarı uygulanır", "proje_tara", {"klasor": "{k}", **ts}, {"= NULL kapalı": (r"= NULL", Y), "yoksayılan dosya": (r"c\.sql", Y), "öteki dosya": (r"b\.sql", V)}, {"dosyalar": {**AKIS, ".sorgu-haritasi.json": '{"kurallar":{"eqNull":"kapali"},"yoksay":["alt/**"]}'}}),
 ("proje_tara: farklı formüllü metrik", "proje_tara", {"klasor": "{k}", **ts}, {"metrik": (r"^- ciro: [^\n]*tutar\)[^\n]*indirim", V), "üç harfli": (r"^- kdv: ", V), "aynı formül": (r"^- adet_top", Y), "genel ad": (r"^- (sayi|n): ", Y)}, {"dosyalar": {"a.sql": "SELECT SUM(s.tutar) AS ciro, SUM(s.adet) AS adet_top, SUM(s.x) AS kdv, COUNT(*) AS n FROM satis s", "b.sql": "SELECT SUM(k.tutar - k.indirim) AS ciro, SUM(k.adet) AS adet_top, SUM(k.x * 2) AS kdv, SUM(k.y) AS n FROM satis k"}}),
 ("tablo_etkisi: halkalar", "tablo_etkisi", {"klasor": "{k}", "tablo": "dbo.ham", **ts}, {"a okur": (r"^- a\.sql", V), "d okur": (r"^- d\.sql", V), "b 2. halka": (r"^- b\.sql[^\n]*\b2", V), "c 3. halka": (r"^- alt/c\.sql[^\n]*\b3", V)}, {"dosyalar": AKIS}),
 ("tablo_etkisi: yazan dosya", "tablo_etkisi", {"klasor": "{k}", "tablo": "[dbo].[son]", "dil": "en", **ts}, {"yazan b": (r"^- b\.sql[^\n]*INSERT", V), "okuyan c": (r"^- alt/c\.sql", V), "a": (r"^- a\.sql", Y)}, {"dosyalar": AKIS}),
 ("tablo_etkisi: olmayan tablo", "tablo_etkisi", {"klasor": "{k}", "tablo": "dbo.yok", **ts}, {"a": (r"a\.sql", Y)}, {"dosyalar": AKIS}),
 ("tablo_etkisi: SSIS paketi, tablo kaynağı ve hedefi", "tablo_etkisi", {"klasor": "{k}", "tablo": "ham.stok", **ts}, {"paket okur": (r"^- Paket\.dtsx › Stok aktar", V), "rapor 2. halka": (r"^- Rapor\.rdl › Ozet[^\n]*\b2", V), "öteki akış": (r"Iade aktar", Y)}, {"dosyalar": "KATMAN"}),
 ("tablo_etkisi: SSIS paketi, SQL kaynağı", "tablo_etkisi", {"klasor": "{k}", "tablo": "ham.iade", **ts}, {"paket okur": (r"^- Paket\.dtsx › Iade aktar", V), "Stok akışı": (r"Stok aktar", Y)}, {"dosyalar": "KATMAN"}),
 ("tablo_etkisi: SSIS hedefi yazar, SSRS okur", "tablo_etkisi", {"klasor": "{k}", "tablo": "etl.stok", **ts}, {"yazan": (r"^- Paket\.dtsx › Stok aktar[^\n]*INSERT", V), "okuyan": (r"^- Rapor\.rdl › Ozet", V)}, {"dosyalar": "KATMAN"}),
 ("tablo_etkisi: SSIS görevi ve SSRS doğrudan tablo", "tablo_etkisi", {"klasor": "{k}", "tablo": "etl.iade", **ts}, {"temizleyen": (r"^- Paket\.dtsx › Iade temizle", V), "yazan": (r"^- Paket\.dtsx › Iade aktar", V), "doğrudan tablo okuyan": (r"^- Rapor\.rdl › Iadeler", V)}, {"dosyalar": "KATMAN"}),
 ("tablo_etkisi: model.bim SQL ve M kaynağı", "tablo_etkisi", {"klasor": "{k}", "tablo": "dbo.takvim", **ts}, {"model okur": (r"^- Model\.bim › Takvim", V), "öteki tablo": (r"Satislar", Y)}, {"dosyalar": "KATMAN"}),
 ("tablo_etkisi: model.bim SQL sorgusu", "tablo_etkisi", {"klasor": "{k}", "tablo": "dbo.satislar", **ts}, {"model okur": (r"^- Model\.bim › Satislar", V), "öteki tablo": (r"Takvim", Y)}, {"dosyalar": "KATMAN"}),
 ("powerbi_etkisi: model yok", "powerbi_etkisi", {"klasor": "{k}", **ts}, {"ölçü sayısı": (r"\d+ ölçü", Y)}, {"dosyalar": AKIS}),
 *[(f"sema_sorgusu {d}", "sema_sorgusu", {"diyalekt": d, "dil": "en"}, {"katalog": (r, V), "yalnız okur": (r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\s", Y), "Türkçe kalmış": (r"şema sorgusu", Y)}) for d, r in {"tsql": "sys\\.|INFORMATION_SCHEMA", "postgres": "pg_|information_schema", "mysql": "[Ii][Nn][Ff][Oo][Rr][Mm]\\w+_[Ss]", "oracle": "ALL_TAB_COLUMNS", "bigquery": "INFORMATION_SCHEMA", "snowflake": "information_schema|INFORMATION_SCHEMA", "databricks": "information_schema|INFORMATION_SCHEMA", "sqlite": "pragma_table_info"}.items()],
 # surum_karsilastir
 ("surum_karsilastir: dosyadan", "surum_karsilastir", {"eski_dosya": "{k}/a.sql", "dosya": "{k}/a2.sql", **ts}, {"yeni koşul": (r"s\.tutar > 5", V)}, {"dosyalar": {"a.sql": AKIS["a.sql"], "a2.sql": AKIS["a.sql"] + " WHERE s.tutar > 5"}}),
 ("surum_karsilastir: eski yoksa reddeder", "surum_karsilastir", {"sql": Q, **ts}, {}, {"hata": True}),
 ("surum_karsilastir: birleşim türü", "surum_karsilastir", {"eski_sql": "SELECT s.a, u.b FROM t s JOIN u ON u.id = s.uid", "sql": "SELECT s.a, u.b FROM t s LEFT JOIN u ON u.id = s.uid", "diyalekt": "postgres"}, {"eski tür": (r"INNER", V), "yeni tür": (r"LEFT", V)}),
 ("surum_karsilastir: UNION → UNION ALL", "surum_karsilastir", {"eski_sql": "SELECT s.a FROM t s UNION SELECT u.a FROM u", "sql": "SELECT s.a FROM t s UNION ALL SELECT u.a FROM u", "diyalekt": "postgres", "dil": "en"}, {"yeni": (r"UNION ALL", V)}),
 ("surum_karsilastir: DISTINCT ve LIMIT", "surum_karsilastir", {"eski_sql": "SELECT s.a FROM t s ORDER BY s.a LIMIT 5", "sql": "SELECT DISTINCT s.a FROM t s ORDER BY s.a LIMIT 9", "diyalekt": "postgres"}, {"DISTINCT": (r"DISTINCT", V), "eski sınır": (r"\b5\b", V), "yeni sınır": (r"\b9\b", V)}),
 ("surum_karsilastir: yeni bulgu ve giderilen bulgu", "surum_karsilastir", {"eski_sql": "SELECT s.a FROM t s WHERE s.a = NULL", "sql": "SELECT s.a FROM t s WHERE s.a IS NULL AND s.b LIKE '%x'", "diyalekt": "postgres"}, {"1 yeni": (r"\b1 yeni bulgu", V), "1 giderilen": (r"\b1 giderilen", V)}),
 ("surum_karsilastir: şemayla açılan yıldız", "surum_karsilastir", {"eski_sql": "SELECT * FROM satis", "sql": "SELECT id, gun, tutar FROM satis", "sema": SEMA, "diyalekt": "postgres"}, {"yeni koşul": (r"WHERE|JOIN", Y)}),
 ("powerbi_etkisi: ölçü seçilir", "powerbi_etkisi", {"klasor": "{k}", "oge": "S[M4]", **ts}, {"kullanan ölçü": (r"S\[M1\]", V), "zincirle kullanan": (r"S\[M7\]", V), "sayfa": (r"Ana", V), "ilgisiz ölçü": (r"M2\]", Y)}, {"dosyalar": "PBI"}),
 ("powerbi_etkisi: sütun seçilir", "powerbi_etkisi", {"klasor": "{k}", "oge": "T[B]", "dil": "en", **ts}, {"ölçü yok": (r"M\d\]", Y), "sayfa yok": (r"Ana", Y)}, {"dosyalar": "PBI"}),
 ("powerbi_etkisi: yer imi ve rapor ölçüsüyle kullanılmayanlar", "powerbi_etkisi", {"klasor": "{k}", **ts}, {"kullanılmayan": (r"Kullanılmayan ölçüler: S\[M3\], S\[M5\], S\[M6\], S\[M8\], S\[M9\](?!,)", V), "rapor ölçüsü bozuk sanılmaz": (r"Rap\]", Y), "silinen alan": (r"S\[Silinen\]", V)}, {"dosyalar": "PBI"}),
 ("powerbi_etkisi: olmayan öğe", "powerbi_etkisi", {"klasor": "{k}", "oge": "S[Olmayan]", **ts}, {"sayfa": (r"Ana|v1", Y)}, {"dosyalar": "PBI"}),
 # zinciri_izle: geriye yürüyüş. Doğru uçlar elle bulundu: son.ciro ← ara.tutar ← ham.tutar; Net ← net ← ara.tutar - ara.kdv ← ham.brut, ham.kdv
 ("zinciri_izle: veritabanı sütunu", "zinciri_izle", {"klasor": "{k}", "sutun": "dbo.son.ciro", **ts}, {"ara durak": (r"dbo\.ara", V), "kaynak": (r"dbo\.ham", V), "yazan dosya": (r"b\.sql:1", V), "okuyan dosya": (r"c\.sql", Y)}, {"dosyalar": AKIS}),
 ("zinciri_izle: görselden kaynağa", "zinciri_izle", {"klasor": "{k}", "gorsel": "Ana / card", **ts}, {"ölçü": (r"S\[Top\]", V), "ambar": (r"dbo\.ozet", V), "geçici tablo": (r"#a", V), "kaynak sütunlar": (r"dbo\.ham.*brut, kdv", V), "ilgisiz kaynak": (r"dbo\.baska|adet", Y), "satır atan sorgu": (r"Hatalı satırları atan sorgu", V)}, {"dosyalar": "ZINCIR"}),
 ("zinciri_izle: parçalardan kurulan dinamik SQL", "zinciri_izle", {"klasor": "{k}", "sutun": "dbo.son.ciro", **ts}, {"kaynak": (r"dbo\.ham", V), "yazan dosya": (r"yukle\.sql", V), "ilgisiz sütun": (r"dbo\.ham.*adet", Y)}, {"dosyalar": DINAMIK}),
 ("zinciri_izle: ölçü, İngilizce", "zinciri_izle", {"klasor": "{k}", "oge": "S[Top]", "dil": "en", "diyalekt": "tsql"}, {"kaynak": (r"dbo\.ham", V), "Türkçe kalmış": (r"[çğışöüİ]", Y)}, {"dosyalar": "ZINCIR"}),
 ("zinciri_izle: görsel listesi", "zinciri_izle", {"klasor": "{k}", **ts}, {"görsel": (r"Ana / card", V), "tablo adı": (r"dbo\.", Y)}, {"dosyalar": "ZINCIR"}),
 ("zinciri_izle: desen dışındaki dosya zincire girmez", "zinciri_izle", {"klasor": "{k}", "desen": "tmdl$", "oge": "S[Top]", **ts}, {"ambar": (r"dbo\.ozet", V), "okunmayan dosya": (r"dbo\.ham", Y)}, {"dosyalar": "ZINCIR"}),
 ("zinciri_izle: olmayan sütun", "zinciri_izle", {"klasor": "{k}", "sutun": "dbo.yok.x", **ts}, {"durak": (r"dbo\.(ara|ham)", Y)}, {"dosyalar": AKIS}),
]
YUK, ORT, BIL, TEM = {"x.sql": "SELECT s.a\nFROM t s\nWHERE s.b = NULL"}, {"x.sql": "SELECT s.a\nFROM t s\nWHERE s.b = 1 OR s.c = 2 AND s.d = 3"}, {"x.sql": "SELECT s.a\nFROM t s\nWHERE s.b LIKE '%a'"}, {"x.sql": "SELECT s.a\nFROM t s"}
def kapi(d, e): return ["--diyalekt", d, *(["--esik", e] if e else [])]
KOMUT = [
 *[(f"eşik {e or 'yazılmamış'}, {ad} bulgu", f, kapi("tsql", e), kod, {"satır": (r"x\.sql:3\b", ad != "hiç")})
   for e, sinir in (("yuksek", 0), ("orta", 1), ("bilgi", 2), ("yok", -1), ("", 0), ("high", 0), ("medium", 1), ("info", 2)) for ad, f, d in (("yüksek", YUK, 0), ("orta", ORT, 1), ("bilgi", BIL, 2), ("hiç", TEM, 9)) if (e not in ("high", "medium", "info") or ad == "orta") for kod in (int(d <= sinir),)],
 *[(f"GitHub açıklaması, {ad}", f, kapi("tsql", "yok"), 0, {"hata": (r"^::error file=x\.sql,line=3", ad == "yüksek"), "uyarı": (r"^::warning file=x\.sql,line=3", ad == "orta")}, None, {"GITHUB_ACTIONS": "1"}) for ad, f in (("yüksek", YUK), ("orta", ORT), ("bilgi", BIL))],
 ("Power BI model kuralları", "PBI", ["--diyalekt", "tsql", "--esik", "yok", "--json", "{k}/o.json"], 0, {}, {"o.json": [_b("pbiIferror", "info", 5), _b("pbiUnqualifiedCol", "info", 6), _b("pbiFilterTable", "info", 7), _b("pbiDivide", "mid", 9), _b("pbiBrokenRef", "high", 12), {"rule": "pbiManyToMany"}, {"rule": "pbiBidirectional"}, {"rule": "pbiBrokenVisual"},
    _yok(_b("pbiDivide", "mid", 10)), _yok(_b("pbiDivide", "mid", 11)), _yok(_b("pbiFilterTable", "info", 13)), _yok(_b("pbiUnqualifiedCol", "info", 8)), _yok("stepNameMismatch")]}),
 ("SSIS adım adı başka tabloyu söylüyor", {"P.dtsx": '<DTS:Executable DTS:ObjectName="P"><DTS:Executable DTS:ObjectName="Truncate Stoklar"><SQLTask:SqlTaskData SQLTask:SqlStatementSource="DELETE FROM etl.iadeler WHERE x = 1" /></DTS:Executable><DTS:Executable DTS:ObjectName="Truncate Iadeler"><SQLTask:SqlTaskData SQLTask:SqlStatementSource="DELETE FROM etl.iadeler WHERE x = 2" /></DTS:Executable></DTS:Executable>', "a.sql": "SELECT s.id FROM etl.stoklar s"}, ["--diyalekt", "tsql", "--esik", "yok", "--json", "{k}/o.json"], 0, {}, {"o.json": [{"rule": "stepNameMismatch", "file": "~Truncate Stoklar"}, _yok({"rule": "stepNameMismatch", "file": "~Truncate Iadeler"})]}),
 ("bulunmayan dosya", TEM, ["{k}/yok.sql"], 2, {}),
 ("SQL olmayan klasör", {"a.txt": "x"}, [], 2, {}),
 ("bozuk ayar dosyası", {**TEM, ".sorgu-haritasi.json": "{bozuk"}, [], 2, {}),
 ("ayarda eşik", {**ORT, ".sorgu-haritasi.json": '{"esik":"orta"}'}, ["--diyalekt", "tsql"], 1, {}),
 ("ayarda kural kapalı", {**YUK, ".sorgu-haritasi.json": '{"kurallar":{"eqNull":"kapali"}}'}, ["--diyalekt", "tsql"], 0, {"satır": (r"x\.sql:3", Y)}),
 ("ayarda dosya yoksayılır", {**YUK, "y.sql": "SELECT s.a FROM t s", ".sorgu-haritasi.json": '{"yoksay":["x.sql"]}'}, ["--diyalekt", "tsql"], 0, {"satır": (r"x\.sql:3", Y)}),
 ("--ayar ayrı dosyadan", {**BIL, "alt/ayar.json": '{"rules":{"leadingWildcard":"high"}}'}, ["--diyalekt", "tsql", "--ayar", "{k}/alt/ayar.json"], 1, {}),
 ("--dil en", YUK, [*kapi("tsql", "yok"), "--dil", "en"], 0, {"düzey": (r"x\.sql:3 \[([Hh]igh|HIGH)\]", V), "Türkçe harf": (r"[ğşıİ]", Y)}),
 ("--sema tür kuralını açar", {"x.sql": "SELECT s.id\nFROM satis s\nWHERE s.kod = 5", "alt/sema.txt": "CREATE TABLE satis (id int, kod varchar(9))"}, [*kapi("tsql", "orta"), "--sema", "{k}/alt/sema.txt"], 1, {"satır": (r"x\.sql:3", V)}),
 ("--degisen etkiyi yazar", AKIS, [*kapi("tsql", "yok"), "--degisen", "a.sql"], 0, {"okuyan": (r"b\.sql", V), "yazdığı": (r"dbo\.ara", V)}),
 ("--md ve --pr-yorum dosya yazar", AKIS, [*kapi("tsql", "yok"), "--degisen", "a.sql", "--md", "{k}/r.md", "--pr-yorum", "{k}/p.md"], 0, {}, {"r.md": r"dbo\.ham", "p.md": r"b\.sql"}),
 *[(f"--ek {e or 'yazılmamış'}", {"x.sql": "SELECT s.id\nFROM satis s\nWHERE s.kod = 5"}, [*kapi("tsql", "bilgi"), *(["--ek", e] if e else [])], 0, {"biçim": (r"Noktalı virgül yok", e in ("hepsi", "bicim")), "ad": (r"Tek harfli takma ad", e in ("hepsi", "ad"))}) for e in ("", "hepsi", "bicim", "ad", "hiz")],
 ("--sarif dosya yazar", YUK, [*kapi("tsql", "yok"), "--sarif", "{k}/s.sarif"], 0, {}, {"s.sarif": r"\"startLine\": 3"}),
 ("--temel: eski bulgu kapıya takılmaz", {**YUK, "alt/t.json": '{"findings":[]}'}, [*kapi("tsql", "yuksek"), "--temel", "{k}/alt/t.json"], 1, {}),
 ("sayılar", {**YUK, "y.sql": BIL["x.sql"], "z.sql": TEM["x.sql"]}, kapi("tsql", "yok"), 0, {"3 dosya": (r"\b3 dosya", V), "1 yüksek": (r"\b1 yüksek", V), "1 bilgi": (r"\b1 bilgi", V), "0 orta": (r"\b0 orta", V)}),
]


def cikti_sorulari(st):
    m = bi_model(random.Random(5)); olgu = next(iter(m["olcu"]))[0]
    for konu, arac, arg, bak, *ek in MCP:
        o = dict(ek[0]) if ek else {}
        if o.get("dosyalar") == "PBI": o["dosyalar"] = PBI
        if o.get("dosyalar") == "ZINCIR": o["dosyalar"] = ZINCIR
        if o.get("dosyalar") == "KATMAN": o["dosyalar"] = KATMAN
        if o.get("dosyalar") == "BI": o["dosyalar"] = bi_dosya(m); arg = {k: v.replace("@OLGU", olgu) for k, v in arg.items()}
        st.ekle("zor", "MCP " + konu, "", None, {"hatali": bool(o.get("hata")), **({"bak": {k: v[1] for k, v in bak.items()}} if bak else {}), **({"dosya": "uygun"} if "olmali" in o or "olmamali" in o else {})}, tur="mcpsor", arac=arac, arg=arg, desen={k: v[0] for k, v in bak.items()}, **{k: v for k, v in o.items() if k != "hata"})
    for konu, dosyalar, arg, kod, bak, *ek in KOMUT:
        if dosyalar == "PBI": dosyalar = PBI
        st.ekle("zor", "Komut satırı " + konu, "", None, {"cikis_kodu": kod, **({"dosya": "uygun"} if ek and ek[0] else {}), **({"bak": {k: v[1] for k, v in bak.items()}} if bak else {})}, tur="komutsor", **({"olmali": ek[0]} if ek and ek[0] else {}), **({"ortam": ek[1]} if len(ek) > 1 else {}), arg=arg, desen={k: v[0] for k, v in bak.items()}, dosyalar=dosyalar)
