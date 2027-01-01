#!/usr/bin/env python3
"""Altın soruları üretir. Uygulamanın kodunu çalıştırmaz, çıktısını okumaz.

  python3 -B uret.py                       altin.json'u yazar (sabit tohum)
  python3 -B uret.py --denetle             depodaki altin.json üretecin çıktısı mı (CI)
  python3 -B uret.py --tohum 7 --cikti x --bilinen y   taze sorular (haftalık koşu); defter ve elle yazılan kalıplar girmez. y: bilinen açıklar taze kimliklerle
"""
import json, random, re, sys
from pathlib import Path
from kur import *
from kalip import ZOR, DEFTER, BOZUK, HEPSI
from bi import bi_sorulari, defter_sorulari
from kural import KURAL, SOZ, NEDEN, DIZINSIZ, H as HER, SUSAR
from kural2 import KURAL2
from cikti import cikti_sorulari
from birlesik import BIRLESIK
from yapi import YAPI, FARK, EK_YAPI, EK_FARK

BURASI = Path(__file__).resolve().parent
TOHUM = 20261227
YORDAM = re.compile(r"\bCREATE\b[^;(]*\b(PROCEDURE|FUNCTION)\b", re.I)
AGIRLIK = {"high": 20, "mid": 7, "info": 2}
TABLOLAR = list(TABLO)


def puan(ifadeler, okunamayan=0):
    """Belgede yazan puan: ifade = 100 − 20·yüksek − 7·orta − 2·bilgi, yüksek varsa en çok 50; dosya = ortalama − 2·okunamayan (en çok 20)."""
    if not ifadeler: return None
    p = []
    for b in ifadeler:
        n = max(0, 100 - sum(AGIRLIK[d] for _, d, _ in b)); p.append(min(50, n) if any(d == "high" for _, d, _ in b) else n)
    ort = sum(p) / len(p) - min(20, 2 * okunamayan)
    n = int(ort + .5)
    return min(50, n) if any(d == "high" for b in ifadeler for _, d, _ in b) else max(0, n)


def bulgu_yaz(l): return sorted(f"{k} satır {s} {d}" for k, d, s in l)


class Set:
    def __init__(s): s.sorular, s.no = [], {}

    def ekle(s, kume, konu, d, sql, beklenen, sema="", tur="sql", **girdi):
        s.no[kume] = s.no.get(kume, 0) + 1
        if "bulgu" in beklenen and not girdi.get("dar"):  # aynı bilgi raporlarda kural adı olmadan da yazılır: MCP satırı ve düzeyi, Markdown sayıları
            b = [x.split(" ") for x in beklenen["bulgu"]]
            beklenen["bulgu_yeri"] = sorted(f"satır {x[2]} {x[3]}" for x in b)
            beklenen["bulgu_sayisi"] = "yüksek {}, orta {}, bilgi {}".format(*(sum(x[3] == y for x in b) for y in ("high", "mid", "info")))
        if beklenen.get("okunamayan") is False and not girdi.get("dar"): beklenen["okunamayan_sayisi"] = 0
        s.sorular.append({"id": f"{kume}-{s.no[kume]:03d}", "kume": kume, "tur": tur, "konu": f"{konu} ({d})" if d else konu, "girdi": {"lehce": d, "sql": sql, **({"sema": sema} if sema else {}), **girdi}, "beklenen": beklenen})


def yapidan(st, kume, konu, d, q, riskler, r, sema=""):
    """Yapıdan kurulan sorgu: metin ve beklenen aynı yapıdan çıkar."""
    b = Bicim(r); metin, yer = satirlar(Yaz(d, b).sorgu(q), b.yorum, b.crlf)
    bulgu = [(k, dz, yer[i] if i else yer["r"]) for k, dz, i in riskler]
    st.ekle(kume, konu, d, metin, {"okunan": q.okunan(d), "yazilan": [], "cte": q.cte_adlari(), "birlesim": q.birlesim(d), "koken": {f"1.{a}": v for a, v in q.koken(d).items()},
            "bulgu": bulgu_yaz(bulgu), "puan": puan([bulgu]), "okunamayan": False, "ifade": 1, "sutun_sayisi": len(q.sec),
            **({"oneri": {k: " ".join(Yaz(d, b).ifade(e).lower().split()) for k, e in q.oneri}} if hasattr(q, "oneri") else {})}, sema)
    st.sorular[-1]["yapi"] = True  # tablolar ve sütunlar gerçek: dogrula.py SQLite ve PostgreSQL'de de kurar


