import json,glob,collections,random,sys
O=[json.loads(l) for l in open('ornek.jsonl')];A=[]
for g in glob.glob('biz_*.jsonl'):
    for l in open(g):
        x=json.loads(l)
        for r in x.get('f',[]): A.append((O[x['n']]['lehce'],r[0],r[1],x['n'],r[2],r[3]))
if len(sys.argv)<2:
    c=collections.defaultdict(collections.Counter)
    for a in A:
        if a[2]!='info': c[a[2]+' '+a[1]][a[0]]+=1
    for k,v in sorted(c.items(),key=lambda x:(x[0].split()[0],-sum(x[1].values()))): print(k,sum(v.values()),dict(v))
else:
    kur=sys.argv[1].split(',');lh=sys.argv[2].split(',') if sys.argv[2] else None;n=int(sys.argv[3]);ctx=int(sys.argv[4]);random.seed(int(sys.argv[5]) if len(sys.argv)>5 else 1)
    g=collections.defaultdict(list)
    for a in A:
        if a[1] in kur and a[2]=='high' and (not lh or a[0] in lh): g[a[1],a[0]].append(a)
    for k,v in sorted(g.items()):
        kay=set();v2=[]
        random.shuffle(v)
        for a in v:
            s=O[a[3]]['kaynak']
            if s.startswith(('apache','citus','timescale','sparksql','postgres','bigquery','databricks','snowflake','tsql','mysql','oracle','sqlite')) or s in kay and len(v2)>=1 and len({O[z[3]]['kaynak'] for z in v})>len(kay): continue
            kay.add(s);v2.append(a)
            if len(v2)==n:break
        for a in v2:
            L=O[a[3]]['sql'].split('\n');print('##',*k,'|',O[a[3]]['id'][-80:],a[4],'|',a[5]);print('\n'.join('    '+x[:140] for x in L[max(0,a[4]-1-ctx):a[4]+ctx]))
