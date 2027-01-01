"""Rastgele ama sahici sorgu kurar ve içine bilerek risk koyar. Risk, konduğu yerin işaretiyle beklenene yazılır."""
from model import *

IL = ["İstanbul", "Ankara", "İzmir", "Bursa", "Iğdır"]
DURUM = ["ACIK", "KAPALI", "IPTAL"]
CTE_AD = ["aylik", "ozet", "son_durum", "secili", "toplamlar", "aktif"]
kol = lambda k, c: ("kol", k.takma if not isinstance(k, str) else k, c)
esit = lambda a, b: ("kiyas", "=", a, b)


class Kurucu:
    def __init__(s, r, d): s.r, s.d, s.no = r, d, 0

    def takma(s, t, var):
        aday = "".join(p[0] for p in t.split("_"))
        while aday in var: aday = f"{t[0]}{len(var) + 1}" if f"{t[0]}{len(var) + 1}" not in var else aday + "x"
        return aday

    def sut(s, k, tur):
        """Kaynağın istenen türde bir sütunu (yoksa None)."""
        c = [c for c, y in TABLO[k.ad][1] if y in tur] if isinstance(k, Tablo) else []
        return kol(k, s.r.choice(c)) if c else None

    def zincir(s, n, turler=("INNER", "INNER", "LEFT")):
        """Anahtar bağlarıyla n tabloluk birleşim. Ana kaynak çok satırlı taraftır; bağlanan tablo hep id ile (tekil) gelir."""
        r = s.r
        kok = r.choice([a for a, _, _, _ in BAG]) if n > 1 else r.choice(list(TABLO))
        ks = [Tablo(kok, s.takma(kok, set()))]; bag = []
        while len(ks) < n:
            aday = [(k, x) for k in ks for x in BAG if x[0] == k.ad and not any(k2.ad == x[2] for k2 in ks)]
            if not aday: break
            k, (_, c1, t2, c2) = r.choice(aday)
            y = Tablo(t2, s.takma(t2, {z.takma for z in ks})); ks.append(y)
            # LEFT ile gelenin üstüne INNER bağlanırsa LEFT anlamsızlaşır: o kol LEFT sürer
            sol = any(t == "LEFT" and z is k for t, z, _ in bag)
            on = (kol(y, c2), kol(k, c1)) if r.random() < .5 else (kol(k, c1), kol(y, c2))
            on = esit(*on); ek = s.sut(y, "ps")
            if ek and r.random() < .15: on = ("ve", [on, ("kiyas", ">", ek, ("sayi", r.randint(0, 9)))])
            bag.append(("LEFT" if sol else r.choice(turler), y, on))
        return ks, bag

    def deger(s, k):
        """Risk taşımayan bir ifade."""
        r = s.r; p, a, m = s.sut(k, "ps"), s.sut(k, "a"), s.sut(k, "m")
        aday = [x for x in (p, a, m) if x]
        if p: aday += [("fn", "ROUND", [("islem", "*", p, ("sayi", "1.2")), ("sayi", 2)]), ("fn", "COALESCE", [p, ("sayi", 0)])]
        if m: aday += [("fn", "UPPER", [m]), ("case", ("bosmu", m, False), ("metin", "yok"), m)]
        if r.random() < .35:  # daha seyrek yazımlar: dönüşüm, tarih parçası, iki sütunlu ve iç içe ifadeler
            t = s.sut(k, "t"); p2 = s.sut(k, "ps"); aday = [("donustur", a or m, "m")] if a or m else []
            if t: aday += [("ay", t), ("donustur", t, "m")]
            if m: aday += [("parca", m), ("fn", "COALESCE", [("fn", "UPPER", [("parca", m)]), ("metin", "-, x")]), ("kasa", m, [("metin", "A"), ("sayi", 1), ("metin", "it's"), ("sayi", 2)])]
            if p: aday += [("islem", "-", ("islem", "*", p, p2), ("sayi", "0.5")), ("eksi", p), ("case", ("arada", p, ("sayi", 1), ("sayi", 9)), p2, ("eksi", p)), ("fn", "ABS", [("islem", "+", p, a or p2)])]
        return r.choice(aday)

    def filtre(s, k):
        r = s.r; t, m, p = s.sut(k, "t"), s.sut(k, "m"), s.sut(k, "ps")
        aday = []
        if t: aday.append([("kiyas", ">=", t, ("tarih", "2026-01-01")), ("kiyas", "<", t, ("tarih", "2026-02-01"))])
        if m: aday += [[esit(m, ("metin", r.choice(IL)))], [("liste", m, [("metin", x) for x in r.sample(DURUM, 2)])], [("gibi", m, ("metin", "A%"))], [("bosmu", m, True)]]
        if p: aday.append([("kiyas", r.choice([">", ">=", "<>"]), p, ("sayi", r.randint(1, 500)))])
        return r.choice(aday) if aday else [("kiyas", ">", s.sut(k, "a"), ("sayi", 10))]

    def ad(s, e, var):
        o = e[2] if e[0] == "kol" else {"fn": "deger", "case": "aciklama"}.get(e[0], "alan")
        a, i = o, 2
        while a in var: a = f"{o}_{i}"; i += 1
        var.add(a)
        return (e, a)

    def duz(s, n=None, ek=()):
        """Satır satır liste sorgusu; her kaynaktan en az bir sütun alınır (kullanılmayan birleşim kalmasın)."""
        r = s.r; ks, bag = s.zincir(n or r.choice([1, 2, 2, 3, 3, 4])); var = set(); sec = []
        for k in ks: sec.append(s.ad(s.deger(k), var))
        for _ in range(r.randint(1, 3)): sec.append(s.ad(s.deger(r.choice(ks)), var))
        r.shuffle(sec)
        q = Sorgu(ks[0], sec, bag, s.filtre(ks[0]) if r.random() < .8 else [])
        ic = [k for t, k, _ in bag if t == "INNER"]
        if ic and r.random() < .4: q.kosul += s.filtre(r.choice(ic))
        adli = [a for e, a in sec if len(ks) == 1 or e[0] != "kol" or e[2] != a]  # ORDER BY tutar (AS'siz çıktı adı) ayrı soru: bilinen açık
        if adli and r.random() < .5: q.sira = [adli[0]]
        if q.sira and r.random() < .4: q.sinir = r.choice([10, 50, 100])
        return q

    def toplam(s, n=None, turler=("INNER", "INNER", "LEFT")):
        """Gruplu toplama sorgusu; toplanan sütun ana (çok satırlı) kaynaktan, grup boyuttan gelir."""
        r = s.r; ks, bag = s.zincir(n or r.choice([1, 2, 3, 3, 4]), turler)
        if not s.sut(ks[0], "ps"): return s.toplam(n, turler)
        var = set(); grup = [s.sut(k, "m" if s.sut(k, "m") else "a") for k in (ks[1:] or ks[:1])]
        sec = [s.ad(g, var) for g in grup]
        p = s.sut(ks[0], "ps")
        sec.append(s.ad(("fn", r.choice(["SUM", "MIN", "MAX"]), [p]), var)); sec[-1] = (sec[-1][0], "toplam")
        if r.random() < .5: sec.append((("saytekil", kol(ks[0], TABLO[ks[0].ad][1][0][0])), "adet_tekil"))
        if r.random() < .4 and not any(t == "LEFT" for t, _, _ in bag): sec.append((("say",), "satir_sayisi"))
        if r.random() < .3: sec.append((("fn", "SUM", [("case", ("kiyas", ">", p, ("sayi", 100)), p, ("sayi", 0))]), "buyukler"))
        q = Sorgu(ks[0], sec, bag, s.filtre(ks[0]) if r.random() < .8 else [], grup)
        if r.random() < .3: q.having = ("kiyas", ">", ("fn", "SUM", [p]), ("sayi", 1000))
        if r.random() < .5: q.sira = ["toplam"]
        if q.sira and r.random() < .5: q.sinir = 10
        return q

    def cteli(s):
        """WITH ozet AS (toplama) SELECT … FROM boyut JOIN ozet: ara adımdan geçen köken."""
        r = s.r; t1, c1, t2, c2 = r.choice([b for b in BAG if any(y in "ps" for _, y in TABLO[b[0]][1])])
        a = Tablo(t1, s.takma(t1, set())); p = s.sut(a, "ps"); ad = r.choice(CTE_AD)
        ic = Sorgu(a, [(kol(a, c1), "anahtar"), (("fn", "SUM", [p]), "toplam"), (("fn", "MAX", [p]), "en_cok")], [], s.filtre(a), [kol(a, c1)])
        b = Tablo(t2, s.takma(t2, set())); c = Cte(ad, r.choice(["o", "x1"]), ic)
        var = set(); sec = [s.ad(s.deger(b), var), (kol(c, "toplam"), "toplam"), (("islem", "-", kol(c, "en_cok"), kol(c, "toplam")), "fark")]
        return Sorgu(b, sec, [(r.choice(["INNER", "LEFT"]), c, esit(kol(c, "anahtar"), kol(b, c2)))], s.filtre(b) if r.random() < .5 else [], sira=["toplam"], ctes=[(ad, ic)])

    def altli(s):
        """FROM (SELECT …) x, EXISTS, IN: tablo yalnız iç sorguda."""
        r = s.r; sec = r.choice(["alt", "var", "icinde", "skaler"]); q = s.duz(r.choice([1, 2]))
        t1, c1, t2, c2 = r.choice(BAG); k = q.kaynak
        if sec == "alt":
            ic = s.toplam(r.choice([1, 2])); ic.sira, ic.sinir = [], None
            a = Alt("x", ic); return Sorgu(a, [(kol(a, y), y) for y in a.sutunlar()], [], [("kiyas", ">", kol(a, "toplam"), ("sayi", 5))])
        i = Tablo(t1, "ic1"); anahtar = kol(k, TABLO[k.ad][1][0][0])
        if sec == "var": q.kosul.append(("var", Sorgu(i, [(("sayi", 1), "bir")], [], [esit(kol(i, c1), anahtar)]), r.random() < .5))
        elif sec == "icinde": q.kosul.append(("icinde", anahtar, Sorgu(i, [(kol(i, c1), c1)], [], s.filtre(i)), False))
        else: q.sec.append((("altsorgu", Sorgu(i, [(("fn", "MAX", [kol(i, c1)]), c1)], [], [esit(kol(i, c1), anahtar)])), "son_kayit"))
        return q

    def birlesik(s):
        r = s.r; q = s.duz(1); q.sira, q.sinir, q.birles = [], None, []
        t = q.kaynak.ad; i = Tablo(t, q.kaynak.takma)
        q.birles = [(r.choice(["UNION ALL", "UNION ALL", "EXCEPT" if s.d not in ("oracle", "mysql", "bigquery") else "UNION ALL"]), Sorgu(i, q.sec, [], s.filtre(i)))]
        return q

    def pencereli(s):
        r = s.r; q = s.duz(r.choice([1, 2])); k = q.kaynak; p = s.sut(k, "ps")
        if not p: return s.pencereli()
        b = s.sut(k, "a"); q.sec += [(("pencere", "SUM", [p], [b], []), "grup_toplami"), (("pencere", "RANK", [], [b], [p]), "sira_no")]
        q.sira = ["sira_no"]
        return q


