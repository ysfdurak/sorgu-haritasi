"""Tek sorgu dışındaki sorular: Power BI projesi, SQL ve dbt klasörü, iki sürüm farkı, öneri uygulama. Beklenen, kurulan yapıdan çıkar."""
import copy, json
from kur import *


# ---------------------------------------------------------------- Power BI: tablo → ölçü → görsel grafiği
def _gorsel(no, alanlar):
    return json.dumps({"name": f"v{no}", "visual": {"visualType": "card" if len(alanlar) == 1 else "tableEx", "query": {"queryState": {"Values": {"projections": [{"field": {tur: {"Expression": {"SourceRef": {"Entity": t}}, "Property": a}}} for tur, t, a in alanlar]}}}}}, ensure_ascii=False)


def _tmdl(m, t):
    y = [f"table {t}"]
    for (tt, ad), (ifade, _) in m["olcu"].items():
        if tt == t: y += ["", f"\tmeasure '{ad}' = {ifade}", "\t\tformatString: 0"]
    for c, (kaynak, tip) in m["tablo"][t]["sutun"].items():
        y += ["", f"\tcolumn {c}", f"\t\tdataType: {tip}"] + ([f"\t\tsortByColumn: {m['siralama'][(t, c)]}"] if (t, c) in m["siralama"] else []) + [f"\t\tsourceColumn: {kaynak}"]
    y += ["", f"\tpartition {t} = m", "\t\tmode: import", "\t\tsource =", "\t\t\t\tlet",
          "\t\t\t\t    Kaynak = Sql.Database(\"sunucu\", \"dwh\", [Query=\"" + m["tablo"][t]["sql"] + "\"])", "\t\t\t\tin", "\t\t\t\t    Kaynak", ""]
    return "\n".join(y)


def bi_model(r, kirik=False, bolme=False, cift=False):
    olgu = r.choice(["siparis", "siparis_kalem", "iade"]); boyut = [b for b in BAG if b[0] == olgu]
    boyut = r.sample(boyut, min(2, len(boyut))); m = {"tablo": {}, "olcu": {}, "siralama": {}, "iliski": []}
    B_ = lambda x: x.replace("_", " ").title().replace(" ", "")
    for t in [olgu] + [b[2] for b in boyut]:
        ek = 0; sut = {B_(c): (c, {"a": "int64", "s": "int64", "p": "decimal", "m": "string", "t": "dateTime"}[k]) for c, k in TABLO[t][1]}
        m["tablo"][B_(t)] = {"sutun": sut, "db": t, "sql": f"SELECT {', '.join('x.' + c for c, _ in TABLO[t][1])} FROM {tam_ad('tsql', t)} x"}
    F = B_(olgu); sayi = [B_(c) for c, k in TABLO[olgu][1] if k in "ps"]
    m["olcu"][(F, "Toplam")] = (f"SUM({F}[{sayi[0]}])", [("s", F, sayi[0])])
    m["olcu"][(F, "Satır Sayısı")] = (f"DISTINCTCOUNT({F}[Id])", [("s", F, "Id")])
    m["olcu"][(F, "Ortalama")] = (("[Toplam] / [Satır Sayısı]" if bolme else "DIVIDE([Toplam], [Satır Sayısı])"), [("o", F, "Toplam"), ("o", F, "Satır Sayısı")])
    m["olcu"][(F, "Eski Oran")] = ("[Eski Toplam] * 2", [("o", F, "Eski Toplam")])
    m["olcu"][(F, "Eski Toplam")] = (f"MAX({F}[{sayi[-1]}])", [("s", F, sayi[-1])])
    if kirik: m["olcu"][(F, "Bozuk")] = (f"SUM({F}[SilinenAlan])", [])
    for b in boyut: m["iliski"].append((F, B_(b[1]), B_(b[2]), B_(b[3])))
    D = B_(boyut[0][2]); metinler = [B_(c) for c, k in TABLO[boyut[0][2]][1] if k == "m"]; ad = metinler[0]
    if len(metinler) > 1: m["siralama"][(D, ad)] = metinler[1]
    m["gorsel"] = [("Özet", [("Measure", F, r.choice(["Ortalama", "Toplam"]))]), ("Ayrıntı", [("Column", D, ad), ("Measure", F, "Toplam")])]
    if r.random() < .5: m["gorsel"].append(("Özet", [("Measure", F, "Satır Sayısı")]))
    m["cift"] = cift
    return m


