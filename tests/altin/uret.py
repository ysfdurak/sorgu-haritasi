#!/usr/bin/env python3
"""Altın soruları üretir. Uygulamanın kodunu çalıştırmaz, çıktısını okumaz.

  python3 -B uret.py                       altin.json'u yazar (sabit tohum)
  python3 -B uret.py --denetle             depodaki altin.json üretecin çıktısı mı (CI)
  python3 -B uret.py --tohum 7 --cikti x   taze sorular (haftalık koşu); defter ve elle yazılan kalıplar girmez
"""
import json, random, sys
from pathlib import Path
from kur import *
from kalip import ZOR, DEFTER, BOZUK, HEPSI
from bi import bi_sorulari, defter_sorulari

BURASI = Path(__file__).resolve().parent
TOHUM = 20261227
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
        if "bulgu" in beklenen:  # aynı bilgi raporlarda kural adı olmadan da yazılır: MCP satırı ve düzeyi, Markdown sayıları
            b = [x.split(" ") for x in beklenen["bulgu"]]
            beklenen["bulgu_yeri"] = sorted(f"satır {x[2]} {x[3]}" for x in b)
            beklenen["bulgu_sayisi"] = "yüksek {}, orta {}, bilgi {}".format(*(sum(x[3] == y for x in b) for y in ("high", "mid", "info")))
        if beklenen.get("okunamayan") is False: beklenen["okunamayan_sayisi"] = 0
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


def gundelik(st, r, n=22):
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
    st.ekle("bozuk", "Çok büyük metin", "tsql", "SELECT 1;\n", {"hata": "red"}, tekrar=230_000)


def uret(tohum=TOHUM, taze=False):
    st = Set()
    gundelik(st, random.Random(f"gundelik-{tohum}")); zor(st, random.Random(f"zor-{tohum}"), not taze); istisna(st, random.Random(f"istisna-{tohum}")); bozuk(st, random.Random(f"bozuk-{tohum}"))
    bi_sorulari(st, random.Random(f"bi-{tohum}"))
    if not taze:
        r = random.Random(f"defterden-{tohum}")
        defter_sorulari(st, random.Random(f"defter-bi-{tohum}"))
        for k in DEFTER:  # sona eklenen kalıp öteki soruların kimliğini kaydırmaz
            for d in k[1]: kaliptan(st, "defterden", k, d, r)
    r = random.Random(f"tamam-{tohum}"); var = {x["konu"] for x in st.sorular if x["kume"] == "gundelik"}
    for d in LEHCE:  # rastgele seçimde düşmeyen risk × lehçe çiftleri: her kural her lehçede en az bir kez sorulur
        for ad in RISK:
            if f"Risk: {ad.replace('_', ' ')} ({d})" in var: continue
            q, risk = RISK[ad](Kurucu(r, d)); yapidan(st, "gundelik", "Risk: " + ad.replace("_", " "), d, q, risk, r)
    return st.sorular


ADLAR = {"hesap": "Ekran", "mcp": "MCP", "proje": "Proje taraması", "komut": "Komut satırı", "excel TR": "Excel (Türkçe)", "excel EN": "Excel (İngilizce)", "belge TR": "Belge (Türkçe)", "belge EN": "Belge (İngilizce)",
         "okunan": "okunan tablolar", "okunan_icerir": "okunması gereken tablolar", "okunan_sayisi": "okunan tablo sayısı", "yazilan": "yazılan tablolar", "cte": "ara adımlar", "birlesim": "birleşimler", "koken": "sütunun kaynağı", "bulgu": "bulgular",
         "puan": "kalite puanı", "okunamayan": "okunamayan parça söylendi mi", "okunamayan_sayisi": "okunamayan parça sayısı", "bulgu_yeri": "bulguların satırı ve düzeyi", "bulgu_sayisi": "bulgu sayıları", "ifade": "ifade sayısı", "sutunlar": "yazılan sütunlar", "sutun_sayisi": "çıktı sütunu sayısı", "oneri": "önerilen yazım", "kullanilmayan_olcu": "kullanılmayan ölçüler", "kullanilmayan_sutun": "kullanılmayan sütunlar", "kullanilmayan_sayisi": "kullanılmayan sayısı",
         "sutun_kaynagi": "sütunun veritabanındaki yeri", "model_bulgu": "model bulguları", "hesaplanamadi": "hesaplanamadı dendi mi", "etkilenen_olcu": "etkilenen ölçüler", "etkilenen_sayfa": "etkilenen sayfalar", "dosya_okur": "dosyanın okuduğu", "dosya_yazar": "dosyanın yazdığı",
         "degisiklik_sayisi": "sayılan değişiklik", "etki": "etkilenen dosyalar", "turetilen": "sütundan türeyenler", "ayni": "fark yok dendi mi", "satir_degisir": "satır sayısı değişebilir dendi mi", "deger_degisir": "değer değişir dendi mi", "duzeltilmis": "öneri uygulanmış sorgu",
         "belgesi TR": "Sorgu belgesi (Türkçe)", "belgesi EN": "Sorgu belgesi (İngilizce)", "mcp EN": "MCP (İngilizce)"}


def metin(sorular):
    return '{\n"tolerans": {"goreli": 0},\n"adlar": ' + json.dumps(ADLAR, ensure_ascii=False) + ',\n"sorular": [\n' + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sorular) + "\n]\n}\n"


if __name__ == "__main__":
    a = dict(zip(sys.argv[1::2], sys.argv[2::2])) if "--denetle" not in sys.argv else {}
    if "--denetle" in sys.argv:
        ok = (BURASI / "altin.json").read_text(encoding="utf-8") == metin(uret())
        print("altin.json üreteçle aynı" if ok else "altin.json üretecin çıktısı değil: python3 -B uret.py koşup dosyayı ekleyin"); sys.exit(0 if ok else 1)
    s = uret(int(a.get("--tohum", TOHUM)), "--tohum" in a); c = Path(a.get("--cikti", BURASI / "altin.json")); c.write_text(metin(s), encoding="utf-8")
    print({k: sum(x["kume"] == k for x in s) for k in dict.fromkeys(x["kume"] for x in s)}, c.stat().st_size)