# ---------------------------------------------------------------- bilerek konan riskler
# Her biri (sorgu, [(kural, işaret)]) döndürür. Kuralın tanımı uygulamanın belgesindeki cümledir; hangi satırda olduğu konduğu yerdir.
def _isaretle(e, ad): return ("is", ad, e)


def _dolduruyor(e, takma):
    """Dış tablonun boş satırı seçim listesinde karşılanıyor mu: COALESCE(dış sütun, …) ya da CASE WHEN dış sütun IS NULL."""
    if not isinstance(e, (tuple, list)): return False
    icerir = lambda x: isinstance(x, (tuple, list)) and ((len(x) > 1 and x[0] == "kol" and x[1] == takma) or any(icerir(y) for y in x))
    if e and e[0] == "fn" and e[1] == "COALESCE" and icerir(e[2][0]): return True
    if e and e[0] == "bosmu" and not e[2] and icerir(e[1]): return True
    return any(_dolduruyor(x, takma) for x in e)


# 30 Aralık 2026 kararı: "yüksek" yalnız hata olduğu sorgudan anlaşılıyorsa. LEFT JOIN'i eleyen süzgeç çoğu zaman bilerek yazılır (240 uyarı elle okundu):
# boş satır seçim listesinde karşılanıyorsa yüksek, değilse orta. NOT IN alt sorgusunda NULL gelebileceği bilinmiyorsa orta.
def risk_left_where(k):
    q = k.duz(3, ()); t, s_, on = q.bag[0]; q.bag = [("LEFT", s_, on)] + [("LEFT", a, b) for _, a, b in q.bag[1:]]
    q.kosul = k.filtre(q.kaynak) + [_isaretle(esit(k.sut(s_, "m") or k.sut(s_, "a"), ("metin", "A") if k.sut(s_, "m") else ("sayi", 1)), "r")]
    return q, [("leftToInner", "high" if any(_dolduruyor(e, s_.takma) for e, _ in q.sec) else "mid", "r")]


