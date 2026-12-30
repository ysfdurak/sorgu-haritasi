import json,glob,sys,re,logging,collections,signal
from multiprocessing import Pool
import sqlglot; from sqlglot import exp
logging.disable(logging.CRITICAL)
O=[json.loads(l) for l in open('ornek.jsonl')]
son=lambda n:re.sub(r'[`"\[\]]','',n.lower()).split('.')[-1]
def is_(n):
    o=O[n];s=o['sql']
    if '{{' in s or '{%' in s or len(s)>60000: return None
    signal.alarm(10)
    try:
        st=[x for x in sqlglot.parse(s,read=o['lehce']) if x is not None]
        if not st or not all(isinstance(x,(exp.Select,exp.SetOperation,exp.Subquery)) for x in st): return None
        ts=set()
        for x in st:
            cte={c.alias_or_name.lower() for c in x.find_all(exp.CTE)}
            for t in x.find_all(exp.Table):
                if t.name and not(t.name.lower() in cte and not t.db) and not isinstance(t.this,(exp.Func,exp.Anonymous)): ts.add(son(t.name))
        return n,sorted(ts),len(st)
    except BaseException: return None
    finally: signal.alarm(0)
def h(*a): raise TimeoutError
signal.signal(signal.SIGALRM,h)
if __name__=='__main__':
    B={}
    for g in glob.glob('biz_*.jsonl'):
        for l in open(g): x=json.loads(l);B[x['n']]=x
    with Pool(8) as p: R=[r for r in p.imap_unordered(is_,range(len(O)),50) if r]
    c=collections.defaultdict(collections.Counter);F=[]
    for n,ts,k in R:
        if not ts: continue
        o=O[n];x=B[n];bt=set(x.get('t',[]));ts=set(ts);a=c[o['lehce'],o['duzey']];a['n']+=1;a['ifade']+=k
        if bt==ts:a['ayni']+=1
        else: F.append((o['lehce'],o['duzey'],o['id'],n,sorted(ts-bt),sorted(bt-ts),x.get('ni')));a['eksik' if ts-bt else 'fazla']+=1;a['sessiz_eksik']+=bool(ts-bt and not x.get('ni'))
    json.dump(F,open('fark.json','w'));T=collections.Counter()
    for k,a in sorted(c.items()): print(*k,dict(a),'%.1f%%'%(100*a['ayni']/a['n']));T.update(a)
    print('TOPLAM',dict(T),'%.2f%%'%(100*T['ayni']/T['n']))
