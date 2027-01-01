// 0.14.0: başka araçların kendi sınav dosyalarında ilk koşuda kaçanlar. Örnekler kendi yazımımızdır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../web/js/core.js';
import { outputsOf } from '../web/js/analyze.js';
import { docMarkdown } from '../web/js/docgen.js';

const R = (q, d = 'postgres', o = {}) => run(q, { dialect: d, ...o });
const kural = (q, d, o) => R(q, d, o).findings.map(f => f.rule).sort();
const koken = (q, d, o) => Object.fromEntries(outputsOf(R(q, d, o), 0).map(c => [c.name, c.sources.map(s => `${s.table}.${s.column}`).sort().join(' ')]));
const sorun = (q, d) => R(q, d).issues.filter(i => i.code !== 'procedural').map(i => i.code);

test('boru sözdizimi: adımlar köke kadar izlenir', () => {
  const q = "FROM sat.siparis AS s\n|> WHERE s.durum = 'A'\n|> LEFT JOIN sat.musteri AS m ON s.musteri_id = m.id\n|> EXTEND s.tutar * 1.2 AS kdvli\n|> AGGREGATE SUM(kdvli) AS toplam GROUP BY m.sehir\n|> WHERE toplam > 100\n|> ORDER BY toplam DESC\n|> LIMIT 10";
  for (const d of ['bigquery', 'databricks']) { assert.deepEqual(sorun(q, d), []); assert.deepEqual(koken(q, d), { sehir: 'sat.musteri.sehir', toplam: 'sat.siparis.tutar' }); }
  assert.deepEqual(koken('FROM a.t |> SET x = x + y |> DROP y |> RENAME z AS w |> SELECT x, w', 'bigquery'), { x: 'a.t.x a.t.y', w: 'a.t.z' });
  assert.deepEqual(koken('WITH c AS (FROM a.t |> AGGREGATE SUM(v) AS tv GROUP BY k) SELECT * FROM c', 'bigquery'), { k: 'a.t.k', tv: 'a.t.v' });
  assert.deepEqual(koken('SELECT k, v FROM a.t |> UNION ALL (SELECT p, r FROM a.u)', 'bigquery'), { k: 'a.t.k a.u.p', v: 'a.t.v a.u.r' });
  assert.ok(sorun('FROM a.t |> WHERE x > 1', 'postgres').length, 'öteki lehçede böyle bir yazım yoktur');
  assert.ok(kural('FROM a.t |> LIMIT 5 |> ORDER BY x', 'bigquery').includes('topNoOrder'), 'sıralamadan önce kesiliyor');
});
test('SEMI ve ANTI JOIN: sağ tablo yalnız ON koşulunda görünür, satır çoğaltmaz', () => {
  const s = 'CREATE TABLE siparis (id int, tutar int, mid int); CREATE TABLE kalem (id int, sid int);';
  for (const k of ['LEFT SEMI', 'LEFT ANTI', 'SEMI', 'ANTI']) {
    const q = `SELECT id, SUM(tutar) AS t FROM siparis s ${k} JOIN kalem k ON s.id = k.sid WHERE tutar > 0 GROUP BY id`;
    assert.deepEqual(kural(q, 'databricks'), [], k); assert.deepEqual(koken(q, 'databricks', { schema: s }), { id: 'siparis.id', t: 'siparis.tutar' }, k);
    assert.deepEqual(Object.keys(koken(`SELECT * FROM siparis s ${k} JOIN kalem k ON s.id = k.sid`, 'databricks', { schema: s })), ['id', 'tutar', 'mid'], k);
  }
  assert.ok(kural('SELECT s.id FROM siparis s LEFT JOIN kalem k ON s.id = k.sid', 'databricks').includes('unusedJoin'));
});
test('satırın tamamı bir değerdir: islev(t), to_jsonb(t.*)', () => {
  assert.deepEqual(kural('SELECT a.id, to_jsonb(b.*) AS j FROM a LEFT JOIN b ON b.aid = a.id'), []);
  assert.deepEqual(kural('SELECT a.id, row_to_json(b) AS j FROM a LEFT JOIN b ON b.aid = a.id'), []);
  assert.equal(koken('SELECT a.id, row_to_json(b) AS j FROM a JOIN b ON b.aid = a.id', 'postgres', { schema: 'CREATE TABLE a (id int); CREATE TABLE b (aid int, x int);' }).j, 'b.aid b.x');
});
test('sütun sayısı yıldızın ardında da denetlenir; USING ve bilinmeyen tablo susar', () => {
  assert.deepEqual(kural('WITH c AS (SELECT a, b, d FROM t) SELECT * FROM c UNION ALL SELECT x, y FROM u'), ['colCount']);
  assert.deepEqual(kural('WITH c AS (SELECT a, b FROM t) SELECT * EXCEPT (b) FROM c UNION ALL SELECT x, y FROM u', 'databricks'), ['colCount']);
  for (const q of ['WITH c AS (SELECT a, b FROM t) SELECT * FROM c UNION ALL SELECT x, y FROM u', 'SELECT * FROM t UNION ALL SELECT x, y FROM u', 'WITH c AS (SELECT a, b FROM t), e AS (SELECT a, k FROM v) SELECT * FROM c JOIN e USING (a) UNION ALL SELECT x, y, z FROM u']) assert.ok(!kural(q).includes('colCount'), q);
});
test('kendisiyle karşılaştırma ve kapatılmış süzgeç her lehçede söylenir', () => {
  for (const d of ['postgres', 'mysql', 'oracle', 'tsql', 'bigquery', 'snowflake', 'databricks', 'sqlite']) assert.deepEqual(kural('SELECT s.id FROM satis s WHERE s.kod = s.kod', d), ['selfCompare'], d);
  assert.ok(kural('SELECT a.x FROM a JOIN b ON a.id = b.id AND b.tur = b.tur').includes('selfCompare'));
  for (const q of ['SELECT random() = random() AS x', 'SELECT s.id FROM satis s WHERE s.a = s.b', 'SELECT a.id FROM t a JOIN t b ON a.id = b.id', 'SELECT s.id FROM satis s WHERE s.a = COALESCE(s.b, s.a)']) assert.ok(!kural(q).includes('selfCompare'), q);
  assert.deepEqual(kural("SELECT s.id FROM satis s WHERE s.durum = 1 OR 1 = 1"), ['alwaysTrue']);
  assert.deepEqual(kural('SELECT s.id FROM satis s WHERE 1 = 1 AND s.durum = 1'), []); assert.deepEqual(kural('SELECT s.id FROM satis s WHERE 1 = 0'), []);
});
test('PostgreSQL geçiş betiği: kilit, işlem içinde CONCURRENTLY, yeni tablo susar', () => {
  const tur = q => R(q).findings.filter(f => f.rule === 'tableLock').map(f => f.params.tur);
  for (const [q, t] of [['CREATE INDEX i ON t (a)', 'index'], ['DROP INDEX i', 'dropIndex'], ['REINDEX TABLE t', 'reindex'], ['ALTER TABLE t ALTER COLUMN a TYPE bigint', 'type'], ['ALTER TABLE t ALTER a SET NOT NULL', 'notNull'], ['ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0)', 'check'], ['ALTER TABLE t ADD FOREIGN KEY (a) REFERENCES u (id)', 'fk'], ['ALTER TABLE t ADD UNIQUE (a)', 'unique'], ['ALTER TABLE t ADD PRIMARY KEY (a)', 'pk'], ['ALTER TABLE t ADD COLUMN k uuid DEFAULT gen_random_uuid()', 'newCol'], ['ALTER TABLE t ADD COLUMN k serial', 'newCol'], ['VACUUM FULL t', 'rewrite'], ['ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID, VALIDATE CONSTRAINT c', 'validate']]) assert.deepEqual(tur(q), [t], q);
  for (const q of ['CREATE INDEX CONCURRENTLY i ON t (a)', 'CREATE TABLE t (a int);\nCREATE INDEX i ON t (a);\nALTER TABLE t ADD PRIMARY KEY (a)', 'ALTER TABLE t ADD COLUMN k timestamptz DEFAULT now()', 'ALTER TABLE t ADD COLUMN k int DEFAULT 0 NOT NULL', 'ALTER TABLE t ADD CONSTRAINT c UNIQUE USING INDEX i', 'ALTER TABLE t ADD CONSTRAINT c CHECK (a > 0) NOT VALID', 'ALTER TABLE t ADD COLUMN k int GENERATED ALWAYS AS (a + 1) VIRTUAL', 'ALTER TABLE t VALIDATE CONSTRAINT c;\nALTER TABLE t ALTER a SET NOT NULL']) assert.deepEqual(tur(q), [], q);
  assert.equal(R('CREATE INDEX a ON t (x);\nCREATE INDEX b ON t (y);').findings[0].params.n, 2, 'aynı tür tek bulguda sayılır');
  assert.match(R('CREATE INDEX a ON t (x)').findings[0].params.fix.to, /^CREATE INDEX CONCURRENTLY a ON t \(x\)$/);
  assert.deepEqual(kural('BEGIN;\nCREATE INDEX CONCURRENTLY i ON t (a);\nCOMMIT;'), ['concurrentInTran']); assert.deepEqual(kural('BEGIN;\nSELECT 1;\nCOMMIT;\nCREATE INDEX CONCURRENTLY i ON t (a);'), []);
  assert.deepEqual(run('CREATE INDEX i ON t (a)', { dialect: 'auto' }).findings, [], 'lehçe bilinmiyorsa söylenmez');
  assert.deepEqual(kural('CREATE INDEX i ON t (a)', 'tsql'), []);
});
test('adı kesilen nesne, CASCADE, ad değişimi, çift atama, sp_ öneki', () => {
  assert.deepEqual(kural(`ALTER TABLE t ADD COLUMN ${'a'.repeat(64)} int`), ['nameTooLong']); assert.deepEqual(kural(`ALTER TABLE t ADD COLUMN ${'a'.repeat(63)} int`), []);
  assert.deepEqual(kural(`ALTER TABLE t ADD COLUMN ${'ş'.repeat(32)} int`), ['nameTooLong'], 'sınır harf değil bayttır');
  assert.deepEqual(kural('DROP TABLE t CASCADE'), ['dropCascade']); assert.deepEqual(kural('DROP SCHEMA s CASCADE;\nCREATE SCHEMA s;'), [], 'sıfırdan kurulum'); assert.deepEqual(kural('TRUNCATE t CASCADE'), ['dropCascade']);
  assert.deepEqual(kural('ALTER TABLE t RENAME a TO b'), ['renameBreaks']); assert.deepEqual(kural('ALTER TABLE t RENAME CONSTRAINT a TO b'), []);
  assert.deepEqual(kural('UPDATE t SET a = 1, a = 2 WHERE id = 1'), ['dupAssign']); assert.deepEqual(kural('UPDATE t SET "A" = 1, a = 2 WHERE id = 1'), []);
  assert.deepEqual(kural('MERGE INTO t USING u ON t.id = u.id WHEN MATCHED THEN UPDATE SET a = u.a WHEN NOT MATCHED THEN INSERT (id, a) VALUES (u.id, u.a);', 'tsql'), []);
  assert.deepEqual(kural('CREATE PROCEDURE dbo.sp_rapor AS\nSELECT r.id FROM dbo.rapor r', 'tsql'), ['spPrefix']); assert.deepEqual(kural('CREATE PROCEDURE dbo.usp_rapor AS\nSELECT r.id FROM dbo.rapor r', 'tsql'), []);
});
test('haritası çıkmayan ifadenin bulgusu belgede de yazar', () => { assert.match(docMarkdown(R('CREATE INDEX i ON t (a);'), 'tr'), /yazmaları durdurur/); assert.match(docMarkdown(R('CREATE INDEX i ON t (a);'), 'en'), /blocks writes/); });
test('ilk koşuda okunmayan yazımlar', () => {
  const T = { tsql: ['SELECT @i /= 8', "SELECT k.ad FROM FREETEXTTABLE(dbo.urun, *, @w, LANGUAGE N'English', 10) AS k"],
    postgres: ['SELECT j.id, b.y FROM a JOIN b USING (id) AS j', 'SELECT c.id FROM ONLY (musteri) AS c', 'SELECT f(VARIADIC ARRAY[1, 2]) AS x', 'SELECT (x IS NFC NORMALIZED) AS n FROM t', "SELECT U&'\\0061' UESCAPE '!' AS x", 'WITH RECURSIVE r AS (SELECT 1 AS id) SEARCH DEPTH FIRST BY id SET sira SELECT id FROM r', 'SELECT a.x FROM a JOIN b JOIN c USING (id) USING (id)', "SELECT TRIM(BOTH FROM a.x) AS x FROM a", 'SELECT * EXCLUDE a FROM t'],
    mysql: ['SELECT CONVERT(a.x, SIGNED INTEGER) AS x FROM a', "SELECT DATE_SUB(a.t, INTERVAL '1.5' SECOND_MICROSECOND) AS x FROM a", "SELECT _utf8mb4'x' AS a", 'SELECT GROUP_CONCAT(a.v ORDER BY a.v LIMIT 2 OFFSET 1) AS l FROM a', 'SELECT a.x FROM a GROUP BY a.x ASC'],
    oracle: ['SELECT a.x ** 2 AS k FROM a', 'SELECT CAST(a.x AS INTERVAL YEAR TO MONTH) AS y FROM a', 'SELECT a.p FROM a WHERE a.p IS JSON STRICT', "SELECT JSON_OBJECT('ad' : a.ad) AS j FROM a", 'SELECT a.x MULTISET EXCEPT a.y AS m FROM a'],
    bigquery: ['SELECT WITH(k AS a.x + 1, k * 2) AS y FROM a', "SELECT ('abc').REPLACE('a', 'b') AS x"], snowflake: ['SELECT SEQ_1.NEXTVAL AS n, a.x FROM a'],
    databricks: ['SELECT a.x, k FROM a LATERAL VIEW OUTER EXPLODE(a.d) t k', 'SELECT :`benim param` AS p FROM a', 'SELECT a.x FROM values 1, values 2'], sqlite: ['SELECT a.x FROM a WHERE a.y NOT NULL', 'SELECT $ad AS x'] };
  for (const [d, l] of Object.entries(T)) for (const q of l) assert.deepEqual(sorun(q, d), [], d + ': ' + q);
  assert.equal(koken('SELECT WITH(k AS a.x + 1, k * 2) AS y FROM a', 'bigquery').y, 'a.x');
  const r = R('DELETE t1, t2 FROM t1 JOIN t2 ON t1.id = t2.id WHERE t1.x = 1', 'mysql'); assert.deepEqual(r.statements.filter(s => s.kind === 'delete').map(s => s.target), ['t1', 't2'], 'iki tablodan da silinir'); assert.ok(!r.findings.some(f => f.rule === 'dmlNoWhere'));
});