def bi_dosya(m):
    d = {f"Satis.SemanticModel/definition/tables/{t}.tmdl": _tmdl(m, t) for t in m["tablo"]}
    d["Satis.SemanticModel/definition/relationships.tmdl"] = "\n".join(f"relationship r{i}\n\tfromColumn: {a}.{b}\n\ttoColumn: {c}.{e}\n" + ("\tcrossFilteringBehavior: bothDirections\n" if m["cift"] and not i else "") for i, (a, b, c, e) in enumerate(m["iliski"]))
    d["Satis.Report/definition.pbir"] = '{"version":"1.0","datasetReference":{"byPath":{"path":"../Satis.SemanticModel"}}}'
    for i, s in enumerate(dict.fromkeys(s for s, _ in m["gorsel"])):
        d[f"Satis.Report/definition/pages/p{i}/page.json"] = json.dumps({"name": f"p{i}", "displayName": s}, ensure_ascii=False)
        for j, (x, alan) in enumerate(m["gorsel"]):
            if x == s: d[f"Satis.Report/definition/pages/p{i}/visuals/v{j}/visual.json"] = _gorsel(j, alan)
    return d


def bi_beklenen(m):
    """Kullanım: görselden başlayıp ölçülerin andığı ölçü ve sütunlara yürünür; ilişki anahtarı ve sıralama sütunu da kullanımdır."""
    canli, kuyruk = set(), [("o" if k == "Measure" else "s", t, a) for _, l in m["gorsel"] for k, t, a in l] + [("s", a, b) for x in m["iliski"] for a, b in (x[:2], x[2:])]
    while kuyruk:
        x = kuyruk.pop()
        if x in canli: continue
        canli.add(x)
        if x[0] == "o": kuyruk += m["olcu"][x[1:]][1]
        elif x[1:] in m["siralama"]: kuyruk.append(("s", x[1], m["siralama"][x[1:]]))
    ol = [k for k in m["olcu"] if ("o", *k) not in canli]; su = [(t, c) for t in m["tablo"] for c in m["tablo"][t]["sutun"] if ("s", t, c) not in canli]
    bulgu = []
    for (t, a), (ifade, _) in m["olcu"].items():
        if "SilinenAlan" in ifade: bulgu.append("pbiBrokenRef")
        if " / " in ifade: bulgu.append("pbiDivide")
    if m["cift"]: bulgu.append("pbiBidirectional")
    return {"kullanilmayan_olcu": sorted(f"{t}[{a}]" for t, a in ol), "kullanilmayan_sutun": sorted(f"{t}[{c}]" for t, c in su), "kullanilmayan_sayisi": f"{len(ol)} ölçü, {len(su)} sütun",
            "sutun_kaynagi": {f"{t}[{c}]": f"{tam_ad('tsql', x['db'])}.{k}" for t, x in m["tablo"].items() for c, (k, _) in x["sutun"].items()}, "model_bulgu": sorted(bulgu),
            "okunan": sorted(tam_ad("tsql", x["db"]) for x in m["tablo"].values()), "hesaplanamadi": False}