def kaliptan(st, kume, k, d, r, ek=""):
    konu, _, sql, b = k
    ad = r.sample([t for t in TABLOLAR], 3); yer = {**{t: tam_ad(d, t) for t in TABLOLAR}, **{x: tam_ad(d, t) for x, t in zip("abc", ad)}}
    yer["h"] = yer["a"].rsplit(".", 1)[0] + "." + r.choice(["rapor_ozet", "gunluk_arsiv", "v_rapor", "aktarim"])
    if yer["h"].split(".")[-1].startswith("v_"): yer["h"] = yer["h"].replace("v_rapor", "rapor_v")
    ic = {x: f"`{v}`" if d == "bigquery" else v for x, v in yer.items()}
    if d in ("bigquery", "databricks"): sql = sql.replace("it''s", "it\\'s")
    metin = sql.format(**ic) + ek; f = lambda x: x.format(**yer)
    bek = {}
    if "oku" in b: bek["okunan_icerir" if b.get("oku_icerir") else "okunan"] = sorted(set(f(b["oku"]).split()))
    if "oku_ham" in b: bek["okunan_icerir" if b.get("oku_icerir") else "okunan"] = sorted(b["oku_ham"])
    if "oku_sayi" in b: bek["okunan_sayisi"] = b["oku_sayi"]
    if "yaz" in b: bek["yazilan"] = sorted(set(f(b["yaz"]).split()))
    if "cte" in b: bek["cte"] = b["cte"].split()
    if "bag" in b: bek["birlesim"] = sorted(f(x) for x in b["bag"])
    if "kok" in b or "kok_ham" in b: bek["koken"] = b.get("kok_ham") or {a: ", ".join(sorted(f(v).split(", "))) for a, v in b["kok"].items()}
    if "bulgu" in b or kume == "zor": bek["bulgu"] = bulgu_yaz(b.get("bulgu", []))
    if "ifade" in b: bek["ifade"] = b["ifade"]
    if "sutun" in b: bek["sutunlar"] = b["sutun"]
    if "puan" in b: bek["puan"] = b["puan"]
    elif "bulgu" in b and b.get("ifade", 1) == 1: bek["puan"] = puan([b["bulgu"]])
    bek["okunamayan"] = b.get("okunamayan", False)
    st.ekle(kume, konu, d, metin, bek, f(b.get("sema", "")).replace(yer["a"], ic["a"]) if "sema" in b else "")


def gundelik(st, r, n=3):
    for d in LEHCE:
        for i in range(n):
            k = Kurucu(r, d); ad = ["duz", "duz", "toplam", "toplam", "cteli", "altli", "birlesik", "pencereli"][i % 8]
            yapidan(st, "gundelik", {"duz": "Liste sorgusu", "toplam": "Toplama", "cteli": "CTE ile özet", "altli": "Alt sorgu", "birlesik": "İki kol", "pencereli": "Pencere işlevi"}[ad], d, getattr(k, ad)(), [], r)
        for ad in r.sample(list(RISK), 11):
            if ad == "virgul" and d == "x": continue
            q, risk = RISK[ad](Kurucu(r, d)); yapidan(st, "gundelik", "Risk: " + ad.replace("_", " "), d, q, risk, r)


def zor(st, r, elle=True):
    if elle:
        for k in ZOR:
            for d in (k[1] if len(k[1]) <= 6 else r.sample(k[1], 5)): kaliptan(st, "zor", k, d, r)
    for d in LEHCE:  # yapı: çok kaynaklı birleşim, CTE + risk, şemalı sorgu
        for i in range(3):
            k = Kurucu(r, d); q = k.duz(6) if i == 0 else k.toplam(5) if i == 1 else k.cteli()
            yapidan(st, "zor", "Çok kaynaklı birleşim" if i < 2 else "CTE ile özet", d, q, [], r)
        for ad in r.sample(["left_where", "not_in", "bos_cte", "union", "say_left", "sifir"], 3):
            q, risk = RISK[ad](Kurucu(r, d)); yapidan(st, "zor", "Risk: " + ad.replace("_", " "), d, q, risk, r)
        semali(st, d, r)


