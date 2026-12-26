import re, json, sys
sys.path.insert(0, 'sqlglot'); from tests.helpers import TPCDS_SCHEMA, TPCH_SCHEMA
out = []
for ad, yol, sema in [('tpcds', 'sqlglot/tests/fixtures/optimizer/tpc-ds/tpc-ds.sql', TPCDS_SCHEMA), ('tpch', 'sqlglot/tests/fixtures/optimizer/tpc-h/tpc-h.sql', TPCH_SCHEMA)]:
    t = open(yol, encoding='utf8').read()
    parcalar = re.split(r'-{10,}\n-- TPC-\w+ (\d+)\n-{10,}\n', t)
    for i in range(1, len(parcalar), 2):
        govde = re.sub(r'^#.*\n', '', parcalar[i + 1], flags=re.M)
        ilk = govde.split(';')[0].strip()
        out.append({'takim': ad, 'no': int(parcalar[i]), 'sql': ilk})
    ddl = '\n'.join('CREATE TABLE %s (%s);' % (tb, ', '.join('%s %s' % (c, ty.split('(')[0] if ty else 'int') for c, ty in cols.items())) for tb, cols in sema.items())
    open(ad + '.sema.sql', 'w').write(ddl)
json.dump(out, open('sorgular.json', 'w'))
print(len(out), sum(1 for o in out if o['takim'] == 'tpcds'), max(len(o['sql']) for o in out), sum(len(o['sql']) for o in out))