def etki_sutun(m, r):
    """Bir veritabanı sütunu değişirse hangi ölçüler ve sayfalar etkilenir: grafikte ters yürüyüş."""
    F = next(iter(m["tablo"])); c = next(x[2] for x in m["olcu"][(F, "Toplam")][1]); etkilenen = {("s", F, c)}
    while True:
        yeni = {("o", *k) for k, (_, dep) in m["olcu"].items() if any(x in etkilenen for x in dep)} - etkilenen
        if not yeni: break
        etkilenen |= yeni
    ol = sorted(f"{t}[{a}]" for tur, t, a in etkilenen if tur == "o"); sayfa = sorted({s for s, l in m["gorsel"] if any((("o" if k == "Measure" else "s"), t, a) in etkilenen for k, t, a in l)})
    return f"{tam_ad('tsql', m['tablo'][F]['db'])}.{m['tablo'][F]['sutun'][c][0]}", {"etkilenen_olcu": ol, "etkilenen_sayfa": sayfa}


# ---------------------------------------------------------------- SQL ve dbt klasörü: dosyalar arası zincir
def klasor(r, d, dbt):
    """ham tablo → stg → ara → rapor zinciri; dosya başına okunan/yazılan ve ham tablo değişince halka halka etkilenen dosyalar."""
    a, b = r.sample([t for t in TABLO if any(k == "p" for _, k in TABLO[t][1])], 2); pa, pb = (next(c for c, k in TABLO[t][1] if k == "p") for t in (a, b)); f, oku, yaz = {}, {}, {}
    if dbt:
        sema = "satis"; ham = lambda t: f"{{{{ source('{TABLO[t][0]}', '{t}') }}}}"; ref = lambda x: f"{{{{ ref('{x}') }}}}"; bas = lambda x: ""; yol = lambda x: f"models/{x}.sql"; ad = lambda x: x; kaynak = lambda t: f"{TABLO[t][0]}.{t}"
    else:
        kaynak = lambda t: tam_ad(d, t); q = lambda x: f"`{x}`" if d == "bigquery" else x; ad = lambda x: tam_ad(d, a).rsplit(".", 2 if d in ("bigquery", "snowflake", "databricks") else 1)[0] + (".rapor" if d in ("bigquery", "snowflake", "databricks") else "") + "." + x
        ham = lambda t: q(kaynak(t)); ref = lambda x: q(ad(x)); bas = lambda x: f"CREATE VIEW {q(ad(x))} AS\n"; yol = lambda x: f"gorunum/{x}.sql"
    for x, t, p in (("stg_a", a, pa), ("stg_b", b, pb)):
        f[yol(x)] = f"{bas(x)}select t.id, t.{p} as deger\nfrom {ham(t)} t\nwhere t.id > 0"; oku[yol(x)] = [kaynak(t)]; yaz[yol(x)] = [ad(x)]
    f[yol("ara_ozet")] = f"{bas('ara_ozet')}select s.id, s.deger + u.deger as toplam\nfrom {ref('stg_a')} s\njoin {ref('stg_b')} u on u.id = s.id"; oku[yol("ara_ozet")] = sorted([ad("stg_a"), ad("stg_b")]); yaz[yol("ara_ozet")] = [ad("ara_ozet")]
    f[yol("rapor_son")] = f"{bas('rapor_son')}select o.id, o.toplam\nfrom {ref('ara_ozet')} o"; oku[yol("rapor_son")] = [ad("ara_ozet")]; yaz[yol("rapor_son")] = [ad("rapor_son")]
    if dbt: f["models/schema.yml"] = "version: 2\nmodels:\n  - name: stg_a\n    columns:\n      - name: id\n        tests: [not_null, unique]\n"
    bek = {"dosya_okur": {k: ", ".join(v) for k, v in oku.items()}, "dosya_yazar": {k: ", ".join(v) for k, v in yaz.items()}, "etki": {yol("stg_a"): 1, yol("ara_ozet"): 2, yol("rapor_son"): 3},
           "turetilen": sorted([ad("stg_a") + ".deger", ad("ara_ozet") + ".toplam", ad("rapor_son") + ".toplam"])}
    return f, bek, kaynak(a), pa


