"""Örnekleri tek dosyaya toplar: her satır {id, lehce, duzey, kaynak, sql}"""
import os,re,json,glob,ast,collections
R=[] ; seen=set()
def ekle(kay,yol,leh,duz,sql):
    s=sql.strip()
    if len(s)<15 or len(s)>400000: return
    h=hash((leh,re.sub(r'\s+',' ',s)))
    if h in seen: return
    seen.add(h); R.append(dict(id=f'{kay}:{yol}',lehce=leh,duzey=duz,kaynak=kay,sql=s))
def oku(p):
    b=open(p,'rb').read()
    if b[:2] in(b'\xff\xfe',b'\xfe\xff'): return b.decode('utf-16','replace')
    try: return b.decode('utf-8-sig')
    except: return b.decode('latin-1')
def sqller(kay,leh,duz,alt='',uz=('.sql',),haric=None,lf=None):
    for r,_,fs in os.walk(kay+('/'+alt if alt else '')):
        if '/.git' in r: continue
        for f in sorted(fs):
            p=r+'/'+f
            if not f.lower().endswith(uz) or os.path.getsize(p)>400000: continue
            q=p[len(kay)+1:]
            if haric and re.search(haric,q,re.I): continue
            l=lf(q) if lf else leh
            if l: ekle(kay.split('/')[-1],q,l,duz,oku(p))
def mdler(kay,leh,duz,alt='',dil='sql'):
    for r,_,fs in os.walk(kay+('/'+alt if alt else '')):
        for f in sorted(fs):
            if not f.endswith('.md'): continue
            p=r+'/'+f
            for i,m in enumerate(re.finditer(r'```(?:'+dil+r')[^\n]*\n(.*?)```',oku(p),re.S|re.I)): ekle(kay,p[len(kay)+1:]+f'#{i}',leh,duz,m[1])
def notlar(kay,leh,duz):
    for r,_,fs in os.walk(kay):
        for f in sorted(fs):
            p=r+'/'+f
            if f.endswith('.ipynb'):
                try: nb=json.loads(oku(p))
                except: continue
                src=[''.join(c.get('source',[])) for c in nb.get('cells',[]) if c.get('cell_type')=='code']
            elif f.endswith('.py'): src=[oku(p)]
            else: continue
            i=0
            for s in src:
                for m in re.finditer(r'("""|\'\'\')(.*?)\1',s,re.S):
                    if re.match(r'\s*(--[^\n]*\n\s*|#[^\n]*\n\s*)*(select|with|create)\b',m[2],re.I) and re.search(r'\bfrom\b',m[2],re.I): ekle(kay,p[len(kay)+1:]+f'#{i}',leh,duz,m[2]); i+=1
B,O,I='baslangic','orta','ileri'
notlar('Kaggle__learntools','bigquery',B)
sqller('doocs__leetcode','mysql',B); sqller('kamyu104__LeetCode-Solutions','mysql',B); sqller('mrinal1704__SQL-Leetcode-Challenge','mysql',B)
mdler('katiehuangx__8-Week-SQL-Challenge','postgres',O)
sqller('AlexTheAnalyst__PortfolioProjects','tsql',O); sqller('AlexTheAnalyst__MySQL-YouTube-Series','mysql',B)
sqller('ptyadana__SQL-Data-Analysis-and-Visualization-Projects',None,O,lf=lambda q:'mysql' if 'mysql' in q.lower() else 'postgres')
sqller('DataWithBaraa__sql-ultimate-course','tsql',B); sqller('DataWithBaraa__sql-data-warehouse-project','tsql',O)
sqller('AlisdairO__pgexercises','postgres',B); mdler('AlisdairO__pgexercises','postgres',B); sqller('WebDevSimplified__Learn-SQL','mysql',B)
def leh_ad(q):
    q=q.lower()
    for k,v in (('sqlserver','tsql'),('sql-server','tsql'),('oracle','oracle'),('mysql','mysql'),('postgre','postgres'),('sqlite','sqlite')):
        if k in q: return v
