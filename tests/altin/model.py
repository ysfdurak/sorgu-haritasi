"""Sorgu modeli: üretecin kurduğu yapı ve o yapıdan çıkarılan doğru cevap.

Uygulamanın kodunu çalıştırmaz, çıktısını okumaz. Sorgu önce yapı olarak kurulur (hangi tablo, hangi birleşim, hangi sütun nereden),
SQL metni bu yapıdan yazılır; beklenen tablo, birleşim ve köken yine yapıdan okunur, metinden değil.
"""
import re

LEHCE = ["tsql", "postgres", "mysql", "oracle", "bigquery", "snowflake", "databricks", "sqlite"]
A, B = "\x01", "\x02"  # satırı sorulacak yerin görünmez işareti (A ad B); metin bitince satıra çevrilir

# ad: (şema, [(sütun, tür)]) — tür: a anahtar, s tam sayı, p para, m metin, t tarih
TABLO = {
    "siparis": ("satis", [("id", "a"), ("musteri_id", "a"), ("magaza_id", "a"), ("tarih", "t"), ("tutar", "p"), ("durum", "m")]),
    "siparis_kalem": ("satis", [("id", "a"), ("siparis_id", "a"), ("urun_id", "a"), ("adet", "s"), ("birim_fiyat", "p"), ("iskonto", "p")]),
    "musteri": ("satis", [("id", "a"), ("ad", "m"), ("il", "m"), ("segment", "m"), ("kayit_tarihi", "t")]),
    "iade": ("satis", [("id", "a"), ("siparis_id", "a"), ("urun_id", "a"), ("adet", "s"), ("neden", "m"), ("tarih", "t")]),
    "magaza": ("satis", [("id", "a"), ("ad", "m"), ("bolge_id", "a"), ("metrekare", "s")]),
    "bolge": ("satis", [("id", "a"), ("ad", "m"), ("mudur", "m")]),
    "urun": ("depo", [("id", "a"), ("ad", "m"), ("kategori_id", "a"), ("agirlik", "p"), ("barkod", "m")]),
    "kategori": ("depo", [("id", "a"), ("ad", "m"), ("ust_id", "a")]),
    "stok": ("depo", [("urun_id", "a"), ("lokasyon_id", "a"), ("miktar", "s"), ("sayim_tarihi", "t")]),
    "lokasyon": ("depo", [("id", "a"), ("koridor", "m"), ("raf", "m"), ("kapasite", "s")]),
    "sevkiyat": ("depo", [("id", "a"), ("siparis_id", "a"), ("arac_id", "a"), ("cikis_tarihi", "t"), ("palet", "s")]),
    "arac": ("depo", [("id", "a"), ("plaka", "m"), ("hacim", "p")]),
}
# (tablo, sütun) → (tablo, sütun): anahtar bağları
BAG = [("siparis", "musteri_id", "musteri", "id"), ("siparis", "magaza_id", "magaza", "id"), ("siparis_kalem", "siparis_id", "siparis", "id"),
       ("siparis_kalem", "urun_id", "urun", "id"), ("iade", "siparis_id", "siparis", "id"), ("iade", "urun_id", "urun", "id"), ("magaza", "bolge_id", "bolge", "id"),
       ("urun", "kategori_id", "kategori", "id"), ("stok", "urun_id", "urun", "id"), ("stok", "lokasyon_id", "lokasyon", "id"),
       ("sevkiyat", "siparis_id", "siparis", "id"), ("sevkiyat", "arac_id", "arac", "id")]
TIP = {"tsql": dict(a="int", s="int", p="decimal(12,2)", m="nvarchar(60)", t="datetime2"), "postgres": dict(a="integer", s="integer", p="numeric(12,2)", m="text", t="timestamp"),
       "mysql": dict(a="int", s="int", p="decimal(12,2)", m="varchar(60)", t="datetime"), "oracle": dict(a="number(10)", s="number(10)", p="number(12,2)", m="varchar2(60)", t="date"),
       "bigquery": dict(a="INT64", s="INT64", p="NUMERIC", m="STRING", t="DATETIME"), "snowflake": dict(a="integer", s="integer", p="number(12,2)", m="varchar", t="timestamp_ntz"),
       "databricks": dict(a="int", s="int", p="decimal(12,2)", m="string", t="timestamp"), "sqlite": dict(a="INTEGER", s="INTEGER", p="NUMERIC", m="TEXT", t="TEXT")}