# ---------------------------------------------------------------- iki sürüm farkı
def farklar(r, d):
    """(ad, eski sorgu, yeni sorgu, satır sayısı değişebilir mi, değer değişebilir mi)"""
    k = Kurucu(r, d); q = k.duz(3, ()); q.sira, q.sinir = [], None; ilk = k.sut(q.kaynak, "a"); q.sec[0] = (ilk, "ilk_alan"); y = lambda: copy.deepcopy(q); c = []
    n = y(); c.append(("yalnız yazım", y(), n, False, False))
    n = y(); n.sec[1:] = n.sec[1:][::-1]; e = y(); e.sira = n.sira = ["ilk_alan"]
    a, b = y(), y(); a.sira = b.sira = ["ilk_alan"]; a.sinir, b.sinir = 10, 5; c.append(("sınır 10 → 5", a, b, True, False))
    b = y(); t, s_, on = b.bag[0]; b.bag[0] = ("LEFT" if t == "INNER" else "INNER", s_, on); c.append(("birleşim türü", y(), b, True, False))
    a, b = y(), y(); p = k.sut(q.kaynak, "a"); a.kosul, b.kosul = [("kiyas", ">=", p, ("sayi", 10))], [("kiyas", ">", p, ("sayi", 10))]; c.append(("koşul >= → >", a, b, True, False))
    b = y(); b.kosul = b.kosul + [("kiyas", ">", p, ("sayi", 77))]; c.append(("koşul eklendi", y(), b, True, False))
    a, b = y(), y(); a.sec.append((("islem", "*", p, ("sayi", 2)), "carpim")); b.sec.append((("islem", "*", p, ("sayi", 3)), "carpim")); c.append(("formül", a, b, False, True))
    b = y(); b.tekil = True; c.append(("DISTINCT eklendi", y(), b, True, False))
    ic1 = Sorgu(q.kaynak, [(p, "id"), (("islem", "+", p, ("sayi", 1)), "x")]); ic2 = Sorgu(q.kaynak, [(p, "id"), (("islem", "+", p, ("sayi", 2)), "x")])
    dis = lambda i: Sorgu(Cte("ara", "o", i), [(("kol", "o", "x"), "x")], ctes=[("ara", i)]); c.append(("ara adımda formül", dis(ic1), dis(ic2), False, True))
    a, b = y(), y(); a.sira, b.sira = ["ilk_alan"], [a.sec[1][1]]; c.append(("yalnız sıralama", a, b, False, False))
    return c


