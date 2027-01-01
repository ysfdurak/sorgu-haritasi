#!/usr/bin/env python3
"""Beklenen cevapları uygulama ve üreteç dışında üç kaynakla karşılaştırır: sqlglot, SQLite, PostgreSQL.

  python3 -B dogrula.py [altin.json] [--pg "host=… port=… dbname=…"] [--ele cikti.json]

SQLite: sorgu gerçek tablolarda hazırlanır; motorun okuduğu tablo ve sütunlar izin kancasından alınır.
PostgreSQL: sorgu görünüm olarak kurulur; bağımlılıklar katalogdan (pg_depend) okunur. --pg yoksa atlanır.
sqlglot: tablolar, birleşimler (tür, tablo, koşul) ve her çıktı sütununun kökeni.
Soru ancak yapı ile en az bir dış kaynak anlaşırsa ve hiçbir dış kaynak ayrışmazsa "onaylı"dır. Ayrışan soru kırmızıdır; --ele ayrışanı düşürüp yazar
(haftalık taze sorular). Dış kaynakların okuyamadığı yazımlar "yalnız elle" diye sayılır.
"""
import json, random, re, sqlite3, subprocess, sys
from pathlib import Path
import logging
import sqlglot
from sqlglot import exp
from sqlglot.lineage import lineage
from model import TABLO, TIP, tam_ad

logging.getLogger("sqlglot").setLevel(logging.ERROR)
SG = {"tsql": "tsql", "postgres": "postgres", "mysql": "mysql", "oracle": "oracle", "bigquery": "bigquery", "snowflake": "snowflake", "databricks": "databricks", "sqlite": "sqlite"}
# Dış kaynağın yanıldığı, elle karar verilen konular (soru düşürülmez, dış onay sayılmaz)
GEREKCE = {
    "Oracle (+)": "sqlglot (+) imini birleşime çevirmez; Oracle belgesinde (+) yazılan taraf boş kalabilen taraftır: LEFT JOIN",
    "PL/pgSQL gövdesi": "sqlglot $$ gövdesini metin sayar",
    "Yapı: betik değişkeni sütun değildir": "sqlglot $$ gövdesini metin sayar",
    "Yapı: SQL gövdeli işlev": "sqlglot $$ gövdesini metin sayar",
    "Yapı: yordam parametresi ve yerel değişken, tek tablo": "sqlglot $$ gövdesini metin sayar, öteki lehçelerde yordam gövdesini okumaz",
    "betik-bicimi: mysqldump sürüm yorumu": "sqlglot /*!50001 … */ içini yorum sayar; MySQL sunucusu çalıştırır",
    "insert-kaynak: FROM … INSERT": "sqlglot hedefi okunan tablo sayıyor",
    "kalite-puani: EXEC metni okunamaz, temiz denmez": "sqlglot değişkeni tablo sayıyor",
    "dinamik: IF dallarının iki tablosu da okunur": "sqlglot metnin içini okumuyor, yordam ve değişken adını tablo sayıyor",
    "dinamik: sıradan yordam çağrısı okunamayan sayılmaz": "sqlglot çağrılan yordamı tablo sayıyor",
    "snowflake-yorum: // ve kesme işareti": "sqlglot kesme işareti olan // yorumunda ilk ifadenin tablosunu düşürüyor",
}
ad = lambda t: re.sub(r"@\w+$", "", ".".join(p for p in (t.catalog, t.db, t.name) if p).lower())  # Oracle tablo@bağ: uygulama bağ adını yazmaz (BENI-OKU, uygulamanın kararı)
duz = lambda s: re.sub(r"\s+", " ", re.sub(r'[`"\[\]]', "", s)).strip().lower()