def tam_ad(d, t, onek="kurum-veri"):
    s = TABLO[t][0]
    return f"{onek}.{s}.{t}" if d == "bigquery" else f"dwh.{s}.{t}" if d in ("snowflake", "databricks") else f"{s}.{t}"


# ---------------------------------------------------------------- yapı
class Tablo:
    def __init__(s, ad, takma): s.ad, s.takma = ad, takma
    def sutunlar(s): return [c for c, _ in TABLO[s.ad][1]]
    def kok(s, c, d): return {f"{tam_ad(d, s.ad)}.{c}"}
    def ad_(s, d): return tam_ad(d, s.ad)


class Cte:
    def __init__(s, ad, takma, sorgu): s.ad, s.takma, s.sorgu = ad, takma, sorgu
    def sutunlar(s): return s.sorgu.kaynak.sutunlar() if s.sorgu.yildiz else [a for _, a in s.sorgu.sec]
    def kok(s, c, d): return s.sorgu.kaynak.kok(c, d) if s.sorgu.yildiz else s.sorgu.kok_sutun(c, d)
    def ad_(s, d): return s.ad


class Alt(Cte):  # FROM (SELECT …) x
    def __init__(s, takma, sorgu): super().__init__(takma, takma, sorgu)


class Sorgu:
    """sec: [(ifade, ad)] · bag: [(tür, kaynak, koşul)] · kosul: [ifade] · birles: [(işlem, Sorgu)]"""
    def __init__(s, kaynak, sec, bag=(), kosul=(), grup=(), having=None, sira=(), sinir=None, tekil=False, ctes=(), birles=(), yildiz=False, virgul=()):
        s.kaynak, s.sec, s.bag, s.kosul, s.grup, s.having, s.sira, s.sinir, s.tekil, s.ctes, s.birles, s.yildiz, s.virgul = kaynak, list(sec), list(bag), list(kosul), list(grup), having, list(sira), sinir, tekil, list(ctes), list(birles), yildiz, list(virgul)
        s.isaret = {}

    def kaynaklar(s): return [s.kaynak] + list(s.virgul) + [k for _, k, _ in s.bag]
    def bul(s, takma): return next(k for k in s.kaynaklar() if k.takma == takma)

    def kok_ifade(s, e, d):
        """İfadenin değerini belirleyen tablo sütunları: ifadede adı geçen her sütun, ara adımlardan geçerek."""
        if e[0] == "kol": return s.bul(e[1]).kok(e[2], d)
        if e[0] == "altsorgu": return set().union(*[e[1].kok_ifade(x, d) for x, _ in e[1].sec])
        k = set()
        for x in e[1:]:
            for y in x if isinstance(x, (list,)) else [x]:
                if isinstance(y, tuple): k |= s.kok_ifade(y, d)
        return k

    def kok_sutun(s, ad, d):
        i = [a for _, a in s.sec].index(ad)
        k = s.kok_ifade(s.sec[i][0], d)
        for _, q in s.birles: k |= q.kok_ifade(q.sec[i][0], d)
        return k

    # --- beklenen
    def gez(s, gorulen=None):
        """Sorgunun içindeki bütün sorgular (CTE bir kez)."""
        gorulen = set() if gorulen is None else gorulen
        if id(s) in gorulen: return
        gorulen.add(id(s))
        yield s
        for _, q in s.ctes: yield from q.gez(gorulen)
        for _, q in s.birles: yield from q.gez(gorulen)
        for k in s.kaynaklar():
            if isinstance(k, Cte): yield from k.sorgu.gez(gorulen)
        for e in s.ifadeler(): yield from alt_sorgular(e, gorulen)

    def ifadeler(s): return [e for e, _ in s.sec] + s.kosul + ([s.having] if s.having else []) + [k for _, _, k in s.bag if k]

    def okunan(s, d): return sorted({k.ad_(d) for q in s.gez() for k in q.kaynaklar() if isinstance(k, Tablo)})
    def cte_adlari(s): return sorted({a for q in s.gez() for a, _ in q.ctes})

    def birlesim(s, d):
        return sorted(f"{tur} JOIN {k.ad_(d) if not isinstance(k, Alt) else '(' + k.takma + ')'}" + (f" ON {duz_kosul(on)}" if on else "") for q in s.gez() for tur, k, on in q.bag)

    def koken(s, d):
        if s.yildiz: return {c: ", ".join(sorted(s.kaynak.kok(c, d))) for c in s.kaynak.sutunlar()}
        return {ad: ", ".join(sorted(s.kok_sutun(ad, d))) for _, ad in s.sec}