def bi_sorulari(st, r):
    for i in range(12):
        m = bi_model(r, kirik=i % 4 == 1, bolme=i % 4 == 2, cift=i % 4 == 3); sut, etki = etki_sutun(m, r)
        st.ekle("gundelik" if i < 6 else "zor", "Power BI projesi", "tsql", None, {**bi_beklenen(m), **etki}, tur="bi", dosyalar=bi_dosya(m), sutun=sut)
    for i in range(3):  # raporun bir görseli okunamıyor: hiçbir şey "kullanılmıyor" denmemeli
        m = bi_model(r); f = bi_dosya(m); g = [x for x in f if x.endswith("visual.json")][-1]; f[g] = "<<<<<<< HEAD\n" + f[g] + "\n=======\n{}\n>>>>>>> dal\n"
        st.ekle("bozuk", "Power BI: çakışma kalmış görsel", "tsql", None, {"kullanilmayan_olcu": [], "kullanilmayan_sutun": [], "hesaplanamadi": True}, tur="bi", dosyalar=f)
    for d in LEHCE:
        for dbt in ([False, True] if d in ("snowflake", "bigquery", "databricks", "postgres") else [False]):
            f, bek, tablo, sut = klasor(r, d, dbt)
            st.ekle("gundelik", "dbt klasörü" if dbt else "SQL klasörü", d, None, bek, tur="klasor", dosyalar=f, tablo=tablo, sutun=f"{tablo}.{sut}")
        for ad, a, b, satir, deger in farklar(r, d):
            bi = [Bicim(r), Bicim(r)]; bi[1].tirnak = bi[0].tirnak; sql = [satirlar(Yaz(d, x).sorgu(q))[0] for q, x in zip((a, b), bi)]
            st.ekle("gundelik", "Sürüm farkı: " + ad, d, sql[1], {"ayni": ad == "yalnız yazım", "satir_degisir": satir, "deger_degisir": deger}, tur="fark", eski=sql[0])
        if d not in ("oracle", "snowflake"):  # tırnak yazılsa da yazılmasa da aynı sütundur
            q = Kurucu(r, d).duz(1); t1, t2 = Bicim(), Bicim(); t1.tirnak, t2.tirnak = False, True
            st.ekle("zor", "Sürüm farkı: yalnız tırnak", d, Yaz(d, t2).sorgu(q), {"ayni": True, "satir_degisir": False, "deger_degisir": False}, tur="fark", eski=Yaz(d, t1).sorgu(q))
        # öneri uygulama: yalnız sonucu değiştirmeyen öneri yazılır
        k = Kurucu(r, d); q = k.duz(1); p, a_ = k.sut(q.kaynak, "ps") or k.sut(q.kaynak, "a"), kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0]); b = Bicim(r); q.sira, q.sinir = [], None
        e, y = copy.deepcopy(q), copy.deepcopy(q); e.sec.append((("islem", "/", ("islem", "*", p, ("sayi", "1.0")), a_), "oran")); y.sec.append((("islem", "/", ("islem", "*", p, ("sayi", "1.0")), ("fn", "NULLIF", [a_, ("sayi", 0)])), "oran"))
        bek = Yaz(d, b).sorgu(e if d in ("mysql", "sqlite") else y)
        st.ekle("gundelik", "Öneri: sıfıra bölme koruması", d, Yaz(d, b).sorgu(e), {"duzeltilmis": " ".join(bek.lower().split())}, tur="duzelt")
        q = Sorgu(Tablo("musteri", "m"), [(("fn", "COUNT", [kol("m", "il")]), "sayi")], [], [_i(kol("m", "ad"))]); s = Yaz(d, b).sorgu(q)
        st.ekle("defterden", "anlamı korur denen öneri: COUNT(sütun) ve = NULL kendiliğinden değişmez", d, s, {"duzeltilmis": " ".join(s.lower().split())}, tur="duzelt")