def risk_not_in(k):
    q = k.duz(1); t1, c1, _, _ = k.r.choice(BAG); i = Tablo(t1, "ic1")
    q.kosul.append(_isaretle(("icinde", kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0]), Sorgu(i, [(kol(i, c1), c1)]), True), "r"))
    return q, [("notInNull", "mid", "r")]


def risk_esit_null(k):
    q = k.duz(k.r.choice([1, 2])); e = kol(q.kaynak, TABLO[q.kaynak.ad][1][1][0]); q.kosul.append(_isaretle(esit(e, ("bos",)), "r")); q.oneri = [("eqNull", ("bosmu", e, False))]
    return q, [("eqNull", "high", "r")]


def risk_bagsiz_join(k):
    q = k.duz(2); t, s_, on = q.bag[0]; c = kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0])
    q.bag = [("INNER", s_, esit(c, c))]; q.isaret["bag0"] = "r"
    return q, [("cartesianJoin", "high", "r")]


def risk_virgul(k):
    q = k.duz(2); q.virgul = [q.bag[0][1]]; q.bag = []; q.isaret["blok"] = "r"
    q.kosul = k.filtre(q.kaynak)
    return q, [("cartesianComma", "high", None)]


def risk_sirasiz(k):
    q = k.duz(); q.sira, q.sinir = [], 10; q.isaret["blok"] = "r"
    return q, [("topNoOrder", "mid", None)]