def sqlglot_oku(s):
    """(okunan, yazılan, birleşim, köken) ya da None: ayrıştıramadı."""
    g = s["girdi"]; d = SG[g["lehce"]]
    if "{{" in g["sql"] or "{%" in g["sql"]: return None
    try: agac = [x for x in sqlglot.parse(g["sql"], read=d) if x]
    except Exception: return None
    if any(isinstance(x, exp.Command) or x.find(exp.Command) for x in agac): return None
    okunan, yazilan, bag, kok, gecici, cok, kokyok = set(), set(), [], {}, set(), set(), False
    for n, x in enumerate(agac, 1):
        cte = {c.alias.lower() for c in x.find_all(exp.CTE)}; hedef = None
        if isinstance(x, (exp.Insert, exp.Create, exp.Update, exp.Delete, exp.Merge)):
            hedef = x.this.this if isinstance(x.this, exp.Schema) else x.this
            if isinstance(hedef, exp.Table):
                asil = next((t for t in x.find_all(exp.Table) if t is not hedef and t.alias and t.alias.lower() == ad(hedef)), hedef)  # UPDATE s … FROM tablo s
                yazilan.add(ad(asil))
                if isinstance(x, (exp.Update, exp.Delete)): okunan.add(ad(asil))  # değişen satırlar okunur
        if x.args.get("into"): gecici.add(x.args["into"].this.name.lower())
        for c in x.find_all(exp.ConditionalInsert): yazilan |= {ad(t) for t in c.find_all(exp.Table)}; cok |= {id(t) for t in c.find_all(exp.Table)}
        for t in x.find_all(exp.Table):
            if t is hedef or not t.name or id(t) in cok or isinstance(t.parent, exp.Into): continue
            if ad(t) not in cte | gecici: okunan.add(ad(t))
        for j in x.find_all(exp.Join):
            tur = " ".join(y for y in (j.side, j.kind if j.kind != "OUTER" else "") if y).upper() or ("INNER" if j.args.get("on") else ",")
            if tur == "," or (tur == "CROSS" and "cross join" not in g["sql"].lower()): continue
            h = j.this
            if isinstance(h, exp.Subquery) and not h.alias and isinstance(h.this, exp.Table): h = h.this
            kosul = j.args.get("on")
            bag.append(f"{tur} JOIN " + (f"({h.alias.lower()})" if isinstance(h, exp.Subquery) else ad(h) if isinstance(h, exp.Table) else "?") + (f" ON {duz(kosul.sql(dialect=d))}" if kosul is not None else ""))
        if isinstance(x, exp.Query) and not x.find(exp.Star):
            for c in x.named_selects:
                try: dugum = lineage(c, x.copy(), dialect=d)
                except Exception: kokyok = True; break
                yaprak = set()
                for y in dugum.walk():
                    if not y.downstream and isinstance(y.expression, exp.Table) and "." in y.name: yaprak.add(f"{ad(y.expression)}.{y.name.split('.')[-1].strip(chr(34)).lower()}")
                kok[f"{n}.{c.lower()}"] = ", ".join(sorted(yaprak))
    return okunan, yazilan, sorted(bag), None if kokyok else kok


def sqlite_ac():
    v = sqlite3.connect(":memory:")
    for sema in {x[0] for x in TABLO.values()}: v.execute(f"ATTACH ':memory:' AS {sema}")
    for t in TABLO: v.execute(f"CREATE TABLE {tam_ad('sqlite', t)} (" + ", ".join(f"{c} {TIP['sqlite'][k]}" for c, k in TABLO[t][1]) + ")")
    doldur(v)
    return v


def sqlite_oku(v, sql):
    """Motorun okuduğu {tablo: sütunlar}; sorguyu kabul etmezse None."""
    okunan = {}
    def kanca(is_, a, b, vt, ic):
        if is_ == sqlite3.SQLITE_READ and vt in ("satis", "depo") and not a.startswith("sqlite_"): okunan.setdefault(f"{vt}.{a}".lower(), set()).add((b or "").lower())
        return sqlite3.SQLITE_OK
    v.set_authorizer(kanca)
    try: v.execute("EXPLAIN " + sql)
    except (sqlite3.Error, sqlite3.Warning): return None
    finally: v.set_authorizer(None)
    return okunan


def doldur(v):
    r = random.Random(3)
    for t, (_, sut) in TABLO.items():
        for i in range(1, 25): v.execute(f"INSERT INTO {tam_ad('sqlite', t)} VALUES ({', '.join('?' * len(sut))})", [i if c == "id" else None if r.random() < .15 else {"a": r.randint(1, 30), "s": r.randint(0, 600), "p": r.randint(0, 600) + .5, "t": f"2026-0{r.randint(1, 3)}-{r.randint(1, 28)}", "m": r.choice(["A", "ACIK", "KAPALI", "Ankara", "Bursa", "son", "x son"])}[y] for c, y in sut])


