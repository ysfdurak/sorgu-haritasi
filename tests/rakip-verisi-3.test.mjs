// 2 Ocak 2027, 0.16.2: rakiplerin kendi sınama dosyaları (ZPA, sqllineage, DataHub, sqruff, squawk, ScriptDom, ErikEJ SqlServer.Rules) ve hiç bakılmamış
// betiklerle (YugabyteDB, Spider 2.0, ClickBench) sınanınca çıkanlar. Beklenen sonuç, yazımın anlamından ya da o dosyadaki işaretten geldi, kodun çıktısından değil.
import './_ortak.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDialect } from '../web/js/lexer.js';
import { run, outputsOf } from '../web/js/core.js';

const B = (d, q, schema) => run(q, { dialect: d, schema }).findings;
const say = (d, q, kural, schema) => B(d, q, schema).filter(f => f.rule === kural);

test('yordam koşulunda = NULL: dal hiç çalışmaz, her lehçede söylenir; atama, varsayılan değer ve IS NULL söylenmez', () => {
  for (const [d, q, n] of [
    ['tsql', "CREATE PROCEDURE p @a int AS BEGIN IF @a = NULL OR @a = 0 SELECT 1 AS x; END", 1],
    ['tsql', "CREATE PROCEDURE p @a int AS BEGIN WHILE (@a <> NULL) BEGIN SELECT 1 AS x END END", 1],
    ['postgres', "CREATE FUNCTION f(a int) RETURNS int LANGUAGE plpgsql AS $$ BEGIN IF a = NULL THEN RETURN 1; ELSIF a != NULL THEN RETURN 2; END IF; SELECT 1 INTO a FROM t; RETURN a; END $$;", 2],
    ['oracle', "CREATE OR REPLACE PROCEDURE p(a IN VARCHAR2) IS v NUMBER; BEGIN IF a = '' THEN v := 1; END IF; SELECT 1 INTO v FROM dual; END;", 1],
    ['mysql', "CREATE PROCEDURE p(a INT) BEGIN IF a = NULL THEN SELECT 1 FROM t; END IF; END", 1],
    // söylenmeyenler
    ['tsql', "CREATE PROCEDURE p @a int = NULL AS BEGIN IF @a IS NULL SET @a = NULL; IF @a = 1 SELECT @a = NULL FROM t; UPDATE t SET b = NULL WHERE c = 1; END", 0],
    ['oracle', "CREATE OR REPLACE PROCEDURE p(a IN VARCHAR2) IS v NUMBER; BEGIN IF a IS NULL OR a = '' THEN v := NULL; END IF; SELECT 1 INTO v FROM dual; END;", 0],
    ['postgres', "CREATE FUNCTION f(a int) RETURNS int LANGUAGE plpgsql AS $$ BEGIN IF a = 1 THEN a = NULL; END IF; SELECT 1 INTO a FROM t; RETURN a; END $$;", 0],
    ['tsql', "DROP TABLE IF EXISTS t; CREATE TABLE t (a int DEFAULT NULL); SELECT a FROM t", 0]
  ]) assert.equal(say(d, q, 'eqNull').length, n, `${d}: ${q}`);
  const f = say('tsql', "CREATE PROCEDURE p @a int AS\nBEGIN\n  IF @a <> NULL SELECT 1 AS x;\nEND", 'eqNull')[0];
  assert.equal(f.line, 3); assert.equal(f.sev, 'high'); assert.deepEqual([f.params.fix.from, f.params.fix.to], ['@a <> NULL', '@a IS NOT NULL']);
});

test('sorgu içindeki = NULL iki kez söylenmez', () => {
  assert.equal(say('mysql', 'SELECT IF(a = NULL, 1, 2) AS x FROM t', 'eqNull').length, 1);
  assert.equal(say('tsql', 'IF EXISTS (SELECT 1 FROM t WHERE a = NULL) SELECT 1 AS x', 'eqNull').length, 1);
});

test('NOT IN: karşılaştırma NULL satırı zaten eler; <> ALL aynı şeydir; NOT (… NOT IN …) satır kaybettirmez', () => {
  const S = w => `SELECT id FROM s WHERE id NOT IN (SELECT sid FROM c ${w})`;
  for (const w of ['WHERE sid > 0', "WHERE k = 1 AND sid LIKE '1%'", 'WHERE sid BETWEEN 1 AND 9', 'WHERE sid IN (1, 2)']) assert.deepEqual(say('tsql', S(w), 'notInNull'), [], w);
  for (const w of ['', 'WHERE k = 1', 'WHERE sid > 0 OR k = 1', 'WHERE 5 NOT BETWEEN sid AND 9']) assert.equal(say('tsql', S(w), 'notInNull').length, 1, w);
  assert.equal(say('tsql', 'SELECT s.id FROM s WHERE s.id NOT IN (SELECT c.sid FROM c JOIN d ON d.k = c.k WHERE d.sid > 0)', 'notInNull').length, 1, 'süzülen sütun başka tablonun');
  assert.equal(say('oracle', 'SELECT id FROM s WHERE id <> ALL (SELECT sid FROM c)', 'notInNull').length, 1);
  assert.deepEqual(say('oracle', 'SELECT id FROM s WHERE id = ALL (SELECT sid FROM c)', 'notInNull'), []);
  for (const [q, n] of [["NOT (k NOT IN ('A', NULL))", 0], ["NOT (NOT (k NOT IN ('A', NULL)))", 1], ['NOT (id NOT IN (SELECT sid FROM c))', 0]]) assert.equal(say('tsql', `SELECT id FROM s WHERE ${q}`, 'notInNull').length, n, q);
});

