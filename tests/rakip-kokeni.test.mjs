// Köken çıkaran açık kaynak bir aracın kendi sınama dosyaları ilk kez koşulunca çıkan hatalar (1 Ocak 2027). Örnekler bizimdir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, outputsOf } from '../web/js/core.js';
import { runProject } from '../web/js/project.js';
import { findingText } from '../web/js/i18n.js';

const R = (d, s) => run(s, { dialect: d });
const kok = (d, s) => { const r = R(d, s); assert.equal(r.issues.length, 0, `${s}\n${JSON.stringify(r.issues)}`); return r.statements.filter(x => x.result).map(x => `${x.target || ''}: ` + outputsOf(r, x.index).map(o => `${o.name}←${o.sources.map(k => `${k.table}.${k.column}`).sort().join('+')}`).join(' ')); };

test('BigQuery: ON/BY listesi, INNER ve yalın CORRESPONDING hangi sütunların döneceğini belirler', () => {
  const b = q => kok('bigquery', q);
  assert.deepEqual(b('(SELECT c, d FROM bir) UNION ALL BY NAME ON (d) (SELECT d, c FROM iki)'), [': d←bir.d+iki.d']);
  assert.deepEqual(b('SELECT x, ad FROM a INNER UNION ALL BY NAME SELECT kur, ad FROM b'), [': ad←a.ad+b.ad']);
  assert.deepEqual(b('SELECT x, ad FROM a UNION ALL CORRESPONDING SELECT kur, ad FROM b'), [': ad←a.ad+b.ad']);
  assert.deepEqual(b('SELECT x, ad FROM a LEFT UNION ALL BY NAME SELECT kur, ad FROM b'), [': x←a.x ad←a.ad+b.ad']);
  for (const y of ['FULL OUTER', 'FULL', 'OUTER']) assert.deepEqual(b(`SELECT x, ad FROM a ${y} UNION ALL CORRESPONDING SELECT kur, ad FROM b`), [': x←a.x ad←a.ad+b.ad kur←b.kur'], y);
  assert.deepEqual(b('SELECT x, ad FROM a UNION ALL STRICT CORRESPONDING BY (ad, x) SELECT x, ad FROM b'), [': ad←a.ad+b.ad x←a.x+b.x']);
  assert.deepEqual(b('SELECT q.ad FROM (SELECT x, ad FROM a INNER UNION ALL BY NAME SELECT ad FROM b) q'), [': ad←a.ad+b.ad']);
});
test('BY NAME birleşiminde sütunlar sıraya göre değil ada göre eşlenir', () => {
  assert.deepEqual(kok('snowflake', 'INSERT INTO h SELECT ad, tutar FROM a UNION ALL BY NAME SELECT tutar, ad FROM b'), ['h: ad←a.ad+b.ad tutar←a.tutar+b.tutar']);
  assert.deepEqual(kok('bigquery', 'SELECT ad, tutar FROM a UNION ALL STRICT CORRESPONDING SELECT tutar, ad FROM b'), [': ad←a.ad+b.ad tutar←a.tutar+b.tutar']);
  assert.deepEqual(kok('snowflake', 'INSERT INTO h (x, y) SELECT ad, tutar FROM a UNION BY NAME SELECT tutar, ad FROM b'), ['h: x←a.ad+b.ad y←a.tutar+b.tutar'], 'hedef listesi ad eşleşmesinden sonra sırayla uygulanır');
  assert.deepEqual(kok('snowflake', 'INSERT INTO h SELECT ad FROM a UNION ALL BY NAME SELECT kur, ad FROM b UNION ALL BY NAME SELECT kur FROM c'), ['h: ad←a.ad+b.ad kur←b.kur+c.kur'], 'yalnız sağda olan sütun eklenir');
  assert.deepEqual(kok('bigquery', 'SELECT ad FROM a INNER UNION ALL BY NAME SELECT kur, ad FROM b'), [': ad←a.ad+b.ad'], 'INNER: ortak sütunlar');
  assert.deepEqual(kok('snowflake', 'SELECT q.ad FROM (SELECT ad, tutar FROM a UNION ALL BY NAME SELECT tutar, ad FROM b) q'), [': ad←a.ad+b.ad'], 'alt sorguda');
  assert.deepEqual(kok('snowflake', 'SELECT * FROM a UNION ALL BY NAME SELECT ad FROM b'), [': *←a.*+b.ad']);
  assert.deepEqual(kok('snowflake', 'INSERT INTO h SELECT ad, tutar FROM a UNION ALL SELECT tutar, ad FROM b'), ['h: ad←a.ad+b.tutar tutar←a.tutar+b.ad'], 'BY NAME yoksa sıra geçerlidir');
});
test('SET a = DEFAULT bir sütuna başvuru değildir', () => {
  const r = R('tsql', 'UPDATE t SET a = DEFAULT, b = s.b FROM dbo.t t JOIN dbo.s s ON s.id = t.id');
  assert.deepEqual(outputsOf(r, 0).map(o => [o.name, o.sources.length]), [['a', 0], ['b', 1]]); assert.ok(!r.findings.some(f => f.rule === 'ambiguousCol'));
  assert.deepEqual(kok('snowflake', 'MERGE INTO t USING s ON t.k = s.k WHEN MATCHED THEN UPDATE SET v = DEFAULT WHEN NOT MATCHED THEN INSERT (k, v) VALUES (s.k, DEFAULT)')[0].match(/DEFAULT/i), null);
  assert.deepEqual(kok('mysql', 'UPDATE t SET a = DEFAULT(b)').length, 1);
});
test('SELECT … INTO … UNION hedefi, INSERT ALL sütunları, listeli INSERT SELECT *', () => {
  assert.deepEqual(kok('tsql', 'SELECT a INTO h FROM f UNION ALL SELECT a FROM g'), ['h: a←f.a+g.a']);
  assert.deepEqual(kok('snowflake', 'INSERT ALL INTO h1 INTO h2 (x, y) SELECT a.p, b.q FROM a JOIN b ON a.id = b.id'), ['h1: p←a.p q←b.q', 'h2: x←a.p y←b.q']);
  assert.ok(!R('snowflake', 'INSERT ALL INTO h1 INTO h2 SELECT a.p, b.q FROM a JOIN b ON a.id = b.id').findings.some(f => f.rule === 'cartesianJoin'), 'koşulu olan join koşulsuz sayılmaz');
});
test('lambda değişkeni, nesne yazımı, yapı alanı ve AS yazılmamış WITH', () => {
  assert.deepEqual(kok('postgres', 'SELECT transform(a, x -> x + b) AS c FROM t'), [': c←t.a+t.b']);
  assert.deepEqual(kok('postgres', "SELECT veri -> 'a' AS c FROM t"), [': c←t.veri'], 'PostgreSQL JSON işleci değişmez');
  assert.deepEqual(kok('snowflake', "SELECT {'a': p, 'b': v:x.y, 'c': 3} AS c FROM t"), [': c←t.p+t.v']);
  assert.deepEqual(kok('databricks', 'SELECT * EXCEPT (b.alan, c) FROM (SELECT a, b, c FROM t) q'), [': a←t.a b←t.b']);
  assert.deepEqual(kok('databricks', 'WITH w (SELECT a FROM t) SELECT a FROM w'), [': a←t.a']);
  assert.deepEqual(kok('postgres', 'WITH w (x) AS (SELECT a FROM t) SELECT x FROM w'), [': x←t.a']);
});
test('dosyadan yükleme, dosyaya dökme, yeniden adlandırma ve takas haritaya girer', () => {
  assert.deepEqual(kok('tsql', "BULK INSERT dbo.t FROM 'C:\\x.csv' WITH (FIRSTROW = 2)"), ['dbo.t: *←C:\\x.csv.*']);
  assert.deepEqual(kok('tsql', "COPY INTO dbo.t FROM 'https://k/y' WITH (FILE_TYPE = 'CSV')"), ['dbo.t: *←https://k/y.*']);
  assert.deepEqual(kok('postgres', "COPY t (a, b) FROM 's3://k/y' CSV"), ['t: *←s3://k/y.*']);
  assert.deepEqual(kok('postgres', "UNLOAD ('SELECT a FROM t') TO 's3://k/y' IAM_ROLE 'z'"), ['s3://k/y: a←t.a']);
  assert.deepEqual(kok('snowflake', 'COPY INTO t FROM @st/gun/ FILE_FORMAT = (TYPE = CSV)'), ['t: *←@st/gun/.*']);
  assert.deepEqual(kok('snowflake', 'COPY INTO @st/cikis/ FROM t'), ['@st/cikis/: *←t.*']);
  assert.deepEqual(kok('postgres', 'ALTER TABLE s.yeni RENAME TO asil'), ['s.asil: *←s.yeni.*']);
  assert.deepEqual(kok('mysql', 'RENAME TABLE a TO b, c TO a'), ['b: *←a.*', 'a: *←c.*']);
  assert.deepEqual(kok('tsql', 'ALTER TABLE dbo.t SWITCH PARTITION 3 TO dbo.arsiv PARTITION 3'), ['dbo.arsiv: *←dbo.t.*']);
  assert.deepEqual(kok('oracle', 'ALTER TABLE s EXCHANGE PARTITION p1 WITH TABLE g'), ['s: *←g.*']);
  assert.deepEqual(kok('snowflake', 'ALTER TABLE a SWAP WITH b'), ['a: *←b.*', 'b: *←a.*'], 'takasın ikinci yönü ilkinin sonucunu okumaz');
  for (const [d, s] of [['postgres', 'ALTER TABLE a RENAME COLUMN x TO y'], ['mysql', 'ALTER TABLE a RENAME INDEX x TO y'], ['tsql', 'ALTER TABLE a ADD c int'], ['postgres', 'COPY t FROM STDIN']]) assert.ok(!R(d, s).statements.some(x => x.result), s);
});
test('ikinci sınavdan: Redshift geçici tablosu, AS :ad, tam adla yapı alanı, tablodan COPY', () => {
  assert.deepEqual(kok('postgres', 'CREATE TABLE #g DISTKEY (1) AS SELECT a FROM s.t; SELECT a FROM #g'), ['#g: a←s.t.a', ': a←s.t.a']);
  assert.deepEqual(kok('postgres', 'SELECT a # b AS c FROM t'), [': c←t.a+t.b'], 'PostgreSQL bit işleci değişmez');
  assert.deepEqual(kok('snowflake', 'SELECT x.id, PARSE_JSON(y.j) AS :bilgi FROM a x JOIN b y ON x.id = y.id'), [': id←a.id :bilgi←b.j']);
  assert.deepEqual(kok('snowflake', 'SELECT v.s.t.id, v.s.t.yapi.alan AS z FROM v.s.t'), [': id←v.s.t.id z←v.s.t.yapi']);
  assert.deepEqual(kok('postgres', "COPY t TO '/f'"), ['/f: *←t.*']); assert.deepEqual(kok('snowflake', 'COPY INTO t FROM baska'), ['t: *←baska.*']);
});
test('üçüncü sınavdan: INSERT ALL koşulundaki tablo, IDENTIFIER hedefi, aynı adlı iç CTE', () => {
  const r = R('snowflake', "INSERT ALL WHEN EXISTS (SELECT 1 FROM ref r WHERE r.id = x) THEN INTO IDENTIFIER('db.h1') VALUES (x) ELSE INTO h2 VALUES (x) SELECT x FROM s");
  assert.deepEqual([...new Set([...r.nodes.values()].filter(n => n.kind === 'table').map(n => n.name))].sort(), ['ref', 's']);
  assert.deepEqual(r.statements.filter(x => x.target).map(x => x.target), ['db.h1', 'h2']);
  assert.deepEqual(kok('postgres', 'WITH o AS (SELECT a FROM ham) SELECT a FROM (WITH o AS (SELECT a FROM o) SELECT a FROM o) x'), [': a←ham.a']);
});
test('projede yeniden adlandırma zinciri koparmaz', () => {
  const P = runProject([{ name: '1.sql', sql: 'CREATE TABLE satis_yeni AS SELECT tutar FROM ham.siparis;\nALTER TABLE satis_yeni RENAME TO satis;' }, { name: '2.sql', sql: 'CREATE VIEW v AS SELECT tutar FROM satis;' }], { dialect: 'postgres' });
  const t = P.tables.find(x => x.name === 'satis'); assert.ok(t && t.writers.length === 1 && t.readers.length === 1, JSON.stringify(t));
});
test('uzunluksuz varchar sütunu ve iki veritabanına yazan işlem', () => {
  const b = (s, k, d = 'tsql') => R(d, s).findings.filter(f => f.rule === k);
  const u = b('CREATE TABLE dbo.t (a int, ad varchar, k nvarchar NOT NULL, d varchar(5), e char)', 'typeNoLength'); assert.equal(u.length, 2);
  const c = b('BEGIN TRAN;\nUPDATE db1.dbo.a SET x = 1 WHERE y = 1;\nINSERT INTO db2..b (x) VALUES (1);\nCOMMIT;', 'crossDbTran'); assert.equal(c.length, 1); assert.equal(c[0].params.dbs, 'db1, db2');
  for (const f of [...u, ...c]) for (const d of ['tr', 'en']) { const m = findingText(f, d); assert.doesNotMatch(m.title + m.why + m.fix, /undefined|\$\{/); }
  assert.equal(b('BEGIN TRAN;\nUPDATE db1.dbo.a SET x = 1 WHERE y = 1;\nUPDATE db1.dbo.b SET x = 1 WHERE y = 1;\nCOMMIT;', 'crossDbTran').length, 0);
  for (const d of ['postgres', 'snowflake', 'auto']) assert.equal(b('CREATE TABLE t (ad varchar, b int)', 'typeNoLength', d).length, 0, d);
});
