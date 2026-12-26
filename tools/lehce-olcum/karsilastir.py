"""Lehçe bazında ölçüm, 2. adım: biz.json ile sqlglot'un bulduğu tabloları yalnız sorgu içeren dosyalarda karşılaştırır.
Farkların bir kısmı tanım farkıdır (sqlglot SELECT INTO hedefini, FOR UPDATE OF listesini, ML modelini tablo sayar);
her farka elle bakılır. Sonuçlar docs/DESTEK_MATRISI.md'de."""
import json, collections, sqlglot, logging
from sqlglot import exp
logging.disable(logging.CRITICAL)
D={'tsql':'tsql','postgres':'postgres','mysql':'mysql','oracle':'oracle','bigquery':'bigquery','snowflake':'snowflake','databricks':'databricks','sparksql':'spark','sqlite':'sqlite'}
biz=json.load(open('biz.json')); S=collections.defaultdict(collections.Counter); fark=collections.defaultdict(list)
son=lambda n:n.lower().replace('`','').replace('"','').replace('[','').replace(']','').split('.')[-1]
for id_,b in biz.items():
    kl=id_.split('/')[0]; s=S[kl]
    try: sts=[x for x in sqlglot.parse(open('sqlfluff/test/fixtures/dialects/'+id_,encoding='utf8').read(), read=D[kl]) if x is not None]
    except Exception: continue
    if not sts or not all(isinstance(x,(exp.Select,exp.Union,exp.Subquery,exp.SetOperation)) for x in sts): continue
    ts=set()
    for st in sts:
        cte={c.alias_or_name.lower() for c in st.find_all(exp.CTE)}
        for t in st.find_all(exp.Table):
            if t.name and t.name.lower() not in cte and not isinstance(t.this,(exp.Func,exp.Anonymous)): ts.add(son(t.name))
    if not ts: continue
    s['dosya']+=1; s['ifade']+=len(sts); s['bildirimli']+=1 if b.get('sorun') else 0
    bt=set(b.get('t',[]))
    if bt==ts: s['ayni']+=1
    else:
        s['eksik' if ts-bt else 'fazla']+=1; fark[kl].append((id_.split('/')[1], 'eksik:'+','.join(sorted(ts-bt)[:3]), 'fazla:'+','.join(sorted(bt-ts)[:3])))
T=collections.Counter()
print('lehçe  sorgu_dosyası  ifade  aynı  %  bizde_eksik  bizde_fazla  bildirimli')
for k,s in S.items():
    print(k,s['dosya'],s['ifade'],s['ayni'],round(100*s['ayni']/max(1,s['dosya'])),s['eksik'],s['fazla'],s['bildirimli']); T.update(s)
print('TOPLAM',T['dosya'],T['ifade'],T['ayni'],round(100*T['ayni']/T['dosya'],1),T['eksik'],T['fazla'],T['bildirimli'])
for k,v in fark.items():
    for x in v: print('  ',k,*x)