def kanit(v, s):
    """Riskin iddiası gerçek veride doğru mu? Yalnız veriyle gösterilebilen kurallar."""
    sql, f = s["girdi"]["sql"].rstrip().rstrip(";"), []
    say = lambda q: v.execute(f"SELECT COUNT(*) FROM ({q})").fetchone()[0]
    for x in s["beklenen"]["bulgu"]:
        kural = x.split()[0]
        if kural in ("notInNull", "eqNull") and say(sql) != 0: f.append((kural, "0 satır", say(sql)))
        if kural == "leftToInner":
            i = re.search(r"left join", sql, re.I); ic = sql[:i.start()] + "INNER JOIN" + sql[i.end():]
            if sorted(map(repr, v.execute(sql))) != sorted(map(repr, v.execute(ic))): f.append((kural, "INNER JOIN ile aynı satırlar", "farklı"))
        if kural == "unionDistinct" and say(sql) > say(re.sub(r"\bunion\b", "UNION ALL", sql, flags=re.I)): f.append((kural, "UNION daha az satır", "fazla"))
    return f


def pg_oku(baglanti, sorular):
    """{kimlik: {tablo: sütunlar} | None}: her sorgu bir görünüm olur, bağımlılığı katalogdan okunur."""
    b = ["\\set ON_ERROR_STOP off", "\\set VERBOSITY terse", "CREATE SCHEMA satis; CREATE SCHEMA depo;"]
    for t in TABLO: b.append(f"CREATE TABLE {tam_ad('postgres', t)} (" + ", ".join(f"{c} {TIP['postgres'][k]}" for c, k in TABLO[t][1]) + ");")
    for s in sorular: b.append(f"CREATE VIEW public.\"{s['id']}\" AS {s['girdi']['sql'].rstrip().rstrip(';')}\n;")
    b.append("""SELECT 'SATIR', v.relname, n.nspname || '.' || t.relname, string_agg(DISTINCT a.attname, ',') FROM pg_class v JOIN pg_namespace vn ON vn.oid = v.relnamespace AND vn.nspname = 'public'
      JOIN pg_rewrite r ON r.ev_class = v.oid JOIN pg_depend d ON d.objid = r.oid AND d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass AND d.refobjid <> v.oid
      JOIN pg_class t ON t.oid = d.refobjid JOIN pg_namespace n ON n.oid = t.relnamespace LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid AND a.attnum > 0 WHERE v.relkind = 'v' GROUP BY 1, 2, 3;
      SELECT 'KURULDU', c.relname, '', '' FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public' WHERE c.relkind = 'v';""")
    r = subprocess.run(["psql", baglanti, "-X", "-At", "-F", "\t"], input="\n".join(b), capture_output=True, text=True, timeout=120)
    if r.returncode: sys.exit("PostgreSQL'e bağlanılamadı: " + r.stderr[-300:])
    c = {s["id"]: None for s in sorular}
    satir = [x.split("\t") for x in r.stdout.splitlines() if x.startswith(("SATIR", "KURULDU"))]
    for x in satir:
        if x[0] == "KURULDU": c[x[1]] = {}
    for x in satir:
        if x[0] == "SATIR": c[x[1]][x[2]] = set(x[3].split(",")) if x[3] else set()
    return c


def ayrilik(s, b, okunan, sutunlar=None, bag=None, kok=None, yazilan=None):
    f = []
    if "okunan" in b and set(b["okunan"]) != set(okunan): f.append(("okunan", b["okunan"], sorted(okunan)))
    if "okunan_icerir" in b and not set(b["okunan_icerir"]) <= set(okunan) | set(yazilan or ()): f.append(("okunan_icerir", b["okunan_icerir"], sorted(okunan)))
    if yazilan is not None and b.get("yazilan") is not None and set(b["yazilan"]) != set(yazilan): f.append(("yazilan", b["yazilan"], sorted(yazilan)))
    if bag is not None and "birlesim" in b and [x.replace("(+) ", "") for x in b["birlesim"]] != bag: f.append(("birlesim", b["birlesim"], bag))
    if kok is not None:
        for k, v in b.get("koken", {}).items():
            if k in kok and kok[k] != v: f.append((f"koken {k}", v, kok[k]))
    if sutunlar is not None:  # beklenen kökendeki her sütunu motor gerçekten okumuş olmalı
        for k, v in b.get("koken", {}).items():
            for y in filter(None, v.split(", ")):
                t, c = y.rsplit(".", 1)
                if t in sutunlar and c not in sutunlar[t]: f.append((f"koken {k}", v, f"{y} okunmuyor"))
    return f