test('aynı betikte başka sütunlarla yeniden kurulan tablo: sorgu kendisinden önceki tanımı görür', () => {
  const q = 'CREATE TABLE a (x int); CREATE TABLE b (y int); SELECT * FROM a UNION ALL SELECT * FROM b; DROP TABLE a; CREATE TABLE a (x int, z int); SELECT * FROM a UNION ALL SELECT * FROM b;';
  const f = say('postgres', q, 'colCount'); assert.equal(f.length, 1); assert.equal(f[0].params.a, 2);
  assert.equal(outputsOf(run(q, { dialect: 'postgres' }), 2).length, 1);
});

test('tek satırlık CTE’yi okuyan alt sorgu da tek satırdır: virgüllü join çarpım değildir', () => {
  const q = son => `WITH g AS (SELECT gun, COUNT(*) AS n FROM olay GROUP BY gun), o AS (SELECT AVG(n) AS ort FROM g) SELECT e.gun, z.v FROM olay e, (SELECT ${son}) z`;
  assert.deepEqual(say('bigquery', q('ort AS v FROM o'), 'cartesianComma').filter(f => f.sev !== 'info'), []);
  assert.equal(say('bigquery', q('n AS v FROM g'), 'cartesianComma').filter(f => f.sev !== 'info').length, 1, 'gün başına satır: çarpım');
});

test('toplama işlevi sanılmayan adlar ve sayısı bilinmeyen sütunlar', () => {
  assert.deepEqual(say('bigquery', 'SELECT a, count_distinct(b) AS u, nunique(c) AS v FROM t GROUP BY a', 'groupByMissing'), []);
  assert.equal(say('bigquery', 'SELECT a, upper(b) AS u FROM t GROUP BY a', 'groupByMissing').length, 1);
  assert.equal(say('sqlite', 'SELECT yil FROM t GROUP BY k HAVING COUNT(yil) = 1', 'groupByMissing')[0].sev, 'info', 'grupta tek satır');
  assert.equal(say('sqlite', 'SELECT yil FROM t GROUP BY k HAVING COUNT(yil) > 1', 'groupByMissing')[0].sev, 'high');
  assert.deepEqual(say('snowflake', "SELECT a, b, c FROM t UNION ALL SELECT a, {{ sutunlar('x') }} FROM u", 'colCount'), []);
  assert.equal(say('snowflake', "SELECT a, b, c FROM t UNION ALL SELECT a, {{ anahtar('x') }} AS b FROM u", 'colCount').length, 1, 'adı yazılan makro tek sütundur');
  assert.deepEqual(say('oracle', 'DECLARE r t%ROWTYPE; BEGIN INSERT INTO t (a, b) VALUES r; END;', 'colCount'), []);
  assert.equal(say('oracle', 'INSERT INTO t (a, b) VALUES (1)', 'colCount').length, 1);
});

test('yapıştırılan şemada çift tırnaklı ad MySQL, BigQuery ve Databricks’te de okunur', () => {
  for (const d of ['mysql', 'bigquery', 'databricks']) assert.deepEqual(outputsOf(run('SELECT * FROM t', { dialect: d, schema: 'CREATE TABLE "t" ("a" int, "b" int)' }), 0).map(o => o.name), ['a', 'b'], d);
});

test('lehçe tahmini: BigQuery’nin tam adı ve Snowflake’in büyük harfli üç parçalı adı', () => {
  for (const [q, d] of [
    ['SELECT a FROM `benim-projem.satis.gun_2024*`', 'bigquery'], ['SELECT a FROM `benim-projem.satis.gun`', 'bigquery'],
    ['SELECT t."a" FROM "SATIS"."PUBLIC"."SIPARIS" t', 'snowflake'], ['SELECT t."a"::DATE FROM SATIS.PUBLIC."Siparis" t', 'snowflake'], ['SELECT t."a" FROM SATIS.PUBLIC.SIPARIS t', 'snowflake'],
    // başka lehçeler yerinde kalır
    ['SELECT `a` FROM `satis`.`siparis`', 'mysql'], ['SELECT a::date FROM "db"."public"."siparis"', 'postgres'], ['SELECT [a] FROM SATIS.DBO.SIPARIS', 'tsql'], ['-- `ornek.sql.gz` dosyasından\nSELECT a::date FROM siparis', 'postgres'], ["SELECT TO_TIMESTAMP_TZ('1') FROM DUAL", 'oracle']
  ]) assert.equal(detectDialect(q).dialect, d, q);
});