sqller('lerocha__chinook-database',None,O,lf=leh_ad); sqller('jOOQ__sakila',None,O,lf=leh_ad); sqller('devrimgunduz__pagila','postgres',O); sqller('jpwhite3__northwind-SQLite3','sqlite',O)
sqller('datacharmer__test_db','mysql',O); sqller('mysql__mysql-sys','mysql',I); sqller('openemr__openemr','mysql',I)
P=('.sql','.pks','.pkb','.pls')
sqller('oracle-samples__db-sample-schemas','oracle',B,uz=P); sqller('oracle__oracle-db-examples','oracle',O,uz=P); sqller('utPLSQL__utPLSQL','oracle',I,uz=P); sqller('tanelpoder__tpt-oracle','oracle',I,uz=P); sqller('mortenbra__alexandria-plsql-utils','oracle',I,uz=P); sqller('OraOpenSource__Logger','oracle',I,uz=P)
sqller('ktaranov__sqlserver-kit','tsql',I); sqller('LowlyDBA__dba-multitool','tsql',I); sqller('microsoft__sqlworkshops','tsql',O); mdler('MicrosoftDocs__sql-docs','tsql',O,'docs/t-sql')
sqller('theory__pgtap','postgres',I); sqller('dataegret__pg-utils','postgres',I); sqller('timescale__timescaledb','postgres',I); sqller('citusdata__citus','postgres',I); sqller('supabase__supabase','postgres',O)
sqller('get-select__dbt-snowflake-monitoring','snowflake',I); sqller('Snowflake-Labs__sfquickstarts','snowflake',O); sqller('Snowflake-Labs__sf-samples','snowflake',O); mdler('Snowflake-Labs__sfquickstarts','snowflake',O)
sqller('databricks-demos__dbdemos-notebooks','databricks',O); sqller('databricks__delta-live-tables-notebooks','databricks',O); sqller('apache__spark','databricks',I,'sql/core/src/test/resources/sql-tests/inputs'); sqller('apache__spark','databricks',I,'sql/core/src/test/resources/tpcds'); mdler('apache__spark','databricks',B,'docs/sql-ref','sql')
sqller('blockchain-etl__ethereum-etl-airflow','bigquery',I); sqller('GoogleCloudPlatform__professional-services','bigquery',O); sqller('m-lab__etl-schema','bigquery',I); sqller('ebmdatalab__openprescribing','bigquery',I)
# osquery: SQLite tabanlı gerçek sorgular
for p in glob.glob('osquery__osquery/**/*.conf',recursive=True):
    for i,m in enumerate(re.finditer(r'"query"\s*:\s*"((?:[^"\\]|\\.)*)"',oku(p))): ekle('osquery__osquery',p.split('/',1)[1]+f'#{i}','sqlite',I,m[1].replace('\\"','"').replace('\\n','\n').replace('\\\n',' '))
F='sqlfluff__sqlfluff/test/fixtures/dialects/'
for kl,d in dict(tsql='tsql',postgres='postgres',mysql='mysql',oracle='oracle',bigquery='bigquery',snowflake='snowflake',databricks='databricks',sparksql='databricks',sqlite='sqlite').items(): sqller(F+kl,d,'sozdizimi')
T=''
for d,l in (('mozilla__bigquery-etl','bigquery'),('HTTPArchive__almanac.httparchive.org','bigquery'),('cal-itp__data-infra','bigquery'),('Velir__dbt-ga4','bigquery'),('GoogleCloudPlatform__bigquery-utils','bigquery'),('duneanalytics__spellbook','postgres'),('mitodl__ol-data-platform','databricks'),('tuva-health__tuva','snowflake'),('snowplow__dbt-snowplow-web','snowflake'),('elementary-data__elementary','snowflake'),('MIT-LCP__mimic-code','postgres'),('MIT-LCP__eicu-code','postgres'),('NikolayS__postgres_dba','postgres'),('fivetran__dbt_shopify','postgres'),('fivetran__dbt_ad_reporting','postgres'),('BrentOzarULTD__SQL-Server-First-Responder-Kit','tsql'),('erikdarlingdata__DarlingData','tsql'),('microsoft__sql-server-samples','tsql'),('microsoft__tigertoolbox','tsql'),('olahallengren__sql-server-maintenance-solution','tsql')): sqller(T+d,l,I)
with open('ornek.jsonl','w') as f:
    for r in R: f.write(json.dumps(r,ensure_ascii=False)+'\n')
c=collections.Counter((r['lehce'],r['duzey']) for r in R); L=sorted({r['lehce'] for r in R}); D=['sozdizimi',B,O,I]
print('lehçe',*D); [print(l,*[c[l,d] for d in D]) for l in L]; print(len(R),'örnek',len({r['kaynak'] for r in R}),'kaynak')
