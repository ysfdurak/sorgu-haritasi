"""Yazan ifadeler ölçümü, 2. adım: INSERT, MERGE ya da CREATE TABLE|VIEW … AS / CLONE içeren sqlfluff dosyalarının TAMAMINDA
okunan ve yazılan tabloları sqlglot ile dosya düzeyinde karşılaştırır (ifade sayısı iki tarafta sık sık farklıdır, o yüzden dosya düzeyi).
Okunan = sqlglot'ta hedef dışındaki tablolar (CTE adları hariç); yazılan = INSERT/MERGE/CREATE ifadesinin hedefi.
Bizde okunan = 'table' düğümleri; yazılan = 'target' ve 'view' düğümleri. Hedef aynı zamanda okunabildiği için (MERGE, kendine ekleme)
okunanlar karşılaştırılırken iki tarafın hedefleri çıkarılır. Kullanım: python3 yazan-karsilastir.py [yazan.json] [--fark]
Farkların bir kısmı tanım farkıdır; her birine elle bakılır. Sonuçlar docs/DESTEK_MATRISI.md'de."""
import json, collections, sys, logging, sqlglot
from sqlglot import exp
logging.disable(logging.CRITICAL)
D={'tsql':'tsql','postgres':'postgres','mysql':'mysql','oracle':'oracle','bigquery':'bigquery','snowflake':'snowflake','databricks':'databricks','sparksql':'spark','sqlite':'sqlite'}
son=lambda n:n.lower().replace('`','').replace('"','').replace('[','').replace(']','').split('.')[-1]
arg=[a for a in sys.argv[1:] if not a.startswith('--')]
biz=json.load(open(arg[0] if arg else 'yazan.json'))
SORGU=(exp.Select,exp.Union,exp.Subquery,exp.SetOperation)
def yazan(x):
    if isinstance(x,(exp.Insert,exp.Merge)): return True
    if isinstance(x,exp.Create): return str(x.args.get('kind') or '').upper() in ('TABLE','VIEW') and (isinstance(x.expression,SORGU) or x.args.get('clone') is not None)
    return False
def hedef(st):
    t=st.this
    if isinstance(t,exp.Schema): t=t.this
    return t if isinstance(t,exp.Table) else None
S=collections.defaultdict(collections.Counter); fark=[]
for id_,b in sorted(biz.items()):
    kl=id_.split('/')[0]; s=S[kl]
    try: sts=[x for x in sqlglot.parse(open('sqlfluff/test/fixtures/dialects/'+id_,encoding='utf8').read(), read=D[kl]) if x is not None]
    except Exception: s['sqlglot_okuyamadi']+=1; continue
    if not any(yazan(x) for x in sts): continue
    O=set(); Y=set()
    for st in sts:
        if isinstance(st,exp.Command): continue
        cte={c.alias_or_name.lower() for c in st.find_all(exp.CTE)}
        h=hedef(st) if isinstance(st,(exp.Insert,exp.Merge,exp.Create)) else None
        tanim=isinstance(st,exp.Create) and not yazan(st)   # sorgusuz CREATE (yalnız tanım): hedefi haritada düğüm değildir, karşılaştırılmaz
        # INSERT ALL: sqlglot hedefleri ifadenin içinde ayrı INTO düğümleri olarak tutar
        hs=[h] if h is not None else []
        if isinstance(st,exp.MultitableInserts): hs=[hedef(i) for i in st.find_all(exp.ConditionalInsert)]; hs=[i.this if isinstance(i,exp.Into) else i for i in hs]; hs=[i for i in hs if isinstance(i,exp.Table)]
        for t in st.find_all(exp.Table):
            if not t.name or t.name.lower() in cte or isinstance(t.this,(exp.Func,exp.Anonymous)): continue
            if any(t is x for x in hs):
                if not tanim: Y.add(son(t.name))
            else: O.add(son(t.name))
    s['dosya']+=1; s['bildirimli']+=1 if b.get('sorun') else 0
    if b.get('cok'): s['coken']+=1; continue
    BO=set(b['oku']); BY=set(b['yaz'])
    ok=(BO-Y-BY)==(O-Y-BY); yk=(BY==Y)
    s['oku_ayni']+=ok; s['yaz_ayni']+=yk; s['ikisi_ayni']+=(ok and yk)
    if not (ok and yk):
        s['sessiz_fark']+=0 if b.get('sorun') else 1
        fark.append((id_,'okuEksik:'+','.join(sorted(O-BO-Y-BY)),'okuFazla:'+','.join(sorted(BO-O-Y-BY)),'yazEksik:'+','.join(sorted(Y-BY)),'yazFazla:'+','.join(sorted(BY-Y)),'bildirim:'+','.join(b.get('kod',[]))))
T=collections.Counter()
print('lehçe  dosya  okunan_aynı  yazılan_aynı  ikisi_aynı  bildirimsiz_fark  bildirimli_dosya  sqlglot_okuyamadı')
for k,s in S.items():
    print(k,s['dosya'],s['oku_ayni'],s['yaz_ayni'],s['ikisi_ayni'],s['sessiz_fark'],s['bildirimli'],s['sqlglot_okuyamadi']); T.update(s)
print('TOPLAM',T['dosya'],T['oku_ayni'],T['yaz_ayni'],T['ikisi_ayni'],T['sessiz_fark'],T['bildirimli'],T['sqlglot_okuyamadi'])
if '--fark' in sys.argv:
    for f in fark: print('  ',*f)