def semali(st, d, r):
    """Tablo bilgisi verilince kesinleşen kurallar: çift sayım, saatli tarih, boş olamayan sütunda NOT IN."""
    s, k = Tablo("siparis", "s"), Tablo("siparis_kalem", "k"); sema = ddl(d, ["siparis", "siparis_kalem"], {("siparis_kalem", "siparis_id")})
    ortak = [("INNER", k, esit(kol(k, "siparis_id"), kol(s, "id")))]
    q = Sorgu(s, [(kol(s, "durum"), "durum"), (("fn", "SUM", [("is", "r", kol(s, "tutar"))]), "ciro"), (("fn", "SUM", [kol(k, "adet")]), "adet")], ortak, [], [kol(s, "durum")]); q.isaret["bag0"] = "j"
    yapidan(st, "zor", "Şemalı: birleşim tutarı çoğaltır", d, q, [("fanOut", "high", "j")], r, sema)
    q = Sorgu(s, [(kol(s, "id"), "id")], [], [("icinde", kol(s, "id"), Sorgu(Tablo("siparis_kalem", "ic1"), [(kol("ic1", "siparis_id"), "siparis_id")]), True)])
    yapidan(st, "zor", "Şemalı: NOT IN, sütun boş olamaz", d, q, [], r, sema)
    q = Sorgu(k, [(kol(k, "siparis_id"), "siparis_id"), (("fn", "SUM", [kol(k, "adet")]), "adet"), (("fn", "MAX", [kol(s, "tutar")]), "tutar")], [("INNER", s, esit(kol(s, "id"), kol(k, "siparis_id")))], [], [kol(k, "siparis_id")])
    yapidan(st, "zor", "Şemalı: tekil tarafa birleşim çoğaltmaz", d, q, [], r, sema)


def istisna(st, r):
    """Kullanıcının susturduğu ya da önemini değiştirdiği kural: yoksay yorumu ve ekip ayarı."""
    for d in LEHCE:
        q, risk = risk_yuzde(Kurucu(r, d)); b = Bicim(); m, yer = satirlar(Yaz(d, b).sorgu(q)); l = m.split("\n"); s = yer["r"]
        bek = lambda bu: {"okunan": q.okunan(d), "bulgu": bulgu_yaz(bu), "puan": puan([bu]), "okunamayan": False}
        l[s - 1] += " -- sorgu-haritasi: yoksay leadingWildcard"; st.ekle("zor", "Yoksay yorumu", d, "\n".join(l), bek([]))
        st.ekle("zor", "Ekip ayarı: kuralın önemi yükseltilmiş", d, m, bek([("leadingWildcard", "high", s)]), ayar={"kurallar": {"leadingWildcard": "yuksek"}})
        st.ekle("zor", "Ekip ayarı: kural kapalı", d, m, bek([]), ayar={"kurallar": {"leadingWildcard": "kapali"}})


def bozuk(st, r):
    for i, (konu, sql) in enumerate(BOZUK):
        for d in r.sample(HEPSI, 4):
            ad = r.sample(TABLOLAR, 3); t = [tam_ad(d, x) for x in ad]; ic = [f"`{x}`" if d == "bigquery" else x for x in t]
            bozuk_ = sql.format(a=ic[0], b=ic[1]); on = i % 2 == 0 and konu not in ("Kapanmamış metin", "Eksik parantez")
            metin = f"SELECT z.id FROM {ic[2]} z;\n{bozuk_}" if on or konu != "Virgül fazlası" else bozuk_
            st.ekle("bozuk", konu, d, metin, {"okunamayan": True, **({"okunan_icerir": [t[2]]} if metin.startswith("SELECT z.id") else {})})
    st.ekle("bozuk", "Çok büyük metin", "tsql", "SELECT 1;\n", {"hata": "red"}, tekrar=1_100_000)