def alt_sorgular(e, gorulen):
    if e[0] in ("altsorgu", "icinde", "var"):
        q = e[1] if e[0] != "icinde" else e[2]
        if isinstance(q, Sorgu): yield from q.gez(gorulen)
    for x in e[1:]:
        for y in x if isinstance(x, list) else [x]:
            if isinstance(y, tuple): yield from alt_sorgular(y, gorulen)


def duz_kosul(e):
    """Birleşim koşulunun karşılaştırılan yazımı: küçük harf, tek boşluk."""
    if e[0] == "ve": return " and ".join(duz_kosul(x) for x in e[1])
    if e[0] == "veya": return " or ".join(duz_kosul(x) for x in e[1])
    return Yaz("postgres", sade=True).ifade(e).lower()


# ---------------------------------------------------------------- yazım
class Bicim:
    """Aynı yapının farklı yazılışları: tek satır, yan tümce başına satır, baştaki virgül, küçük harf, AS'siz takma ad, CRLF, yorum."""
    def __init__(s, r=None):
        c = r.choice if r else lambda x: x[0]
        s.satir = c(["yan", "yan", "yan", "tek", "sutun", "bastaki"])
        s.kucuk = c([False, False, True])
        s.takma_as = c([True, False])
        s.tirnak = bool(r) and r.random() < 0.12
        s.crlf = bool(r) and r.random() < 0.08
        s.yorum = r.choice([None, None, None, "-- günlük rapor; Ali'nin isteği", "/* kaynak: ERP'den gelen veri; SELECT * FROM eski */"]) if r else None
        s.inner = c(["INNER JOIN", "JOIN"])