if __name__ == "__main__":
    ar = sys.argv[1:]; pg = ar[ar.index("--pg") + 1] if "--pg" in ar else None; ele = ar[ar.index("--ele") + 1] if "--ele" in ar else None
    yol = Path(ar[0]) if ar and not ar[0].startswith("--") else Path(__file__).with_name("altin.json"); veri = json.loads(yol.read_text(encoding="utf-8"))
    sql = [s for s in veri["sorular"] if s["tur"] == "sql" and s["girdi"]["lehce"] != "auto" and not s["girdi"].get("tekrar")]; v = sqlite_ac()
    pgs = [s for s in sql if s["girdi"]["lehce"] == "postgres" and s.get("yapi")]
    pgc = pg_oku(pg, pgs) if pg else {}
    onay, elle, ayri = {}, [], {}
    for s in sql:
        b, g = s["beklenen"], s["girdi"]; k = []
        if s["kume"] == "bozuk":  # bozuk girdiyi en az bir ayrı okuyucu da reddetmeli
            try: sqlglot.parse(g["sql"], read=SG[g["lehce"]]); red = False
            except Exception: red = True
            try: sqlite3.connect(":memory:").executescript(re.sub(r"[`]", '"', g["sql"])); sl = False
            except sqlite3.OperationalError as e: sl = bool(re.search("syntax error|unrecognized|incomplete", str(e)))
            if red: k.append("sqlglot")
            if sl: k.append("sqlite")
        else:
            r = None if s["konu"].rsplit(" (", 1)[0] in GEREKCE else sqlglot_oku(s)
            if r:
                f = ayrilik(s, b, r[0], None, r[2], r[3], r[1] if r[1] or b.get("yazilan") == [] else None)
                if f: ayri.setdefault(s["id"], []).append(("sqlglot", f))
                elif {"okunan", "okunan_icerir", "yazilan", "birlesim", "koken"} & set(b): k.append("sqlglot")  # yalnız bulgusu yazılan soruda karşılaştırılacak bir şey yok
            if g["lehce"] == "sqlite" and s.get("yapi"):
                r = sqlite_oku(v, g["sql"])
                if r is None: ayri.setdefault(s["id"], []).append(("sqlite", "sorguyu kabul etmedi"))
                else:
                    if any(x.startswith("unusedCte") for x in b["bulgu"]): r.setdefault("satis.iade", set()).add("id")  # SQLite kullanılmayan adımı hiç okumaz
                    f = ayrilik(s, b, r, r) + kanit(v, s)
                    if f: ayri.setdefault(s["id"], []).append(("sqlite", f))
                    else: k.append("sqlite")
            if s["id"] in pgc and any(x.startswith("groupByMissing") for x in b["bulgu"]):  # PostgreSQL bu hatayı kendisi verir
                if pgc[s["id"]] is None: k.append("postgres")
                else: ayri.setdefault(s["id"], []).append(("postgres", "GROUP BY eksik dendi ama kabul etti"))
            elif s["id"] in pgc and pgc[s["id"]] is None: ayri.setdefault(s["id"], []).append(("postgres", "sorguyu kabul etmedi"))
            elif s["id"] in pgc:
                f = ayrilik(s, b, pgc[s["id"]], pgc[s["id"]])
                if f: ayri.setdefault(s["id"], []).append(("postgres", f))
                else: k.append("postgres")
        for x in k: onay[x] = onay.get(x, 0) + 1
        if not k and s["id"] not in ayri: elle.append(s["id"])
        elif len(k) > 1: onay["iki ve üstü"] = onay.get("iki ve üstü", 0) + 1
    print(f"{len(sql)} SQL sorusu. Dış kaynak onayı: {onay}. Yalnız elle: {len(elle)}. Ayrışan: {len(ayri)}.")
    print("Yalnız elle:", ", ".join(elle))
    for i, f in list(ayri.items())[:40]: print("AYRIŞTI", i, next(s["konu"] for s in sql if s["id"] == i), json.dumps(f, ensure_ascii=False)[:600])
    if ele:
        veri["sorular"] = [s for s in veri["sorular"] if s["id"] not in ayri]; Path(ele).write_text(json.dumps(veri, ensure_ascii=False), encoding="utf-8")
    sys.exit(1 if ayri and not ele else 0)