def uret(tohum=TOHUM, taze=False):
    st = Set()
    gundelik(st, random.Random(f"gundelik-{tohum}")); zor(st, random.Random(f"zor-{tohum}"), not taze); istisna(st, random.Random(f"istisna-{tohum}")); bozuk(st, random.Random(f"bozuk-{tohum}"))
    bi_sorulari(st, random.Random(f"bi-{tohum}"))
    if not taze:
        r = random.Random(f"defterden-{tohum}")
        defter_sorulari(st, random.Random(f"defter-bi-{tohum}"))
        for k in DEFTER:  # sona eklenen kalıp öteki soruların kimliğini kaydırmaz
            for d in k[1]: kaliptan(st, "defterden", k, d, r)
        kural_sorulari(st, r); birlesik_sorulari(st); fark_sorulari(st); cikti_sorulari(st); yazim_sorulari(st); birlesik_sorulari(st, EK_YAPI); fark_sorulari(st, EK_FARK)
    r = random.Random(f"tamam-{tohum}"); var = {x["konu"] for x in st.sorular if x["kume"] == "gundelik"}
    for d in LEHCE:  # rastgele seçimde düşmeyen risk × lehçe çiftleri: her kural her lehçede en az bir kez sorulur
        for ad in RISK:
            if f"Risk: {ad.replace('_', ' ')} ({d})" in var: continue
            q, risk = RISK[ad](Kurucu(r, d)); yapidan(st, "gundelik", "Risk: " + ad.replace("_", " "), d, q, risk, r)
    tamamla(st)
    return [s for s in st.sorular if not dayanaksiz(s)]  # çıkarılan sorunun numarası boş kalır, ötekilerin kimliği kaymaz


def dayanaksiz(s): return any(b.split(" ")[0] in DIZINSIZ and s["girdi"].get("lehce") in DIZINSIZ[b.split(" ")[0]] for b in s["beklenen"].get("bulgu", []) if isinstance(b, str))


def kural_sorulari(st, r):
    """Kural envanteri (kural.py): lehçeye bağlı olmayan satır sırayla üç lehçede, bağlı olan yazıldığı her lehçede sorulur."""
    for i, k in enumerate(KURAL):
        kural, isaret, d_, sql, bulgu, *ek = k; o = ek[0] if ek else {}; l = d_.split()
        if d_ == HER: l = [l[(i + j * 3) % 8] for j in range(2)]
        for d in l:
            if d in SUSAR.get(kural, ()): bulgu = []
            else: bulgu = k[4]
            metin = sql if d != "bigquery" or kural != "colCount" else sql
            bek = {"bulgu": bulgu_yaz(bulgu), **({} if sql.startswith("SET ") else {"puan": puan([bulgu])}), "okunamayan": False, **{a: o[a] for a in ("oneri", "kontrol") if a in o}, **o.get("ek", {})}  # ek: çok ifadeli ya da yordam gövdeli örnekte puan ve okunamayan elle yazılır
            st.ekle("zor", f"Kural {isaret} {kural}", d, metin, bek, o.get("sema", ""), dar=True, **({"ad": {kural: AD[kural]}} if isaret == "+" and kural in AD and len(k) < 7 else {}))
    # Satır numarası: önünde boş satır, yorum, CRLF ya da başka ifade olan sorguda bulgu kendi satırını söyler
    ONEK = [("boş satır ve yorum", "\n\n-- açıklama; SELECT 1\n/* iki\nsatır */\n", 5, 1), ("önceki ifade", "SELECT 1 AS bir;\n\n", 2, 2), ("CRLF", "\r\n-- not\r\n", 2, 1), ("çok satırlı metin", "SELECT 'a\nb\n' AS m;\n", 3, 2)]
    for i, (kural, isaret, d_, sql, bulgu, *ek) in enumerate(KURAL2):
        o = ek[0] if ek else {}; l = d_.split(); l = l[i % len(l):] + l[:i % len(l)]  # her satır, yazıldığı lehçelerden sırayla
        for d in l[:2 if isaret == "+" else 1] if d_ != HER else ("tsql", "bigquery"):
            bek = {"bulgu": bulgu_yaz(bulgu), "puan": puan([bulgu])} if bulgu is not None else {"bulgu_icerir": [kural]} if isaret == "+" else {"bulgu_yok": [kural]}
            st.ekle("zor", f"Kural dalı {isaret} {kural}", d, sql, {**bek, "okunamayan": False, **({"oneri": o["oneri"]} if "oneri" in o else {})}, o.get("sema", ""), dar="tek")
    arti = [k for k in KURAL if k[1] == "+" and not k[3].startswith("SET ")]
    for i, k in enumerate(arti):
        kural, _, d_, sql, bulgu, *ek = k; o = ek[0] if ek else {}; ad, on, kay, ifade = ONEK[i % 4]; d = d_.split()[i % len(d_.split())]
        if d in SUSAR.get(kural, ()): bulgu = []
        if ad == "CRLF": sql = sql.replace("\n", "\r\n")
        st.ekle("zor", f"Satır, {ad}: {kural}", d, on + sql, {"bulgu": bulgu_yaz([(a, b, s + kay) for a, b, s in bulgu]), "okunamayan": o.get("ek", {}).get("okunamayan", False)}, o.get("sema", ""), dar=i % 3 > 0)