class Yaz:
    def __init__(s, d, bicim=None, sade=False):
        s.d, s.b, s.sade = d, bicim or Bicim(), sade

    def k(s, x): return x.lower() if s.b.kucuk and not s.sade else x

    def tirnakla(s, c): return f"[{c}]" if s.d == "tsql" else f"`{c}`" if s.d in ("mysql", "bigquery", "databricks") else c if s.d in ("oracle", "snowflake") else f'"{c}"'

    def ifade(s, e, ic=False):
        t, d = e[0], s.d
        if t == "kol":
            c = s.tirnakla(e[2]) if s.b.tirnak and not s.sade else e[2]
            return f"{e[1]}.{c}" if e[1] and not getattr(s, "yalin", False) else c
        if t == "donustur": return f"{s.k('CAST')}({s.ifade(e[1])} {s.k('AS')} {TIP[d][e[2]]})"
        if t == "ay": x = s.ifade(e[1]); return {"tsql": s.k("DATEPART") + f"(month, {x})", "mysql": f"MONTH({x})", "snowflake": f"MONTH({x})", "databricks": f"month({x})", "sqlite": f"strftime('%m', {x})"}.get(d) or f"{s.k('EXTRACT')}({s.k('MONTH FROM')} {x})"
        if t == "parca": x = s.ifade(e[1]); return f"{s.k('SUBSTR' if d in ('oracle', 'sqlite', 'bigquery') else 'SUBSTRING')}({x}, 1, 3)"
        if t == "kasa": return f"{s.k('CASE')} {s.ifade(e[1])} " + " ".join(f"{s.k('WHEN')} {s.ifade(a)} {s.k('THEN')} {s.ifade(b)}" for a, b in zip(e[2][::2], e[2][1::2])) + s.k(" END")
        if t == "eksi": return f"-{s.ifade(e[1], True)}"
        if t == "sayi": return str(e[1])
        if t == "metin": return "'" + e[1].replace("'", "\\'" if d in ("bigquery", "databricks") else "''") + "'"
        if t == "tarih": return f"'{e[1]}'" if d in ("tsql", "sqlite") else f"{s.k('DATE')} '{e[1]}'"
        if t == "bos": return s.k("NULL")
        if t == "islem": return ("(" if ic else "") + f"{s.ifade(e[2], True)} {e[1]} {s.ifade(e[3], True)}" + (")" if ic else "")
        if t == "is": return A + e[1] + B + s.ifade(e[2], ic)  # satırı sorulan yer
        if t == "fn": return f"{s.k(e[1])}({', '.join(s.ifade(x) for x in e[2])})"
        if t == "say": return s.k("COUNT") + "(*)"
        if t == "saytekil": return f"{s.k('COUNT')}({s.k('DISTINCT')} {s.ifade(e[1])})"
        if t == "case": return f"{s.k('CASE WHEN')} {s.ifade(e[1])} {s.k('THEN')} {s.ifade(e[2])} {s.k('ELSE')} {s.ifade(e[3])} {s.k('END')}"
        if t == "pencere":
            fn, arg, bol, sira = e[1], e[2], e[3], e[4]
            ic_ = ", ".join(s.ifade(x) for x in arg)
            p = [s.k("PARTITION BY ") + ", ".join(s.ifade(x) for x in bol)] if bol else []
            if sira: p.append(s.k("ORDER BY ") + ", ".join(s.ifade(x) for x in sira))
            return f"{s.k(fn)}({ic_}) {s.k('OVER')} ({' '.join(p)})"
        if t == "kiyas": return f"{s.ifade(e[2], True)} {e[1]} {s.ifade(e[3], True)}"
        if t == "bosmu": return f"{s.ifade(e[1])} {s.k('IS NOT NULL' if e[2] else 'IS NULL')}"
        if t == "arada": return f"{s.ifade(e[1])} {s.k('BETWEEN')} {s.ifade(e[2])} {s.k('AND')} {s.ifade(e[3])}"
        if t == "gibi": return f"{s.ifade(e[1])} {s.k('LIKE')} {s.ifade(e[2])}"
        if t == "ve": return s.k(" AND ").join(s.ifade(x) if x[0] != "veya" else f"({s.ifade(x)})" for x in e[1])
        if t == "veya": return s.k(" OR ").join(s.ifade(x) for x in e[1])
        if t == "duzve": return s.k(" AND ").join(s.ifade(x) for x in e[1:])
        if t == "liste": return f"{s.ifade(e[1])} {s.k('IN')} ({', '.join(s.ifade(x) for x in e[2])})"
        if t == "icinde": return f"{s.ifade(e[1])} {s.k('NOT IN' if e[3] else 'IN')} ({s.tek(e[2])})"
        if t == "var": return f"{s.k('NOT EXISTS' if e[2] else 'EXISTS')} ({s.tek(e[1])})"
        if t == "altsorgu": return f"({s.tek(e[1])})"
        if t == "birlestir": return f"{s.ifade(e[2])} {e[1]} {s.ifade(e[3])}"
        raise ValueError(t)

    def tek(s, q):
        onceki, s.b = s.b, _tek(s.b)
        try: return s.sorgu(q)
        finally: s.b = onceki

    def kaynak(s, k):
        if isinstance(k, Alt): return f"({s.tek(k.sorgu)}) {s.k('AS ') if s.b.takma_as and s.d != 'oracle' else ''}{k.takma}"
        ad = k.ad_(s.d)
        if s.d == "bigquery" and isinstance(k, Tablo): ad = f"`{ad}`"
        if k.takma == k.ad: return ad
        ipucu = s.k(" WITH (NOLOCK)") if getattr(k, "nolock", False) else ""
        return f"{ad} {s.k('AS ') if s.b.takma_as and s.d != 'oracle' else ''}{k.takma}{ipucu}"

    def sorgu(s, q):
        yan, d = [], s.d
        eski, s.yalin = getattr(s, "yalin", False), len(q.kaynaklar()) == 1 and getattr(q, "yalin", False)
        try:
            if q.ctes:
                yan.append(s.k("WITH ") + (",\n" if s.b.satir != "tek" else ", ").join(f"{A if a in q.isaret else ''}{q.isaret.get(a, '')}{B if a in q.isaret else ''}{a} {s.k('AS')} ({s.sorgu(c) if s.b.satir != 'tek' else s.tek(c)})" for a, c in q.ctes))
            m = lambda x: A + q.isaret[x] + B if x in q.isaret else ""
            bas = m("blok") + s.k("SELECT ") + (s.k("DISTINCT ") if q.tekil else "") + (s.k(f"TOP {q.sinir} ") if q.sinir and d == "tsql" else "")
            if q.yildiz: sec = m("yildiz") + "*"
            else:
                parca = [s.ifade(e) + ("" if e[0] == "kol" and e[2] == ad else f" {s.k('AS ')}{ad}") for e, ad in q.sec]
                sec = {"sutun": ",\n       ", "bastaki": "\n     , "}.get(s.b.satir, ", ").join(parca)
            yan.append(bas + sec)
            yan.append(s.k("FROM ") + ", ".join((m("virgul") if i else "") + s.kaynak(k) for i, k in enumerate([q.kaynak] + q.virgul)))
            for i, (tur, k, on) in enumerate(q.bag):
                ad = s.b.inner if tur == "INNER" else f"{tur} JOIN"
                yan.append(m(f"bag{i}") + s.k(ad) + " " + s.kaynak(k) + (s.k(" ON ") + s.ifade(on) if on else ""))
            if q.kosul: yan.append(s.k("WHERE ") + (s.k("\n  AND ") if s.b.satir != "tek" else s.k(" AND ")).join(s.ifade(x) if x[0] != "veya" or len(q.kosul) == 1 else f"({s.ifade(x)})" for x in q.kosul))
            if q.grup: yan.append(s.k("GROUP BY ") + ", ".join(s.ifade(x) for x in q.grup))
            if q.having: yan.append(s.k("HAVING ") + s.ifade(q.having))
            for islem, u in q.birles: yan.append(m("birles") + s.k("UNION DISTINCT" if islem == "UNION" and d == "bigquery" else islem)); yan.append(s.sorgu(u))
            if q.sira: yan.append(s.k("ORDER BY ") + m("sira") + ", ".join((x if isinstance(x, str) else s.ifade(x)) for x in q.sira))
            if q.sinir and d != "tsql": yan.append(s.k(f"FETCH FIRST {q.sinir} ROWS ONLY") if d == "oracle" else s.k(f"LIMIT {q.sinir}"))
        finally: s.yalin = eski
        return ("\n" if s.b.satir != "tek" else " ").join(yan)