def defter_sorulari(st, r):
    """Hata defterindeki, tek sorgu kalıbına sığmayan sonuç hataları."""
    ekle = lambda konu, *a, **k: st.ekle("defterden", konu, "tsql", *a, **k)
    # bütün olarak anılan tablo (COUNTROWS) silinecek adayı sayılmaz
    m = bi_model(r); F = next(iter(m["tablo"])); m["tablo"]["Senaryo"] = {"sutun": {"Kod": ("kod", "string"), "Aciklama": ("aciklama", "string")}, "db": "kategori", "sql": "SELECT x.kod, x.aciklama FROM depo.kategori x"}
    m["olcu"][(F, "Senaryo Sayısı")] = ("COUNTROWS('Senaryo')", []); m["gorsel"].append(("Özet", [("Measure", F, "Senaryo Sayısı")])); b = bi_beklenen(m)
    b["kullanilmayan_sutun"] = [x for x in b["kullanilmayan_sutun"] if not x.startswith("Senaryo[")]; b["kullanilmayan_sayisi"] = f"{len(b['kullanilmayan_olcu'])} ölçü, {len(b['kullanilmayan_sutun'])} sütun"
    ekle("butun-tablo ve ortak-okuyucu: COUNTROWS ile anılan tablo kullanılıyor", None, b, tur="bi", dosyalar=bi_dosya(m))
    # filtreyi taşıyan ara tablo: kategori → ürün → kalem; ürünün hiçbir alanı görselde yok
    m = {"tablo": {}, "olcu": {("Kalem", "Adet"): ("SUM(Kalem[Miktar])", [("s", "Kalem", "Miktar")])}, "siralama": {}, "cift": False, "iliski": [("Kalem", "UrunId", "Urun", "Id"), ("Urun", "KategoriId", "Kategori", "Id")], "gorsel": [("Özet", [("Column", "Kategori", "Ad"), ("Measure", "Kalem", "Adet")])]}
    for t, db, s in (("Kalem", "siparis_kalem", {"UrunId": "urun_id", "Miktar": "adet"}), ("Urun", "urun", {"Id": "id", "KategoriId": "kategori_id", "Barkod": "barkod"}), ("Kategori", "kategori", {"Id": "id", "Ad": "ad"})):
        m["tablo"][t] = {"sutun": {k: (v, "int64") for k, v in s.items()}, "db": db, "sql": f"SELECT {', '.join('x.' + v for v in s.values())} FROM {tam_ad('tsql', db)} x"}
    ekle("butun-tablo: filtreyi taşıyan ara tablonun anahtarları", None, bi_beklenen(m), tur="bi", dosyalar=bi_dosya(m))
    # ölçünün kendi tablosundaki sütun tablo adsız yazılabilir: "olmayan alan" değildir
    m = bi_model(r); F = next(iter(m["tablo"])); a, (_, dep) = "Toplam", m["olcu"][(F, "Toplam")]; m["olcu"][(F, a)] = (f"SUM([{dep[0][2]}])", dep); b = bi_beklenen(m); b["model_bulgu"] = sorted(b["model_bulgu"] + ["pbiUnqualifiedCol"])
    ekle("kendi-tablosu: tablo adsız sütun olmayan alan sayılmaz", None, b, tur="bi", dosyalar=bi_dosya(m))
    # yer imi olan rapor okunur
    m = bi_model(r); f = bi_dosya(m); f["Satis.Report/definition/bookmarks/b1.bookmark.json"] = json.dumps({"name": "b1", "displayName": "Yer imi", "explorationState": {"sections": {"p0": {"visualContainers": {}}}}}, ensure_ascii=False)
    ekle("yer-imi: yer imli rapor okunur", None, bi_beklenen(m), tur="bi", dosyalar=f)
    # sürüm farkı
    s = "SELECT a.x FROM satis.siparis a WHERE a.t {} 10"
    ekle("tek-operator: >= → > kullanıcı için tek değişikliktir", s.format(">"), {"ayni": False, "satir_degisir": True, "deger_degisir": False, "degisiklik_sayisi": 1}, tur="fark", eski=s.format(">="))
    ekle("anlam-farki-yok: TOP 10 → TOP 5", "SELECT TOP 5 a.x FROM satis.siparis a ORDER BY a.x", {"ayni": False, "satir_degisir": True, "deger_degisir": False}, tur="fark", eski="SELECT TOP 10 a.x FROM satis.siparis a ORDER BY a.x")
    c = "WITH o AS (SELECT a.id, a.x * {} AS y FROM satis.siparis a) SELECT o.y FROM o"
    ekle("anlam-farki-yok: CTE içinde değişen formül", c.format("1.20"), {"ayni": False, "satir_degisir": False, "deger_degisir": True}, tur="fark", eski=c.format("1.18"))
    # 2.400'den uzun koşul zinciri öteki deyimleri okunmaz yapmamalı
    ekle("uzun-zincir: 2.500 koşullu deyim ötekileri düşürmez", "SELECT s.id FROM satis.siparis s WHERE s.x = 0/*UZAT*/;\nSELECT k.id FROM satis.musteri k;", {"okunan_icerir": ["satis.musteri"], "okunamayan": True}, uzat={"parca": " OR s.x = 1", "kez": 2500})
    # MCP
    ekle("mcp-yanlis-alan: tanınmayan alan sessizce atılmaz", None, {"hata": "red"}, tur="mcp", arac="sorgu_haritasi", arg={"sql": "SELECT 1 AS x", "ifadeler": 1})
    ekle("mcp-kirik-bag: izinli klasörün dışına yazılmaz", None, {"hata": "red"}, tur="mcp", arac="belge_kaydet", arg={"sql": "SELECT a.x FROM a", "hedef": "{klasor}/belge.md"}, bag="belge.md")


_i = lambda e: ("kiyas", "=", e, ("bos",))
BI = True