def risk_fonksiyon(k):
    q = k.duz(); m = k.sut(q.kaynak, "m")
    if not m: return risk_fonksiyon(k)
    q.kosul.append(_isaretle(esit(("fn", "UPPER", [m]), ("metin", "A")), "r"))
    return q, [("nonSargable", "mid", "r")]


def risk_yuzde(k):
    q = k.duz(); m = k.sut(q.kaynak, "m")
    if not m: return risk_yuzde(k)
    q.kosul.append(_isaretle(("gibi", m, ("metin", "%son")), "r"))
    return q, [("leadingWildcard", "info", "r")]


def risk_ay_sonu(k):
    q = k.duz(); t = k.sut(q.kaynak, "t")
    if not t: return risk_ay_sonu(k)
    q.kosul = [_isaretle(("arada", t, ("tarih", "2026-01-01"), ("tarih", "2026-01-31")), "r")]
    return q, [("betweenDate", "mid" if t[2] == "kayit_tarihi" else "info", "r")]  # kayıt zamanı adı saat tuttuğunu düşündürür: belgede "orta"


def risk_sifir(k):
    q = k.duz(); p = k.sut(q.kaynak, "p")
    if not p: return risk_sifir(k)
    pay, payda = ("islem", "*", p, ("sayi", "1.0")), kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0]); q.sec.append((_isaretle(("islem", "/", pay, payda), "r"), "oran"))
    if k.d not in ("mysql", "sqlite"): q.oneri = [("divZero", ("islem", "/", pay, ("fn", "NULLIF", [payda, ("sayi", 0)])))]
    return q, [] if k.d in ("mysql", "sqlite") else [("divZero", "info", "r")]  # bu ikisi hata vermez, NULL döndürür


def risk_bos_join(k):
    q = k.duz(2); s_ = q.bag[0][1]; q.sec = [(e, a) for e, a in q.sec if s_.ad and s_.takma not in _takmalar(e)]
    if not q.sec: return risk_bos_join(k)
    q.sira = []; q.sinir = None; q.kosul = [x for x in q.kosul if s_.takma not in _takmalar(x)]; q.isaret["bag0"] = "r"
    return q, [("unusedJoin", "info" if q.bag[0][0] == "INNER" else "mid", "r")]  # INNER JOIN süzgeç olarak da yazılır


def risk_bos_cte(k):
    q = k.duz(); a = Tablo("iade", "i"); q.ctes = [("bos_adim", Sorgu(a, [(kol(a, "id"), "id")]))]; q.isaret["bos_adim"] = "r"
    return q, [("unusedCte", "mid", "r")]


def risk_union(k):
    q = k.birlesik(); q.birles = [("UNION", q.birles[0][1])]; q.isaret["birles"] = "r"
    return q, [] if k.d == "bigquery" else [("unionDistinct", "info", "r")]  # 0.14.0: BigQuery'de UNION DISTINCT açıkça yazılır, tekilleştirme istenmiştir


def risk_distinct(k):
    q = k.duz(2); q.tekil = True; q.isaret["blok"] = "r"; q.sinir = None
    return q, [("distinctJoin", "info", "r")]


def risk_sira_no(k):
    q = k.duz(); q.sira = ["2"]; q.isaret["blok"] = "r"
    return q, [("orderByOrdinal", "info", "r")]


