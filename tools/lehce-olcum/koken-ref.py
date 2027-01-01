import json, sys, collections, logging, itertools
logging.disable(logging.CRITICAL)
sys.path.insert(0, 'sqlglot'); from tests.helpers import TPCDS_SCHEMA, TPCH_SCHEMA
import sqlglot
from sqlglot import exp
from sqlglot.lineage import lineage
from sqlglot.optimizer.qualify import qualify
from sqlglot.optimizer.scope import traverse_scope
SEMA = {'tpcds': TPCDS_SCHEMA, 'tpch': TPCH_SCHEMA}
S = json.load(open('sorgular.json')); out = []
def yapraklar(node):
    r = set()
    for n in node.walk():
        if not n.downstream and isinstance(n.source, exp.Table):
            c = n.name.split('.')[-1].strip('"').lower()
            r.add(n.source.name.lower() + '.' + c)
    return sorted(r)
for o in S:
    kayit = {'takim': o['takim'], 'no': o['no']}
    try:
        ast = sqlglot.parse_one(o['sql'])
        q = qualify(ast.copy(), schema=SEMA[o['takim']], validate_qualify_columns=False, quote_identifiers=False)
        adlar = [s.alias_or_name.lower() for s in q.selects]
        cik = []
        for i, ad in enumerate(adlar):
            try: cik.append({'ad': ad, 'k': yapraklar(lineage(ad, q.sql(), schema=SEMA[o['takim']]))})
            except Exception as e: cik.append({'ad': ad, 'hata': str(e)[:60]})
        kayit['cik'] = cik
        # birleşim eşitlikleri: aynı kapsamda iki farklı kaynağın sütunları arasındaki =
        ciftler = set(); tablolar = set()
        for sc in traverse_scope(q):
            for t in sc.tables: tablolar.add(t.name.lower())
            def kaynak(col):
                s = sc.sources.get(col.table)
                if s is None: return None
                return (s.name.lower() if isinstance(s, exp.Table) else 'alt:' + col.table.lower())
            for eq in sc.find_all(exp.EQ):
                l, r = eq.left, eq.right
                if isinstance(l, exp.Column) and isinstance(r, exp.Column) and l.table and r.table and l.table != r.table:
                    a, b = kaynak(l), kaynak(r)
                    if a and b: ciftler.add(tuple(sorted([a + '.' + l.name.lower(), b + '.' + r.name.lower()])))
        kayit['esitlik'] = len(ciftler); kayit['tablo'] = sorted(tablolar)
        kayit['join_on'] = sum(1 for j in q.find_all(exp.Join) if j.args.get('on') is not None or j.args.get('using'))
        kayit['virgul'] = sum(1 for j in q.find_all(exp.Join) if j.args.get('on') is None and not j.args.get('using') and not j.kind and not j.side)
    except Exception as e:
        kayit['hata'] = str(e)[:80]
    out.append(kayit)
json.dump(out, open('ref.json', 'w'))
print('ref okunan', sum(1 for x in out if 'cik' in x), 'hata', sum(1 for x in out if 'hata' in x))