# Açıklamada anılması gereken adlar (tablo, sütun)
AD = {"unusedJoin": ["musteri"], "leftToInner": ["join"], "countStarOuter": ["satis"], "unusedCte": ["q"], "colCount": ["2"], "countColumn": ["aciklama"], "unknownColumn": ["tut"], "mergeDeleteBySource": ["hedef"], "selectStarInsert": ["arsiv"], "avgInt": ["adet"]}


def yazim_sorulari(st):
    """yazimlar.json: birim testlerinden ve sürüm notlarından gelen gerçek yazımlar. Beklenen elle yazılmış listeden ya da sqlglot'tan ("kaynak")."""
    for x in json.loads((BURASI / "yazimlar.json").read_text(encoding="utf-8")):
        st.ekle("zor", f"Yazım, {x['kaynak']}", x["lehce"], x["sql"], dict(x["beklenen"]), dar="tek")


def birlesik_sorulari(st, l=BIRLESIK + YAPI):
    for konu, d_, sql, bek, *sema in l:
        for d in d_.split(): st.ekle("zor", "Yapı: " + konu, d, sql, {"okunamayan": False, **{a: (bulgu_yaz(b) if a == "bulgu" else b) for a, b in bek.items()}}, sema[0] if sema else "")
        if bek.get("cozulemeyen"): [x["beklenen"].pop("okunamayan_sayisi", 0) for x in st.sorular[-len(d_.split()):]]  # çözülemeyen ad ayrı sayılır


def fark_sorulari(st, l=FARK):
    for konu, d_, eski, yeni, ayni, satir, deger, *ek in l:
        for d in d_.split(): st.ekle("zor", "Sürüm farkı: " + konu, d, yeni[d] if isinstance(yeni, dict) else yeni, {**({} if ayni is None else {"ayni": ayni}), **({} if satir is None else {"satir_degisir": satir}), **({} if deger is None else {"deger_degisir": deger}), **(ek[0] if ek else {})}, tur="fark", eski=eski)


def tamamla(st):
    """Elle yazılmayan ama yapıdan kesin olan alanlar: "risk yok" cümlesi, hedefin cümlede anılması, özetteki tablo sayısı, açıklamanın yönü."""
    for s in st.sorular:
        b, g = s["beklenen"], s["girdi"]
        if s["tur"] != "sql" or "hata" in b: continue
        if b.get("okunamayan"): b["temiz"] = False
        elif b.get("bulgu") and s["konu"].startswith("Satır, önceki ifade"): b["temiz"] = False  # bulgu varken "risk yok" denmez
        elif "bulgu" in b and b.get("ifade", 1) == 1 and not g.get("ayar") and (s.get("yapi") or s["konu"].startswith(("Kural", "Yapı"))) and not (YORDAM.search(g["sql"]) and not b["bulgu"]): b["temiz"] = not b["bulgu"]  # yordamda akış okunmaz: uygulama "okunan kısımda risk yok" der, bu soruda sorulmaz
        if b.get("yazilan") and not b.get("okunamayan") and len(b["yazilan"]) == 1 and b.get("ifade", 1) == 1 and "{{" not in g["sql"] and ";" not in g["sql"].rstrip().rstrip(";"): b["hedef_cumlede"] = b["yazilan"]
        if s.get("yapi"): b["ozet_tablo"] = len(b["okunan"])
        for x in b.get("bulgu", []): b.setdefault("metin", {})[x.split(" ")[0]] = "uygun"