def risk_ve_veya(k):
    q = k.duz(1); m = k.sut(q.kaynak, "m"); p = k.sut(q.kaynak, "ps") or k.sut(q.kaynak, "a")
    if not m: return risk_ve_veya(k)
    q.kosul = [_isaretle(("veya", [esit(m, ("metin", "A")), ("duzve", esit(m, ("metin", "B")), ("kiyas", ">", p, ("sayi", 5)))]), "r")]
    return q, [("andOrPrecedence", "mid", "r")]


def risk_say_left(k):
    q = k.toplam(2, ("LEFT",)); s_ = q.bag[0][1]
    # müşteri listesi LEFT JOIN sipariş: karşılığı olmayan 1 sayılır
    t1, c1, t2, c2 = k.r.choice([b for b in BAG if any(y == "m" for _, y in TABLO[b[2]][1])]); a = Tablo(t2, k.takma(t2, set())); b = Tablo(t1, k.takma(t1, {a.takma}))
    g = k.sut(a, "m")
    q = Sorgu(a, [(g, g[2]), (_isaretle(("say",), "r"), "adet")], [("LEFT", b, esit(kol(b, c1), kol(a, c2)))], [], [g]); q.oneri = [("countStarOuter", ("fn", "COUNT", [kol(b, c1)]))]
    return q, [("countStarOuter", "mid", "r")]


def risk_grup_eksik(k):
    q = k.toplam(1); e = kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0])
    q.sec.append((e, "fazla")); q.isaret["blok"] = "r"; q.grup = [g for g in q.grup if g != e]
    return (q, [("groupByMissing", "high", "r")]) if all(x[1] != e[2] for x in q.sec) else risk_grup_eksik(k)


def risk_yildiz(k):
    a = Tablo(k.r.choice(list(TABLO)), "t1"); ic = Sorgu(a, [], [], k.filtre(a), yildiz=True); ic.isaret["blok"] = "r"; c = Cte("hepsi", "h", ic)
    k.r.sample(a.sutunlar(), 2)  # çekiliş sırası korunur: sonraki sorular değişmesin
    q = Sorgu(c, [], yildiz=True, ctes=[("hepsi", ic)])  # 0.14.0: sütunları adıyla seçen dış sorguda yıldız dışarı çıkmaz, bulgu değildir
    return q, [("selectStar", "info", "r")]


def risk_birlestirme(k):
    q = k.duz(1); m = [c for c, y in TABLO[q.kaynak.ad][1] if y == "m"]
    if not m: return risk_birlestirme(k)
    im = {"tsql": "+", "mysql": None}.get(k.d, "||")
    e = ("birlestir", im, ("birlestir", im, kol(q.kaynak, m[0]), ("metin", " ")), kol(q.kaynak, m[-1])) if im and len(m) > 1 else None
    if not e: return risk_birlestirme(k) if im else risk_union(k)
    q.sec.append((_isaretle(e, "r"), "tam_ad"))
    return q, [] if k.d == "oracle" else [("nullConcat", "info", "r")]  # Oracle'da boş metin birleştirmeyi yok etmez


def risk_tam_bolme(k):
    q = k.toplam(1); q.having = None; a = kol(q.kaynak, TABLO[q.kaynak.ad][1][0][0])
    q.sec.append((_isaretle(("islem", "/", ("saytekil", a), ("say",)), "r"), "oran"))
    return q, [("intDivision", "mid", "r")] if k.d in ("tsql", "postgres", "sqlite") else []


def risk_join_veya(k):
    q = k.duz(2); t, s_, on = q.bag[0]; on = on[1][0] if on[0] == "ve" else on; q.bag = [("INNER", s_, ("veya", [on, esit(on[3], ("sayi", 7))]))]; q.isaret["bag0"] = "r"
    return q, [("joinOr", "mid", "r")]


def _takmalar(e):
    c = set()
    if e[0] == "kol": return {e[1]}
    for x in e[1:]:
        for y in x if isinstance(x, list) else [x]:
            if isinstance(y, tuple): c |= _takmalar(y)
    return c


RISK = {f.__name__[5:]: f for f in (risk_left_where, risk_not_in, risk_esit_null, risk_bagsiz_join, risk_virgul, risk_sirasiz, risk_fonksiyon, risk_yuzde, risk_ay_sonu, risk_sifir, risk_bos_join,
        risk_bos_cte, risk_union, risk_distinct, risk_sira_no, risk_ve_veya, risk_say_left, risk_grup_eksik, risk_yildiz, risk_birlestirme, risk_tam_bolme, risk_join_veya)}