def _tek(b):
    y = Bicim(); y.__dict__.update(b.__dict__); y.satir = "tek"
    return y


def satirlar(metin, yorum=None, crlf=False):
    """İşaretleri satır numarasına çevirir: (temiz metin, {işaret: satır})."""
    if yorum: metin = yorum + "\n" + metin
    yer, cikti = {}, ""
    i = 0
    for m in re.finditer(f"{A}([^{B}]*){B}", metin):
        cikti += metin[i:m.start()]; yer[m.group(1)] = cikti.count("\n") + 1; i = m.end()
    cikti += metin[i:]
    return (cikti.replace("\n", "\r\n") if crlf else cikti), yer


def ddl(d, tablolar, dolu=()):
    """CREATE TABLE betiği; dolu: boş olamayan (tablo, sütun) çiftleri. id birincil anahtardır."""
    y = []
    for t in tablolar:
        ad = tam_ad(d, t); ad = f"`{ad}`" if d == "bigquery" else ad
        y.append(f"CREATE TABLE {ad} (" + ", ".join(f"{c} {TIP[d][k]}" + (" NOT NULL" if c == "id" or (t, c) in dolu else "") for c, k in TABLO[t][1])
                 + (", PRIMARY KEY (id)" + (" NOT ENFORCED" if d == "bigquery" else "") if any(c == "id" for c, _ in TABLO[t][1]) else "") + ");")
    return "\n".join(y)