ADLAR = {"hesap": "Ekran", "mcp": "MCP", "proje": "Proje taraması", "komut": "Komut satırı", "excel TR": "Excel (Türkçe)", "excel EN": "Excel (İngilizce)", "belge TR": "Belge (Türkçe)", "belge EN": "Belge (İngilizce)",
         "okunan": "okunan tablolar", "okunan_icerir": "okunması gereken tablolar", "okunan_sayisi": "okunan tablo sayısı", "yazilan": "yazılan tablolar", "cte": "ara adımlar", "birlesim": "birleşimler", "koken": "sütunun kaynağı", "bulgu": "bulgular",
         "puan": "kalite puanı", "temiz": "risk yok dendi mi", "hedef_cumlede": "özet cümlesindeki hedef", "ozet_tablo": "özetteki tablo sayısı", "metin": "bulgunun açıklaması", "kontrol": "kontrol sorgusu", "cozulemeyen": "çözülemeyen adlar", "bak": "yanıtta", "hatali": "istek reddedildi mi", "cikis_kodu": "çıkış kodu", "açıklama TR": "Açıklama (Türkçe)", "açıklama EN": "Açıklama (İngilizce)", "okunamayan": "okunamayan parça söylendi mi", "okunamayan_sayisi": "okunamayan parça sayısı", "bulgu_yeri": "bulguların satırı ve düzeyi", "bulgu_sayisi": "bulgu sayıları", "ifade": "ifade sayısı", "sutunlar": "yazılan sütunlar", "sutun_sayisi": "çıktı sütunu sayısı", "oneri": "önerilen yazım", "kullanilmayan_olcu": "kullanılmayan ölçüler", "kullanilmayan_sutun": "kullanılmayan sütunlar", "kullanilmayan_sayisi": "kullanılmayan sayısı",
         "sutun_kaynagi": "sütunun veritabanındaki yeri", "model_bulgu": "model bulguları", "hesaplanamadi": "hesaplanamadı dendi mi", "etkilenen_olcu": "etkilenen ölçüler", "etkilenen_sayfa": "etkilenen sayfalar", "dosya_okur": "dosyanın okuduğu", "dosya_yazar": "dosyanın yazdığı",
         "degisiklik_sayisi": "sayılan değişiklik", "etki": "etkilenen dosyalar", "turetilen": "sütundan türeyenler", "ayni": "fark yok dendi mi", "satir_degisir": "satır sayısı değişebilir dendi mi", "deger_degisir": "değer değişir dendi mi", "duzeltilmis": "öneri uygulanmış sorgu",
         "belgesi TR": "Sorgu belgesi (Türkçe)", "belgesi EN": "Sorgu belgesi (İngilizce)", "mcp EN": "MCP (İngilizce)"}


def metin(sorular):
    return '{\n"tolerans": {"goreli": 0},\n"adlar": ' + json.dumps(ADLAR, ensure_ascii=False) + ',\n"sorular": [\n' + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sorular) + "\n]\n}\n"


def taze_acik(taze):
    """Bilinen açık, taze soruda kimliğiyle değil konusuyla tanınır: aynı konu birden çok lehçede açıksa bütün lehçelerde, tek lehçedeyse yalnız onda."""
    depo = {s["id"]: s["konu"] for s in json.loads((BURASI / "altin.json").read_text(encoding="utf-8"))["sorular"]}; kok = lambda k: k.rsplit(" (", 1)[0]
    acik = {depo[x["soru"]]: x["neden"] for x in json.loads((BURASI / "bilinen.json").read_text(encoding="utf-8"))["acik"] if x["soru"] in depo}; konular = [kok(k) for k in acik]
    genis = {kok(k): n for k, n in acik.items() if konular.count(kok(k)) > 1}
    return [{"soru": s["id"], "neden": acik.get(s["konu"]) or genis[kok(s["konu"])]} for s in taze if s["konu"] in acik or kok(s["konu"]) in genis]


def soz(): return json.dumps({k: [*v, NEDEN[k]] for k, v in SOZ.items()}, ensure_ascii=False, indent=0) + "\n"


if __name__ == "__main__":
    a = dict(zip(sys.argv[1::2], sys.argv[2::2])) if "--denetle" not in sys.argv else {}
    if "--denetle" in sys.argv:
        ok = (BURASI / "altin.json").read_text(encoding="utf-8") == metin(uret()) and (BURASI / "soz.json").read_text(encoding="utf-8") == soz()
        print("altin.json üreteçle aynı" if ok else "altin.json üretecin çıktısı değil: python3 -B uret.py koşup dosyayı ekleyin"); sys.exit(0 if ok else 1)
    (BURASI / "soz.json").write_text(soz(), encoding="utf-8")
    s = uret(int(a.get("--tohum", TOHUM)), "--tohum" in a); c = Path(a.get("--cikti", BURASI / "altin.json")); c.write_text(metin(s), encoding="utf-8")
    if "--bilinen" in a: Path(a["--bilinen"]).write_text(json.dumps({"acik": taze_acik(s)}, ensure_ascii=False), encoding="utf-8")
    print({k: sum(x["kume"] == k for x in s) for k in dict.fromkeys(x["kume"] for x in s)}, c.stat().st_size)
